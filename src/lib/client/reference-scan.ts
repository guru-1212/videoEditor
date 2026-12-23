"use client";
/**
 * Measure a reference reel in the browser: play it (muted, at normal speed, double for a long one) and summarise every
 * frame the browser shows (brightness, colour histogram, change since the last frame), and run
 * the beat analyzer on its sound. engine/reference.ts turns that into a template.
 */
import { estimateStep, lumaOf, motionSize, NO_STEP } from "@/lib/engine/camera-motion";
import { GRID_H, GRID_W } from "@/lib/engine/transition-kind";
import { detectEvents, HIST_BINS, histDistance, type RefFrame, type RefMusic, type ReferenceScan } from "@/lib/engine/reference";
import type { SubjectSample } from "@/lib/engine/shot-look";
import { analyzeInBackground } from "@/lib/local/analyze-runner";
import { loadPose, sampleAt } from "./pose";
import { closeVideo, decodeAudio, monoOf, openVideo, seekVideo } from "@/lib/local/media";

/** Longest stretch of a reference that is measured (reels are shorter; long videos are cut). */
export const MAX_REFERENCE_S = 180;
/** A reference up to this long is scanned at normal speed (more frames, fewer skipped), longer ones at double speed. */
const CAREFUL_S = 75;
const PIXELS = 48 * 48;
const SR = 22050;

export interface ScanResult {
  scan: ReferenceScan;
  music: RefMusic;
  thumb: string | null;
  warnings: string[];
}

type Progress = (fraction: number, message: string) => void;

/**
 * `video` is the reference; `audio` its sound when a site gave it as a separate file.
 * `mount`, when given, shows the reference playing while it is measured.
 */
export async function scanReference(video: Blob, audio: Blob | null, onProgress: Progress, signal: AbortSignal, mount?: HTMLElement | null): Promise<ScanResult> {
  const warnings: string[] = [];
  let videoPart = 0;
  let audioPart = 0;
  let audioMsg = "Finding the beat";
  const report = (msg?: string) => onProgress(Math.min(0.99, videoPart * 0.75 + audioPart * 0.25), msg ?? (videoPart < 1 ? "Watching the edit" : audioMsg));

  // The sound and the picture are measured at the same time (the beat analyzer runs in a worker).
  const musicP = measureMusic(audio ?? video, signal, (f, m) => {
    audioPart = f;
    audioMsg = m;
    report();
  }).catch((e) => {
    if (signal.aborted) throw e;
    console.warn("[reference] no music", e);
    return null;
  });
  const frames = await measureFrames(video, signal, (f) => {
    videoPart = f;
    report();
  }, mount);
  report("Finding the beat");
  const music = await musicP;
  if (signal.aborted) throw new Error("Cancelled");
  if (frames.duration > MAX_REFERENCE_S) warnings.push(`Only the first ${Math.round(MAX_REFERENCE_S / 60)} minutes were measured.`);
  onProgress(1, "Done");
  if (!frames.subjects) warnings.push("Couldn't look for people in this reel: your clips fill its shots in your order.");
  return {
    scan: { duration: Math.min(frames.duration, MAX_REFERENCE_S), frames: frames.frames, aspect: frames.aspect, ...(frames.subjects ? { subjects: frames.subjects } : {}) },
    music,
    thumb: frames.thumb,
    warnings,
  };
}

async function measureMusic(file: Blob, signal: AbortSignal, onProgress: Progress): Promise<RefMusic> {
  onProgress(0.05, "Reading the sound");
  const buf = await decodeAudio(file, SR, 1);
  let mono = monoOf(buf);
  if (mono.length > MAX_REFERENCE_S * SR) mono = mono.slice(0, MAX_REFERENCE_S * SR);
  // Silent (or nearly): nothing to follow.
  let sum = 0;
  for (let i = 0; i < mono.length; i += 16) sum += mono[i] * mono[i];
  if (!mono.length || Math.sqrt(sum / (mono.length / 16)) < 0.003) return null;
  const a = await analyzeInBackground(mono, SR, { sensitivity: 0.5, manualBpm: null }, (f, m) => onProgress(0.1 + f * 0.9, m || "Finding the beat"), signal);
  return { bpm: a.bpm, beats: a.beats, downbeats: a.downbeats, sections: a.sections, energy: a.energy, onsets: a.onsets };
}

/* ------------------------------------------------------------------ */
/* Frames                                                              */
/* ------------------------------------------------------------------ */

