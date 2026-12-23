"use client";
/**
 * Finds the person in a photo or video frame, on the phone, with Google's free MediaPipe
 * "selfie segmenter" (Apache-2.0). The phone app carries the program (~10 MB) and the model
 * (~250 KB), so it works offline (elsewhere they are downloaded once, see mediapipe.ts). No
 * account, key or upload: the pictures never leave the phone.
 */
import type { Surface } from "@/lib/engine/canvas";
import { confidenceToRgba } from "@/lib/engine/cutout";
import { MP_FILES, mpBlob, mpOnPhone, mpVision } from "./mediapipe";

export type SegmenterStatus = "idle" | "loading" | "ready" | "error";
export interface SegmenterState {
  status: SegmenterStatus;
  /** 0..1 while downloading. */
  progress: number;
  error?: string;
  /** All files already on the phone (no download needed). */
  cached?: boolean;
}

interface MaskResult {
  confidenceMasks?: { width: number; height: number; getAsFloat32Array(): Float32Array }[];
}
interface Segmenter {
  segmentForVideo(image: CanvasImageSource, timestamp: number, callback: (r: MaskResult) => void): void;
  close(): void;
}

let state: SegmenterState = { status: "idle", progress: 0 };
const listeners = new Set<() => void>();
let seg: Segmenter | null = null;
let loading: Promise<boolean> | null = null;
let clock = 0;

function set(next: Partial<SegmenterState>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export const segmenterState = () => state;
export function subscribeSegmenter(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Are all the files already on the phone (carried by the app, or downloaded before)? */
export const segmenterCached = () => mpOnPhone(["bundle", "loader", "wasm", "selfie"]);

/**
 * Start (or join) loading the person finder. Resolves true when ready. Safe to call often.
 */
export function loadSegmenter(): Promise<boolean> {
  if (seg) return Promise.resolve(true);
  if (loading !== null) return loading;
  loading = (async () => {
    set({ status: "loading", progress: 0, error: undefined });
    try {
      const sizes = (["bundle", "loader", "wasm", "selfie"] as const).map((n) => MP_FILES[n].size);
      const total = sizes.reduce((a, b) => a + b, 0);
      let got = 0;
      const tick = (n: number) => {
        got += n;
        set({ progress: Math.min(0.99, got / total) });
      };
      const [model, { module, fileset }] = await Promise.all([mpBlob("selfie", tick), mpVision(tick)]);
      const modelBytes = new Uint8Array(await model.arrayBuffer());
      seg = (await module.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: modelBytes, delegate: "CPU" },
        runningMode: "VIDEO",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      })) as Segmenter;
      set({ status: "ready", progress: 1, cached: true });
      return true;
    } catch (e) {
      loading = null;
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  })();
  return loading;
}

/** Ready to find people now (without waiting)? */
export const segmenterReady = () => !!seg;

type Factory = (w: number, h: number) => Surface;

/**
 * The person in an image as a mask surface (white, alpha = person), or null when the finder
 * isn't loaded or fails on this image. Synchronous: fine to call while drawing a frame.
 */
export function findPerson(image: CanvasImageSource, factory: Factory): Surface | null {
  if (!seg) return null;
  let out: Surface | null = null;
  try {
    // VIDEO mode needs increasing timestamps; one clock for photos and frames alike.
    clock = Math.max(clock + 1, Math.floor(performance.now()));
    seg.segmentForVideo(image, clock, (r) => {
      const masks = r.confidenceMasks ?? [];
      if (!masks.length) return;
      // One mask = the person; several (multi-class models) = the first is the background.
      const m = masks[0];
      const conf = m.getAsFloat32Array();
      const data = new Uint8ClampedArray(m.width * m.height * 4);
      confidenceToRgba(masks.length === 1 ? conf : conf.map((v) => 1 - v), data);
      const s = factory(m.width, m.height);
      s.ctx.putImageData(new ImageData(data, m.width, m.height), 0, 0);
      out = s;
    });
  } catch {
    return null;
  }
  return out;
}

/**
 * Remembers masks: one per photo, and the last few frames of each video (scrubbing back and
 * forth, or the preview redrawing a paused frame, doesn't run the model again).
 */
export class MaskCache {
  private photos = new Map<string, Surface | null>();
  private frames = new Map<string, Surface | null>();
  constructor(private factory: Factory, private maxFrames = 12) {}

  photo(key: string, image: CanvasImageSource): Surface | null {
    if (this.photos.has(key)) return this.photos.get(key)!;
    if (!seg) return null;
    const m = findPerson(image, this.factory);
    this.photos.set(key, m);
    return m;
  }

  frame(key: string, image: CanvasImageSource): Surface | null {
    const hit = this.frames.get(key);
    if (hit !== undefined) return hit;
    if (!seg) return null;
    const m = findPerson(image, this.factory);
    this.frames.set(key, m);
    if (this.frames.size > this.maxFrames) this.frames.delete(this.frames.keys().next().value!);
    return m;
  }

  clear() {
    this.photos.clear();
    this.frames.clear();
  }
}
