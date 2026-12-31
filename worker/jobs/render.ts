/**
 * Render job: turns the timeline JSON into an MP4.
 *
 * Frames are drawn by the same compositor the browser preview uses (on @napi-rs/canvas),
 * streamed as raw RGBA into FFmpeg (libx264), while FFmpeg mixes the audio clips with
 * sample-accurate delays so picture and sound stay in sync.
 */
import { createCanvas, GlobalFonts, ImageData, loadImage, type Canvas, type Image } from "@napi-rs/canvas";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clipPhotos } from "../../src/lib/engine/beat-steps-story";
import { makeNoiseTile, resetSurface, SurfacePool, type Surface, type SurfaceFactory } from "../../src/lib/engine/canvas";
import { projectDuration, renderFrame, visibleMediaAt, type FrameSource, type RenderEnv } from "../../src/lib/engine/compositor";
import { levelTimes, quietParts, songLevel } from "../../src/lib/engine/duck";
import { FONT_FILES } from "../../src/lib/engine/fonts";
import { sourceTimeAt } from "../../src/lib/engine/keyframes";
import type { Asset, Clip, ExportSettings, Project } from "../../src/lib/engine/types";
import { frameSize } from "../../src/lib/engine/types";
import { FFMPEG, probe, run } from "../../src/lib/server/ffmpeg";
import { dirs, getAsset, keyOf, resolveKey } from "../../src/lib/server/store";
import { CancelError, type JobContext } from "../context";

const require_ = createRequire(import.meta.url);

let fontsReady = false;
/** Register the bundled fonts once per process (same files the browser uses). */
export function registerFonts() {
  if (fontsReady) return;
  fontsReady = true;
  for (const f of FONT_FILES) {
    const file = path.join(process.cwd(), "public", "fonts", f.file);
    try {
      GlobalFonts.registerFromPath(file, f.family);
    } catch {
      /* missing font file: falls back to Inter/system */
    }
  }
}

export const canvasFactory: SurfaceFactory = (w, h) => {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
  return {
    canvas: canvas as unknown as Surface["canvas"],
    ctx,
    width: w,
    height: h,
    // Re-assigning width drops Skia's recorded command list (see Surface.reset).
    reset: () => {
      canvas.width = w;
      return canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
    },
  };
};

/* ------------------------------------------------------------------ */
/* Video frame reader                                                  */
/* ------------------------------------------------------------------ */

/** Sequentially decodes a video with FFmpeg and serves the frame nearest to a requested time. */
export class VideoReader {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private chunks: Buffer[] = [];
  private buffered = 0;
  private ended = false;
  private waiters: (() => void)[] = [];
  private startTime = 0;
  private index = -1; // index of the frame currently in `frames[0]`
  private frames: { t: number; canvas: Canvas }[] = [];
  readonly frameBytes: number;

  constructor(
    private file: string,
    readonly width: number,
    readonly height: number,
    private rate: number,
    private sourceDuration: number,
  ) {
    this.frameBytes = width * height * 4;
  }

  private start(at: number) {
    this.close();
    this.startTime = Math.max(0, at);
    this.index = -1;
    this.frames = [];
    this.chunks = [];
    this.buffered = 0;
    this.ended = false;
    const args = ["-v", "error"];
    if (this.startTime > 0) args.push("-ss", this.startTime.toFixed(3));
    args.push("-i", this.file, "-an", "-vf", `scale=${this.width}:${this.height}:flags=bicubic,fps=${this.rate}`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1");
    const p = spawn(FFMPEG, args, { windowsHide: true });
    this.proc = p;
    p.stdout.on("data", (d: Buffer) => {
      this.chunks.push(d);
      this.buffered += d.length;
      this.wake();
    });
    p.stderr.on("data", () => undefined);
    p.on("close", () => {
      this.ended = true;
      this.wake();
    });
  }

  private wake() {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f());
  }

  private async readFrame(): Promise<Buffer | null> {
    while (this.buffered < this.frameBytes) {
      if (this.ended) return null;
      await new Promise<void>((r) => this.waiters.push(r));
    }
    const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    const frame = all.subarray(0, this.frameBytes);
    const rest = all.subarray(this.frameBytes);
    this.chunks = rest.length ? [Buffer.from(rest)] : [];
    this.buffered = rest.length;
    return Buffer.from(frame);
  }