interface FrameRun {
  frames: RefFrame[];
  /** The main person a few times a second (missing: the pose finder couldn't run). */
  subjects?: SubjectSample[];
  duration: number;
  thumb: string | null;
  aspect: number;
}

/** The video element; frame callbacks are missing in older browsers. */
type VideoWithFrames = HTMLVideoElement;

async function measureFrames(file: Blob, signal: AbortSignal, onProgress: (f: number) => void, mount?: HTMLElement | null): Promise<FrameRun> {
  const url = URL.createObjectURL(file);
  let v: VideoWithFrames | null = null;
  try {
    v = (await openVideo(url).catch(() => {
      throw new Error("This phone can't play this video. Try an MP4 file.");
    })) as VideoWithFrames;
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!duration) throw new Error("Couldn't read the video's length.");
    const end = Math.min(duration, MAX_REFERENCE_S);
    const ar = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 9 / 16;
    const w = Math.max(8, Math.round(Math.sqrt(PIXELS * ar)));
    const h = Math.max(8, Math.round(PIXELS / w));
    const meter = new FrameMeter(w, h, motionSize(ar));
    let thumb: string | null = null;
    // Who is in each shot (framing, place, movement): a few times a second while it plays.
    const poseOn = await Promise.race([loadPose(), new Promise<boolean>((r) => setTimeout(() => r(false), 20_000))]);
    const subjects: SubjectSample[] = [];
    const gap = Math.max(0.2 * (end <= CAREFUL_S ? 1 : 2), end / 300);
    const grabThumb = (t: number) => {
      if (poseOn && (!subjects.length || t - subjects[subjects.length - 1].t >= gap - 1e-3)) subjects.push(sampleAt(t, v!, v!.videoWidth, v!.videoHeight, subjects[subjects.length - 1]));
      if (thumb || t < end * 0.3) return;
      thumb = snapshot(v!, ar);
    };

    // Show it playing where the page asked (and so the browser surely draws its frames).
    if (mount) {
      v.className = "h-full w-full object-contain";
      mount.replaceChildren(v);
    } else {
      Object.assign(v.style, { position: "fixed", left: "0", bottom: "0", width: "2px", height: "2px", opacity: "0.01", pointerEvents: "none" });
      document.body.appendChild(v);
    }

    const scanPart = (f: number) => onProgress(f * 0.9);
    // Normal speed reads the camera moves best (a busy phone skips frames at double speed); a long
    // reference is played faster so the wait stays reasonable.
    const rate = end <= CAREFUL_S ? 1 : 2;
    const played = "requestVideoFrameCallback" in v ? await byPlaying(v, meter, end, rate, signal, scanPart, grabThumb) : false;
    if (!played) {
      // No frame callbacks (or the video wouldn't play): step through it instead, 10 frames a second.
      meter.reset();
      subjects.length = 0;
      for (let t = 0; t < end; t += 0.1) {
        if (signal.aborted) throw new Error("Cancelled");
        await seekVideo(v, t);
        meter.add(v, t);
        grabThumb(t);
        scanPart(t / end);
      }
    }
    if (!thumb) thumb = snapshot(v, ar);
    if (meter.frames.length < 10) throw new Error("Couldn't read the video's frames.");
    const frames = meter.frames.slice();
    await sharpenCuts(v, meter, frames, played, signal, (f) => onProgress(0.9 + f * 0.1));
    return { frames, duration, thumb, aspect: ar, ...(poseOn ? { subjects } : {}) };
  } finally {
    if (v) {
      closeVideo(v);
      v.remove();
    }
    URL.revokeObjectURL(url);
  }
}

/** Play at the given speed and measure each frame the browser presents. False if it never played. */
function byPlaying(v: VideoWithFrames, meter: FrameMeter, end: number, rate: number, signal: AbortSignal, onProgress: (f: number) => void, grabThumb: (t: number) => void): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    let handle = 0;
    let settled = false;
    let last = -1;
    const finish = (ok: boolean, err?: Error) => {
      if (settled) return;
      settled = true;
      clearInterval(watch);
      if (handle) v.cancelVideoFrameCallback(handle);
      v.removeEventListener("ended", onEnded);
      signal.removeEventListener("abort", onAbort);
      v.pause();
      if (err) reject(err);
      else resolve(ok);
    };
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      const t = meta.mediaTime;
      if (t > last + 1e-4) {
        meter.add(v, t);
        grabThumb(t);
        last = t;
        onProgress(Math.min(1, t / end));
      }
      if (t >= end - 0.02) return finish(true);
      handle = v.requestVideoFrameCallback(onFrame);
    };
    const onEnded = () => finish(meter.frames.length >= 10);
    const onAbort = () => finish(false, new Error("Cancelled"));
    signal.addEventListener("abort", onAbort, { once: true });
    v.addEventListener("ended", onEnded);
    // Stalled: no new frame for 4 s.
    let lastSeen = Date.now();
    let seen = -1;
    const watch = setInterval(() => {
      if (last !== seen) {
        seen = last;
        lastSeen = Date.now();
      } else if (Date.now() - lastSeen > 4000) finish(meter.frames.length >= 10 && last >= end * 0.9);
    }, 500);
    handle = v.requestVideoFrameCallback(onFrame);
    v.muted = true;
    v.currentTime = 0;
    v.playbackRate = rate;
    v.play().catch(() => finish(false));
  });
}

