/**
 * Ready copies (phone build): a video bigger than 1440p (4K from a pro camera, say) is copied once,
 * in the background, to 1440p in the phone's storage. The export reads the copy instead of the
 * original whenever the copy is sharp enough for that clip (see `readyCopyFits`): decoding and
 * drawing a 4K picture for every frame of the reel is most of the work of exporting 4K footage.
 *
 * The copy has exactly the original's frames at exactly the same times (only smaller), so the
 * export, steadying and every edit line up the same with either file. The original is never changed.
 * The copy waits while an export runs, so it never slows an export down.
 */
import { sourceTimeAt, transformAt } from "@/lib/engine/keyframes";
import { correctionAt, steadyOn } from "@/lib/engine/stabilize";
import type { Asset, Clip } from "@/lib/engine/types";
import { blobReader, readVideoTrack } from "./demux";
import { FastVideo } from "./fast-video";
import { Mp4Writer, type Mp4Sink } from "./mp4";
import { openWritable, readFile, remove } from "./opfs";

/** The copy's shorter side: sharp for 1080p and 1440p reels, with room left for zooms. */
export const READY_SHORT_SIDE = 1440;
export const READY_FILE = "ready.mp4";
const SETTING = "reel-ready-copies";

export function readyCopiesOn(): boolean {
  try {
    return localStorage.getItem(SETTING) !== "off";
  } catch {
    return true;
  }
}