  /** Make sure the frame for source time `t` is decoded. */
  async prepare(t: number): Promise<void> {
    t = Math.max(0, Math.min(t, Math.max(0, this.sourceDuration - 0.5 / this.rate)));
    const want = Math.round((t - this.startTime) * this.rate);
    const have = this.index;
    if (!this.proc || want < have - 3 || want > have + this.rate * 3) {
      this.start(t);
      return this.prepare(t);
    }
    while (this.index < want) {
      const buf = await this.readFrame();
      if (!buf) break; // end of stream: hold last frame
      this.index++;
      const canvas = this.frames.length >= 4 ? this.frames.shift()!.canvas : createCanvas(this.width, this.height);
      const ctx = canvas.getContext("2d");
      ctx.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.length), this.width, this.height), 0, 0);
      this.frames.push({ t: this.startTime + this.index / this.rate, canvas });
    }
  }

  frameAt(t: number): Canvas | null {
    if (!this.frames.length) return null;
    let best = this.frames[0];
    for (const f of this.frames) if (Math.abs(f.t - t) < Math.abs(best.t - t)) best = f;
    return best.canvas;
  }

  close() {
    if (this.proc) {
      this.proc.stdout.removeAllListeners();
      this.proc.kill("SIGKILL");
      this.proc = null;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Audio mix                                                           */
/* ------------------------------------------------------------------ */

function atempoChain(speed: number): string[] {
  const parts: string[] = [];
  let s = speed;
  while (s < 0.5) {
    parts.push("atempo=0.5");
    s /= 0.5;
  }
  while (s > 2) {
    parts.push("atempo=2");
    s /= 2;
  }
  if (Math.abs(s - 1) > 1e-3) parts.push(`atempo=${s.toFixed(4)}`);
  return parts;
}

export function buildAudioGraph(
  project: Project,
  assets: Record<string, Asset>,
  total: number,
  masterVolume: number,
  firstInputIndex: number,
): { inputs: string[]; filter: string; label: string } {
  const audioTracks = project.tracks.filter((t) => t.kind === "audio");
  const soloAudio = audioTracks.some((t) => t.solo);
  const trackOk = (id: string) => {
    const tr = project.tracks.find((t) => t.id === id);
    if (!tr || tr.muted) return false;
    if (tr.kind === "audio" && soloAudio && !tr.solo) return false;
    return true;
  };
  const sources: { clip: Clip; file: string }[] = [];
  const quiet = quietParts(project.clips);
  for (const c of project.clips) {
    if (!c.assetId || !trackOk(c.trackId) || c.volume <= 0.001 || c.start >= total) continue;
    const a = assets[c.assetId];
    if (!a) continue;
    if (c.type === "audio" && a.kind === "audio") sources.push({ clip: c, file: resolveKey(a.files.original) });
    else if (c.type === "media" && a.kind === "video" && a.hasAudio) sources.push({ clip: c, file: resolveKey(a.files.original) });
  }
  const inputs: string[] = [];
  const chains: string[] = [];
  const labels: string[] = [];
  sources.forEach(({ clip, file }, i) => {
    inputs.push("-i", file);
    const idx = firstInputIndex + i;
    const dur = Math.min(clip.duration, total - clip.start);
    const srcDur = sourceTimeAt(clip, dur) - clip.sourceIn;
    const f = [
      `atrim=start=${clip.sourceIn.toFixed(4)}:duration=${Math.max(0.01, srcDur).toFixed(4)}`,
      "asetpts=PTS-STARTPTS",
      ...atempoChain(clip.speed),
      "aresample=48000",
      `volume=${(clip.volume * masterVolume).toFixed(4)}`,
    ];
    // The song under a clip that lowers it (the same curve as songLevel in duck.ts, by its corner points).
    if (clip.type === "audio") {
      const points = [0, ...levelTimes(quiet, clip.start, clip.start + dur).map((t) => t - clip.start), dur];
      if (points.length > 2) {
        const level = (t: number) => songLevel(quiet, clip.start + t);
        const curve = points.slice(1).reduceRight((rest, b, k) => {
          const a = points[k];
          const slope = b > a ? (level(b) - level(a)) / (b - a) : 0;
          return `if(lt(t,${b.toFixed(4)}),${level(a).toFixed(4)}+(${slope.toFixed(5)})*(t-${a.toFixed(4)}),${rest})`;
        }, level(dur).toFixed(4));
        f.push(`volume='${curve}':eval=frame`);
      }
    }
    if (clip.fadeIn > 0) f.push(`afade=t=in:st=0:d=${clip.fadeIn.toFixed(3)}`);
    if (clip.fadeOut > 0) f.push(`afade=t=out:st=${Math.max(0, dur - clip.fadeOut).toFixed(3)}:d=${clip.fadeOut.toFixed(3)}`);
    const delay = Math.round(clip.start * 1000);
    if (delay > 0) f.push(`adelay=${delay}:all=1`);
    chains.push(`[${idx}:a]${f.join(",")}[s${i}]`);
    labels.push(`[s${i}]`);
  });
  if (!labels.length) {
    return { inputs: ["-f", "lavfi", "-t", total.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"], filter: `[${firstInputIndex}:a]anull[aout]`, label: "[aout]" };
  }
  const mix = labels.length > 1 ? `${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0[mix]` : `${labels[0]}anull[mix]`;
  const final = `[mix]aformat=channel_layouts=stereo,apad,atrim=0:${total.toFixed(4)}[aout]`;
  return { inputs, filter: [...chains, mix, final].join(";"), label: "[aout]" };
}

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

/**
 * Capped CRF: constant quality, with a bitrate ceiling (Mbit/s at 1080p30, scaled by pixels and
 * frame rate) so grain- or glitch-heavy edits don't explode the file size.
 */
const QUALITY = {
  draft: { preset: "veryfast", crf: 26, capMbps: 6 },
  standard: { preset: "fast", crf: 21, capMbps: 10 },
  high: { preset: "medium", crf: 19, capMbps: 16 },
  max: { preset: "slow", crf: 16, capMbps: 30 },
} as const;

export interface RenderOutcome {
  file: string;
  key: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  size: number;
}

export interface FrameRangeSpec {
  project: Project;
  settings: ExportSettings;
  assets: Record<string, Asset>;
}

/** Load the assets a timeline references; fails clearly if any are missing. */
export async function collectAssets(project: Project, preset: Record<string, Asset> = {}): Promise<Record<string, Asset>> {
  const assets: Record<string, Asset> = { ...preset };
  for (const id of new Set(project.clips.flatMap(clipPhotos))) {
    if (!assets[id]) {
      const a = await getAsset(id);
      if (a) assets[id] = a;
    }
  }
  const missing = project.clips.filter((c) => (c.type === "media" || c.type === "audio") && c.assetId && !assets[c.assetId]);
  if (missing.length) throw new Error(`${missing.length} clip(s) reference media that no longer exists. Replace or remove them before exporting.`);
  return assets;
}

function encoderArgs(settings: ExportSettings, fps: number): string[] {
  const q = QUALITY[settings.quality] ?? QUALITY.high;
  const { width, height } = frameSize(settings.aspectRatio, settings.resolution);
  const capK = Math.round(q.capMbps * 1000 * ((width * height) / (1080 * 1920)) * Math.sqrt(fps / 30));
  const rate = settings.bitrate
    ? ["-b:v", `${settings.bitrate}k`, "-maxrate", `${Math.round(settings.bitrate * 1.5)}k`, "-bufsize", `${settings.bitrate * 2}k`]
    : ["-crf", String(q.crf), "-maxrate", `${capK}k`, "-bufsize", `${capK * 2}k`];
  return ["-c:v", "libx264", "-preset", q.preset, ...rate, "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", String(fps), "-g", String(fps * 2)];
}

/**
 * Render frames [n0, n1) of a project to a video-only H.264 file.
 * Runs inside a chunk process (or in-process for short renders).
 */
export async function renderFrames(
  spec: FrameRangeSpec,
  n0: number,
  n1: number,
  outFile: string,
  onFrames?: (done: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  registerFonts();
  const { project, settings, assets } = spec;
  const { width: W, height: H } = frameSize(settings.aspectRatio, settings.resolution);
  const fps = settings.fps;
  const renderable: Project = { ...project, settings: { ...project.settings, aspectRatio: settings.aspectRatio } };
  const t0s = n0 / fps;
  const t1s = n1 / fps;

  // Images used in this range: decode once, downscaled to what the frame can show.
  const needed = new Set(
    project.clips.filter((c) => (c.type === "media" || c.type === "fx") && c.start - 2 < t1s && c.start + c.duration + 2 > t0s).flatMap(clipPhotos),
  );
  const images = new Map<string, FrameSource>();
  const maxSide = Math.max(W, H) * 2.2;
  for (const id of needed) {
    const a = assets[id];
    if (!a || a.kind !== "image") continue;
    const key = a.files.master ?? a.files.preview ?? a.files.original;
    const img: Image = await loadImage(await fs.readFile(resolveKey(key)));
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = createCanvas(Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    images.set(a.id, { image: c as unknown as CanvasImageSource, width: c.width, height: c.height });
  }

  const readers = new Map<string, VideoReader>();
  const readerFor = (clip: Clip, a: Asset) => {
    let r = readers.get(clip.id);
    if (!r) {
      const sw = a.width ?? W;
      const sh = a.height ?? H;
      const s = Math.min(1, Math.max(W / sw, H / sh) * 1.25);
      const vw = Math.max(2, Math.round((sw * s) / 2) * 2);
      const vh = Math.max(2, Math.round((sh * s) / 2) * 2);
      const maxSpeed = Math.max(clip.speed, ...(clip.keyframes.speed ?? []).map((k) => k.v));
      const rate = Math.min(120, fps * Math.max(1, Math.ceil(maxSpeed)));
      r = new VideoReader(resolveKey(a.files.original), vw, vh, rate, a.duration ?? 0);
      readers.set(clip.id, r);
    }
    return r;
  };

  const env: RenderEnv = {
    pool: new SurfacePool(canvasFactory, W, H),
    factory: canvasFactory,
    assets,
    quality: "export",
    noise: makeNoiseTile(canvasFactory, 128, 7),
    getFrame(clip, asset, t) {
      if (asset.kind === "image") return images.get(asset.id) ?? null;
      const r = readers.get(clip.id);
      const c = r?.frameAt(t);
      return c && r ? { image: c as unknown as CanvasImageSource, width: r.width, height: r.height } : null;
    },
  };

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  const enc = spawn(
    FFMPEG,
    ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "pipe:0", ...encoderArgs(settings, fps), "-an", outFile],
    { windowsHide: true },
  );
  let encErr = "";
  enc.stderr.on("data", (d: Buffer) => (encErr = (encErr + d.toString()).slice(-6000)));
  const encDone = new Promise<number>((resolve) => enc.on("close", (code) => resolve(code ?? 1)));
  enc.stdin.on("error", () => undefined);
  const abort = () => enc.kill("SIGKILL");
  signal?.addEventListener("abort", abort, { once: true });
  const target = canvasFactory(W, H);
  try {
    for (let n = n0; n < n1; n++) {
      if (signal?.aborted) throw new CancelError();
      const t = n / fps;
      for (const { clip, lt } of visibleMediaAt(renderable, t)) {
        const a = clip.assetId ? assets[clip.assetId] : undefined;
        if (a?.kind === "video") await readerFor(clip, a).prepare(sourceTimeAt(clip, Math.max(0, lt)));
      }
      for (const [id, r] of readers) {
        const c = project.clips.find((x) => x.id === id);
        if (!c || t > c.start + c.duration + 2) {
          r.close();
          readers.delete(id);
        }
      }
      resetSurface(target);
      renderFrame(target, renderable, t, env);
      const raw = (target.canvas as unknown as Canvas).data();
      if (!enc.stdin.write(raw)) await new Promise<void>((r) => enc.stdin.once("drain", () => r()));
      if ((n - n0) % 5 === 4 || n === n1 - 1) onFrames?.(n - n0 + 1);
    }
    enc.stdin.end();
    const code = await encDone;
    if (signal?.aborted) throw new CancelError();
    if (code !== 0) throw new Error(`Encoder failed: ${encErr.trim().split("\n").slice(-4).join(" ")}`);
  } catch (e) {
    abort();
    await encDone.catch(() => 0);
    throw e;
  } finally {
    for (const r of readers.values()) r.close();
    signal?.removeEventListener("abort", abort);
  }
}

/** How many chunk processes to use for a render. */
export function renderConcurrency(frames: number, fps: number, width = 1080, height = 1920): number {
  const configured = Number(process.env.RENDER_WORKERS || 0);
  const cpu = Math.max(1, Math.floor(os.cpus().length / 2));
  // A chunk process (Skia surfaces, decoded media, x264) peaks at roughly 200 MB + 45 frame buffers
  // (~600 MB at 1080×1920). Too many at once exhausts memory and chunks die mid-render, so the
  // count is capped by what the machine can spare.
  const perChunk = 200 * 2 ** 20 + width * height * 4 * 45;
  const budget = Math.max(os.freemem(), os.totalmem() * 0.15) * 0.85;
  const byMemory = Math.max(1, Math.floor(budget / perChunk));
  const max = configured > 0 ? configured : Math.min(4, cpu, byMemory);
  // Each chunk should hold at least ~3 seconds so process start-up stays negligible.
  return Math.max(1, Math.min(max, Math.floor(frames / (fps * 3))));
}

function spawnChunk(specFile: string, n0: number, n1: number, out: string, onFrames: (n: number) => void, signal?: AbortSignal): Promise<void> {
  const tsxCli = require_.resolve("tsx/cli");
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "render-chunk.ts");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, script, specFile, String(n0), String(n1), out], { windowsHide: true, cwd: process.cwd(), env: process.env });
    let err = "";
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        const m = /^F (\d+)$/.exec(line);
        if (m) onFrames(Number(m[1]));
      }
    });
    child.stderr.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    const kill = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", kill, { once: true });
    child.on("error", reject);
    child.on("close", (code) => {
      signal?.removeEventListener("abort", kill);
      if (signal?.aborted) return reject(new CancelError());
      if (code === 0) return resolve();
      const detail = err.trim().split("\n").filter(Boolean).slice(-3).join(" ") || `Render chunk failed (${code})`;
      // 0xC0000409 / 0xC0000005 / failed allocations: the process ran out of memory.
      const oom = code === 3221226505 || code === 3221225477 || code === 134 || /no pixels|out of memory|allocation/i.test(detail);
      reject(new Error(oom ? `Ran out of memory while rendering (${detail}). Close other apps or export at a lower resolution, then try again.` : detail));
    });
  });
}