/**
 * The fast pass can skip frames (a busy phone at double speed, or the 10-a-second fallback), so a
 * cut is only known to lie somewhere between two measured frames. Find the exact frame: seek
 * between them, halving the gap, and check which shot each point shows.
 */
async function sharpenCuts(v: HTMLVideoElement, meter: FrameMeter, frames: RefFrame[], played: boolean, signal: AbortSignal, onProgress: (f: number) => void) {
  const gaps = frames
    .slice(1)
    .map((f, i) => f.t - frames[i].t)
    .filter((g) => g > 0.004)
    .sort((a, b) => a - b);
  // One frame of the video: the shortest gaps seen while playing (assume 30 fps when stepping).
  const frame = played && gaps.length ? Math.min(1 / 20, Math.max(1 / 60, gaps[Math.floor(gaps.length * 0.05)])) : 1 / 30;
  const loose = detectEvents(frames)
    .filter((e) => e.kind === "cut" || e.kind === "whip")
    .map((e) => frames.findIndex((f) => f.t === e.t))
    .filter((i) => i > 0 && frames[i].t - frames[i - 1].t > frame * 1.5)
    .slice(0, 150);
  for (let n = 0; n < loose.length; n++) {
    if (signal.aborted) throw new Error("Cancelled");
    const i = loose[n];
    const before = frames[i - 1];
    const after = frames[i];
    let lo = before.t;
    let hi = after.t;
    while (hi - lo > frame * 0.75) {
      const mid = (lo + hi) / 2;
      await seekVideo(v, mid);
      const h = meter.histogram(v);
      if (histDistance(h, after.hist) < histDistance(h, before.hist)) hi = mid;
      else lo = mid;
    }
    frames[i] = { ...after, t: Math.round(((lo + hi) / 2) * 1000) / 1000 };
    onProgress((n + 1) / loose.length);
  }
}

/** A small frame of the reference for its card (JPEG data URL). */
function snapshot(v: HTMLVideoElement, ar: number): string | null {
  try {
    const h = 240;
    const w = Math.round(h * ar);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(v, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.7);
  } catch {
    return null;
  }
}

/** Summarises frames into RefFrame values on a tiny canvas. */
class FrameMeter {
  readonly frames: RefFrame[] = [];
  private readonly ctx: CanvasRenderingContext2D;
  private prev: Float32Array | null = null;
  private readonly diffs: Float32Array;
  /** Larger grey frames for the camera moves (zoom, pan, turn, shake). */
  private readonly mctx: CanvasRenderingContext2D;
  private mPrev: { t: number; lum: Float32Array } | null = null;