/** Size of the copy for a picture of w×h, or null when the video isn't bigger than the copy would be. */
export function readySize(w: number, h: number): { width: number; height: number } | null {
  const short = Math.min(w, h);
  if (!(short > READY_SHORT_SIDE + 16)) return null;
  const k = READY_SHORT_SIDE / short;
  const even = (x: number) => Math.max(2, Math.round((x * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export function wantsReadyCopy(a: Asset): boolean {
  return a.kind === "video" && a.status === "ready" && !a.files.ready && !a.readyFailed && !!readySize(a.width ?? 0, a.height ?? 0);
}

/**
 * Is the copy sharp enough for a clip? `need` is how much the clip enlarges the copy at its biggest
 * (fit, zoom, crop, camera moves): at or below 1 the copy has at least as many pixels as the reel shows.
 */
export function readyCopyFits(need: number): boolean {
  return need <= 1.001;
}

/**
 * How much a clip enlarges a source picture of sw×sh at its biggest, in a W×H reel: its fit, zoom
 * and crop keyframes, a turn (which needs a bigger picture to hide the corners) and steadying's zoom.
 * At or below 1 the source has at least as many pixels as the reel shows of it.
 */
export function clipEnlargement(clip: Clip, asset: Asset, sw: number, sh: number, W: number, H: number): number {
  const base = clip.fit === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const shake = clip.effects.find((e) => e.enabled && e.type === "shake");
  let zoom = 1;
  let turn = shake ? 0.8 * shake.amount : 0;
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const tr = transformAt(clip, (clip.duration * i) / N);
    zoom = Math.max(zoom, Math.abs(tr.scaleX), Math.abs(tr.scaleY));
    turn = Math.max(turn, Math.abs(tr.rotation) + (shake ? 0.8 * shake.amount : 0));
  }
  let rotCover = 1;
  if (clip.fit === "cover" && turn > 0.01) {
    const a = ((turn * Math.PI) / 180) % Math.PI;
    rotCover = Math.min(Math.abs(Math.cos(a)) + (Math.max(W, H) / Math.min(W, H)) * Math.abs(Math.sin(a)), 2.5);
  }
  let steady = 1;
  if (asset.kind === "video" && steadyOn(clip.stabilize, asset.stab)) {
    for (let i = 0; i <= N; i++) steady = Math.max(steady, correctionAt(asset.stab, sourceTimeAt(clip, (clip.duration * i) / N)).s);
  }
  // A little room for rounding and the shake's moves.
  return base * zoom * rotCover * steady * 1.02;
}

const us = (sec: number) => Math.round(sec * 1e6);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ReadyCopyResult {
  width: number;
  height: number;
  bytes: number;
  frames: number;
}

/** Makes the copy of `file` at `outKey`. Throws (and leaves a partial file for the caller to remove) on failure. */
export async function makeReadyCopy(
  file: Blob,
  outKey: string,
  o: { signal: AbortSignal; paused?: () => boolean; onProgress?: (f: number) => void },
): Promise<ReadyCopyResult> {
  const { videoConfig } = await import("./render");
  const fv = await FastVideo.open(file);
  if (!fv) throw new Error("This phone can't read this video the fast way");
  const enc: { e: VideoEncoder | null } = { e: null };
  try {
    const times = fv.frameTimes;
    if (times.length < 2) throw new Error("The video has too few frames");
    const first = await fv.frameAt(times[0]);
    if (!first) throw new Error("Couldn't read the first frame");
    const size = readySize(first.width, first.height);
    if (!size) throw new Error("The video isn't bigger than 1440p");
    const { width: W, height: H } = size;
    const span = times[times.length - 1] - times[0];
    const fps = (times.length - 1) / Math.max(span, 1e-3);
    // High enough that the copy looks like the original after the export compresses it again.
    const bitrate = Math.round(14e6 * ((W * H) / (1440 * 2560)) * Math.sqrt(Math.min(Math.max(fps, 24), 120) / 30));
    const cfg = await videoConfig(W, H, Math.min(60, Math.max(1, Math.round(fps))), bitrate);

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const out = await openWritable(outKey);
    const mux = new Mp4Writer();
    let failure: Error | null = null;
    let writing: Promise<void> = Promise.resolve();
    let configured = false;
    try {
      await mux.startStream(out as unknown as Mp4Sink);
      enc.e = new VideoEncoder({
        output: (chunk, meta) => {
          if (!configured) {
            const desc = meta?.decoderConfig?.description;
            if (!desc) {
              failure = new Error("The video encoder gave no H.264 configuration");
              return;
            }
            mux.addVideo(W, H, fps, toBytes(desc));
            configured = true;
          }
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          const dur = chunk.duration ?? us(1 / fps);
          writing = writing.then(() => mux.addVideoChunkStreamed(data, chunk.timestamp, dur, chunk.type === "key")).catch((e) => void (failure ??= e as Error));
        },
        error: (e) => (failure = e instanceof Error ? e : new Error(String(e))),
      });
      enc.e.configure(cfg);

      let lastKey = -Infinity;
      const step = span / (times.length - 1);
      for (let i = 0; i < times.length; i++) {
        if (o.signal.aborted) throw new Error("Cancelled");
        while (o.paused?.()) {
          await sleep(300);
          if (o.signal.aborted) throw new Error("Cancelled");
        }
        if (failure) throw failure;
        const f = i === 0 ? first : await fv.frameAt(times[i]);
        if (!f) throw new Error("The video decoder stopped early");
        ctx.drawImage(f.image, 0, 0, W, H);
        const t = times[i];
        const dur = i + 1 < times.length ? times[i + 1] - t : step;
        const key = t - lastKey >= 1 - 1e-6;
        if (key) lastKey = t;
        const vf = new VideoFrame(canvas, { timestamp: us(t), duration: Math.max(1, us(dur)) });
        enc.e.encode(vf, { keyFrame: key });
        vf.close();
        while (enc.e.encodeQueueSize > 4) await sleep(4);
        if (i % 15 === 0) o.onProgress?.(i / times.length);
      }
      await enc.e.flush();
      await writing;
      if (failure) throw failure;
      const bytes = await mux.finishStream();
      await out.close();

      // Check it: every frame there, at the original's times, and readable the fast way.
      const copy = await readFile(outKey);
      const track = copy ? await readVideoTrack(blobReader(copy, 1024 * 1024), copy.size).catch(() => null) : null;
      if (!copy || !track) throw new Error("The ready copy can't be read back");
      const pts = track.samples.map((s) => s.pts).sort((a, b) => a - b);
      if (pts.length !== times.length) throw new Error(`The ready copy has ${pts.length} frames, the video ${times.length}`);
      const off = pts.reduce((m, p, i) => Math.max(m, Math.abs(p - times[i])), 0);
      if (off > 0.002) throw new Error(`The ready copy's frame times are off by ${Math.round(off * 1000)} ms`);
      const check = await FastVideo.open(copy);
      if (!check) throw new Error("The ready copy can't be decoded");
      check.close();
      o.onProgress?.(1);
      return { width: W, height: H, bytes, frames: times.length };
    } catch (e) {
      await out.abort().catch(() => undefined);
      throw e;
    }
  } finally {
    if (enc.e && enc.e.state !== "closed") enc.e.close();
    fv.close();
  }
}

function toBytes(d: AllowSharedBufferSource): Uint8Array {
  if (d instanceof ArrayBuffer) return new Uint8Array(d.slice(0));
  const v = d as ArrayBufferView;
  return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer);
}

/* ------------------------------------------------------------------ */
/* The background queue                                                 */
/* ------------------------------------------------------------------ */

export interface ReadyCopyDeps {
  getAsset(id: string): Promise<Asset | null>;
  saveAsset(a: Asset): Promise<Asset>;
  listAssets(): Promise<Asset[]>;
  /** True while an export runs: copies wait so the export gets the whole phone. */
  exportBusy(): boolean;
}

export interface ReadyCopyStatus {
  making: { name: string; progress: number } | null;
  waiting: number;
}

let deps: ReadyCopyDeps | null = null;
const queue: string[] = [];
let running = false;
let current: AbortController | null = null;
let making: ReadyCopyStatus["making"] = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function onReadyCopyChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const readyCopyStatus = (): ReadyCopyStatus => ({ making, waiting: queue.length });

/** Called once when the phone build starts: looks for videos that still need a copy, a little later. */
export function initReadyCopies(d: ReadyCopyDeps) {
  if (deps) return;
  deps = d;
  setTimeout(() => void scanReadyCopies(), 8000);
}

/** Queues every video that needs a copy (and re-makes copies whose file went missing, e.g. after a restore). */
export async function scanReadyCopies() {
  if (!deps || !readyCopiesOn()) return;
  for (let a of await deps.listAssets()) {
    if (a.files.ready && !(await readFile(a.files.ready).catch(() => null))) {
      a = await deps.saveAsset(withoutCopy(a));
    }
    if (wantsReadyCopy(a)) queueReadyCopy(a.id);
  }
}

export function queueReadyCopy(id: string) {
  if (!deps || !readyCopiesOn() || queue.includes(id)) return;
  queue.push(id);
  emit();
  void pump();
}

async function pump() {
  if (running || !deps) return;
  running = true;
  try {
    while (queue.length && readyCopiesOn()) {
      const id = queue.shift()!;
      await makeFor(id).catch((e) => console.warn("[ready copy]", id, e));
    }
  } finally {
    running = false;
    emit();
  }
}

async function makeFor(id: string) {
  const d = deps!;
  const a = await d.getAsset(id);
  if (!a || !wantsReadyCopy(a)) return;
  const file = await readFile(a.files.original);
  if (!file) return;
  const key = `assets/${id}/${READY_FILE}`;
  const ac = new AbortController();
  current = ac;
  making = { name: a.name, progress: 0 };
  emit();
  let lastEmit = 0;
  try {
    const t0 = performance.now();
    const r = await makeReadyCopy(file, key, {
      signal: ac.signal,
      paused: d.exportBusy,
      onProgress: (f) => {
        making = { name: a.name, progress: f };
        if (performance.now() - lastEmit > 500) {
          lastEmit = performance.now();
          emit();
        }
      },
    });
    const fresh = await d.getAsset(id);
    // Deleted or replaced meanwhile: the copy is of a file that's gone.
    if (!fresh || fresh.files.original !== a.files.original || ac.signal.aborted) {
      await remove(key).catch(() => undefined);
      return;
    }
    await d.saveAsset({ ...fresh, files: { ...fresh.files, ready: key }, ready: { width: r.width, height: r.height, bytes: r.bytes } });
    console.info(`[ready copy] ${a.name}: ${r.width}×${r.height}, ${r.frames} frames, ${Math.round(r.bytes / 1e6)} MB in ${Math.round((performance.now() - t0) / 1000)} s`);
  } catch (e) {
    await remove(key).catch(() => undefined);
    if (ac.signal.aborted) return;
    const fresh = await d.getAsset(id);
    // Don't try this video again: the export simply keeps reading the original.
    if (fresh) await d.saveAsset({ ...fresh, readyFailed: ((e as Error)?.message || String(e)).slice(0, 200) });
    throw e;
  } finally {
    current = null;
    making = null;
    emit();
  }
}

function withoutCopy(a: Asset): Asset {
  const files = { ...a.files };
  delete files.ready;
  const next: Asset = { ...a, files };
  delete next.ready;
  delete next.readyFailed;
  return next;
}

/** Ready copies in storage: how many and how big. */
export async function readyCopyTotals(): Promise<{ count: number; bytes: number }> {
  if (!deps) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const a of await deps.listAssets()) {
    if (!a.files.ready) continue;
    count++;
    bytes += a.ready?.bytes ?? 0;
  }
  return { count, bytes };
}

/** Turns ready copies on (and makes the missing ones) or off (and deletes them all). */
export async function setReadyCopies(on: boolean): Promise<void> {
  try {
    localStorage.setItem(SETTING, on ? "on" : "off");
  } catch {
    /* private mode: stays as it was */
  }
  if (!deps) return;
  if (on) {
    // A video that failed before gets another try.
    for (const a of await deps.listAssets()) if (a.readyFailed) await deps.saveAsset(withoutCopy(a));
    await scanReadyCopies();
    return;
  }
  queue.length = 0;
  current?.abort();
  for (const a of await deps.listAssets()) {
    if (!a.files.ready && !a.readyFailed) continue;
    if (a.files.ready) await remove(a.files.ready).catch(() => undefined);
    await deps.saveAsset(withoutCopy(a));
  }
  emit();
}