export async function renderProject(
  project: Project,
  settings: ExportSettings,
  outFile: string,
  opts: {
    onProgress?: (p: number, msg: string, eta: number | null) => Promise<void> | void;
    checkCancel?: () => void;
    signal?: AbortSignal;
    assets?: Record<string, Asset>;
    /** Force the number of chunk processes (0 = render in this process). */
    workers?: number;
  } = {},
): Promise<RenderOutcome> {
  const total = projectDuration(project);
  if (total <= 0.05) throw new Error("The timeline is empty — generate or add clips before exporting.");
  const { width: W, height: H } = frameSize(settings.aspectRatio, settings.resolution);
  const fps = settings.fps;
  const frames = Math.max(1, Math.round(total * fps));
  const assets = await collectAssets(project, opts.assets);
  const spec: FrameRangeSpec = { project, settings, assets };

  const work = path.join(dirs.tmp, `render-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(work, { recursive: true });
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  const chunks = opts.workers ?? renderConcurrency(frames, fps, W, H);
  const t0 = Date.now();
  const done: number[] = [];
  let lastReport = 0;
  const report = () => {
    const sum = done.reduce((a, b) => a + b, 0);
    const now = Date.now();
    if (now - lastReport < 250 && sum < frames) return;
    lastReport = now;
    const frac = sum / frames;
    const elapsed = (now - t0) / 1000;
    const eta = frac > 0.03 ? (elapsed / frac) * (1 - frac) + 1 : null;
    void opts.onProgress?.(frac * 0.95, `Rendering frame ${sum} of ${frames}${chunks > 1 ? ` · ${chunks} parallel workers` : ""}`, eta);
    try {
      opts.checkCancel?.();
    } catch (e) {
      userCanceled = true;
      ac.abort();
      throw e;
    }
  };
  // `ac` also stops sibling chunks when one fails; only a user cancel is reported as "canceled".
  let userCanceled = false;
  const ac = new AbortController();
  opts.signal?.addEventListener(
    "abort",
    () => {
      userCanceled = true;
      ac.abort();
    },
    { once: true },
  );

  try {
    const segments: string[] = [];
    // workers: 0 renders inside this process (tests, scripts). Otherwise even a single chunk runs in
    // its own process: if the machine runs out of memory (e.g. an 8 GB Codespace), the system
    // kills that process and the export fails with a clear message, instead of the worker dying.
    if (opts.workers === 0) {
      const seg = path.join(work, "seg0.mp4");
      segments.push(seg);
      done[0] = 0;
      await renderFrames(spec, 0, frames, seg, (n) => {
        done[0] = n;
        report();
      }, ac.signal);
    } else {
      const specFile = path.join(work, "spec.json");
      await fs.writeFile(specFile, JSON.stringify(spec));
      const per = Math.ceil(frames / chunks);
      const jobs: Promise<void>[] = [];
      const retry: { k: number; n0: number; n1: number; seg: string; onFrames: (n: number) => void }[] = [];
      for (let k = 0; k < chunks; k++) {
        const n0 = k * per;
        const n1 = Math.min(frames, n0 + per);
        if (n0 >= n1) break;
        const seg = path.join(work, `seg${k}.mp4`);
        segments.push(seg);
        done[k] = 0;
        const onFrames = (n: number) => {
          done[k] = n;
          try {
            report();
          } catch {
            /* cancel handled via abort */
          }
        };
        // A chunk that fails (usually memory pressure) is retried once after the others finish,
        // one at a time, when the machine has the most room.
        jobs.push(
          spawnChunk(specFile, n0, n1, seg, onFrames, ac.signal).catch((e) => {
            if (ac.signal.aborted) throw e;
            console.warn(`[render] chunk ${k} failed, will retry: ${(e as Error).message}`);
            retry.push({ k, n0, n1, seg, onFrames });
          }),
        );
      }
      const results = await Promise.allSettled(jobs);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      if (failed) {
        ac.abort();
        throw failed.reason;
      }
      for (const r of retry.sort((a, b) => a.k - b.k)) {
        if (userCanceled) break;
        done[r.k] = 0;
        await spawnChunk(specFile, r.n0, r.n1, r.seg, r.onFrames, ac.signal);
      }
    }
    if (userCanceled) throw new CancelError();

    // Join segments (stream copy) and mix the audio in one pass.
    await opts.onProgress?.(0.96, "Mixing audio and finishing", 2);
    const list = path.join(work, "segments.txt");
    await fs.writeFile(list, segments.map((s) => `file '${s.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    const audio = buildAudioGraph(project, assets, total, settings.audioVolume, 1);
    await run(
      FFMPEG,
      [
        "-v", "error", "-y",
        "-f", "concat", "-safe", "0", "-i", list,
        ...audio.inputs,
        "-filter_complex", audio.filter,
        "-map", "0:v", "-map", audio.label,
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart",
        "-t", total.toFixed(4),
        outFile,
      ],
      { signal: ac.signal },
    );
  } catch (e) {
    await fs.rm(outFile, { force: true });
    if (userCanceled) throw new CancelError();
    throw e;
  } finally {
    // RENDER_KEEP_WORK=1 keeps spec.json and segments for debugging a failed export.
    if (process.env.RENDER_KEEP_WORK === "1") console.warn(`[render] work files kept in ${work}`);
    else await fs.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }

  // Verify the output really plays: streams, size and duration.
  const info = await probe(outFile);
  if (!info.hasVideo || !info.hasAudio) throw new Error("Export verification failed: missing video or audio stream.");
  if (info.width !== W || info.height !== H) throw new Error(`Export verification failed: expected ${W}x${H}, got ${info.width}x${info.height}.`);
  if (Math.abs(info.duration - total) > Math.max(0.25, 2 / fps)) throw new Error(`Export verification failed: duration ${info.duration.toFixed(2)}s, expected ${total.toFixed(2)}s.`);
  const stat = await fs.stat(outFile);
  return { file: outFile, key: keyOf(outFile), width: W, height: H, fps, duration: info.duration, size: stat.size };
}

export async function runRender(ctx: JobContext) {
  const { project, settings } = ctx.job.payload as { project: Project; settings: ExportSettings };
  const safeName = (settings.fileName || project.name || "reel").replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "reel";
  const out = path.join(dirs.renders, ctx.job.id, `${safeName}.mp4`);
  await ctx.update(0.01, "Preparing media");
  const res = await renderProject(project, settings, out, {
    onProgress: (p, msg, eta) => ctx.update(p, msg, eta),
    checkCancel: () => ctx.checkCancel(),
    signal: ctx.signal,
  });
  ctx.result({ file: res.key, width: res.width, height: res.height, fps: res.fps, duration: res.duration, size: res.size });
  await ctx.update(1, "Export ready", 0);
}