  constructor(
    private readonly w: number,
    private readonly h: number,
    private readonly m: { w: number; h: number },
  ) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    this.ctx = c.getContext("2d", { willReadFrequently: true })!;
    this.diffs = new Float32Array(w * h);
    const mc = document.createElement("canvas");
    mc.width = m.w;
    mc.height = m.h;
    this.mctx = mc.getContext("2d", { willReadFrequently: true })!;
  }

  reset() {
    this.frames.length = 0;
    this.prev = null;
    this.mPrev = null;
  }

  /**
   * The camera move since the last frame measured for it, about every 60 ms of video: each step
   * then moves enough to measure well, and a phone playing at double speed keeps up.
   */
  private motion(v: HTMLVideoElement, t: number): RefFrame["cam"] {
    if (this.mPrev && t - this.mPrev.t < 0.055) return undefined;
    const { w, h } = this.m;
    this.mctx.drawImage(v, 0, 0, w, h);
    const lum = lumaOf(this.mctx.getImageData(0, 0, w, h).data, w * h);
    const prev = this.mPrev;
    this.mPrev = { t, lum };
    if (!prev) return undefined;
    // A long gap (a busy phone skipped frames) is still one step: matched if it can be, otherwise
    // bridged later with the speed around it.
    const step = (t - prev.t <= 0.5 ? estimateStep(prev.lum, lum, w, h) : null) ?? NO_STEP;
    return { ...step, from: Math.round(prev.t * 1000) / 1000 };
  }

  /** The colour histogram of what the video shows now (not added to the frames). */
  histogram(v: HTMLVideoElement): number[] {
    const { w, h } = this;
    this.ctx.drawImage(v, 0, 0, w, h);
    const d = this.ctx.getImageData(0, 0, w, h).data;
    const n = w * h;
    const hist = new Array<number>(HIST_BINS).fill(0);
    for (let p = 0; p < d.length; p += 4) {
      hist[(Math.min(3, ((d[p] / 255) * 4) | 0) << 4) | (Math.min(3, ((d[p + 1] / 255) * 4) | 0) << 2) | Math.min(3, ((d[p + 2] / 255) * 4) | 0)]++;
    }
    return hist.map((c) => c / n);
  }

  add(v: HTMLVideoElement, t: number) {
    const { w, h } = this;
    this.ctx.drawImage(v, 0, 0, w, h);
    const d = this.ctx.getImageData(0, 0, w, h).data;
    const n = w * h;
    const lum = new Float32Array(n);
    const hist = new Array<number>(HIST_BINS).fill(0);
    let sy = 0;
    let sy2 = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let ss = 0;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = d[p] / 255;
      const g = d[p + 1] / 255;
      const b = d[p + 2] / 255;
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      lum[i] = y;
      sy += y;
      sy2 += y * y;
      sr += r;
      sg += g;
      sb += b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      ss += mx > 0 ? (mx - mn) / mx : 0;
      hist[(Math.min(3, (r * 4) | 0) << 4) | (Math.min(3, (g * 4) | 0) << 2) | Math.min(3, (b * 4) | 0)]++;
    }
    let diff = 0;
    let peak = 0;
    if (this.prev) {
      for (let i = 0; i < n; i++) {
        const v = Math.abs(lum[i] - this.prev[i]);
        this.diffs[i] = v;
        diff += v;
      }
      diff /= n;
      // The part of the picture that changed most: a repeated frame has none.
      this.diffs.sort();
      peak = this.diffs[Math.floor(n * 0.96)];
    }
    this.prev = lum;
    // Cinema bars: the top and bottom eighths black while the middle isn't.
    const band = Math.max(1, Math.round(h / 8));
    const rowsMean = (from: number, to: number) => {
      let s = 0;
      for (let yy = from; yy < to; yy++) for (let x = 0; x < w; x++) s += lum[yy * w + x];
      return s / Math.max(1, (to - from) * w);
    };
    const top = rowsMean(0, band);
    const bottom = rowsMean(h - band, h);
    const middle = rowsMean(band, h - band);
    const meanY = sy / n;
    // Fine detail (lost in motion blur), the darkest level (lifted blacks) and a small colour grid
    // (to tell transitions apart).
    let edge = 0;
    for (let yy = 0; yy < h; yy++) for (let x = 1; x < w; x++) edge += Math.abs(lum[yy * w + x] - lum[yy * w + x - 1]);
    edge /= h * (w - 1);
    const low = lum.slice().sort()[Math.floor(n * 0.03)];
    const grid = new Array<number>(GRID_W * GRID_H * 3).fill(0);
    for (let gy = 0; gy < GRID_H; gy++) {
      const y0 = Math.floor((gy * h) / GRID_H);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / GRID_H));
      for (let gx = 0; gx < GRID_W; gx++) {
        const x0 = Math.floor((gx * w) / GRID_W);
        const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / GRID_W));
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let yy = y0; yy < y1; yy++) for (let x = x0; x < x1; x++) sum += d[(yy * w + x) * 4 + c];
          grid[(gy * GRID_W + gx) * 3 + c] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
        }
      }
    }
    const cam = this.motion(v, t);
    this.frames.push({
      ...(cam ? { cam } : {}),
      t: Math.round(t * 1000) / 1000,
      y: meanY,
      ySd: Math.sqrt(Math.max(0, sy2 / n - meanY * meanY)),
      r: sr / n,
      g: sg / n,
      b: sb / n,
      sat: ss / n,
      diff,
      peak,
      edge,
      low,
      grid,
      bars: top < 0.05 && bottom < 0.05 && middle > 0.12 ? 1 : 0,
      hist: hist.map((c) => c / n),
    });
  }
}
