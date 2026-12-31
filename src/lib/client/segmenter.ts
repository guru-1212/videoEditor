"use client";
/**
 * Finds the person in a photo or video frame, on the phone, with Google's free MediaPipe
 * "selfie segmenter" (Apache-2.0). The phone app carries the program (~10 MB) and the model
 * (~250 KB), so it works offline (elsewhere they are downloaded once, see mediapipe.ts). No
 * account, key or upload: the pictures never leave the phone.
 */
import type { Surface } from "@/lib/engine/canvas";
import { confidenceToRgba, joinBodies, lumaOf, refineMask } from "@/lib/engine/cutout";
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

/* The whole body ----------------------------------------------------- */

interface BodyFinder {
  detectForVideo(image: CanvasImageSource, timestamp: number, callback: (r: { segmentationMasks?: { width: number; height: number; getAsFloat32Array(): Float32Array }[] }) => void): void;
}
let body: BodyFinder | null = null;
let bodyLoading: Promise<boolean> | null = null;

/**
 * Load the second finder for a light behind the person: the pose model, which follows raised arms and
 * feet the first one loses. Resolves false when it can't run (the first one alone is used then).
 */
export function loadWholeFinder(): Promise<boolean> {
  bodyLoading ??= (async () => {
    if (!(await loadSegmenter())) {
      bodyLoading = null;
      return false;
    }
    try {
      const [model, { module, fileset }] = await Promise.all([mpBlob("pose"), mpVision()]);
      body = (await module.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: new Uint8Array(await model.arrayBuffer()), delegate: "CPU" },
        runningMode: "VIDEO",
        numPoses: 1,
        outputSegmentationMasks: true,
      })) as unknown as BodyFinder;
      return true;
    } catch (e) {
      console.warn("[body] not available", e);
      bodyLoading = null;
      return false;
    }
  })();
  return bodyLoading;
}
export const wholeFinderReady = () => !!body;

/** Both finders look at a small picture (they work at 256 px anyway): much quicker to hand over. */
const LOOK_SIDE = 448;
let look: HTMLCanvasElement | null = null;
let fine: HTMLCanvasElement | null = null;

/** The picture drawn no longer than `side`, and its pixels. */
function smallPicture(on: HTMLCanvasElement | null, image: CanvasImageSource, width: number, height: number, side: number) {
  const k = Math.min(1, side / Math.max(width, height));
  const canvas = on ?? document.createElement("canvas");
  const [w, h] = [Math.max(16, Math.round(width * k)), Math.max(16, Math.round(height * k))];
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  return { canvas, w, h, luma: () => lumaOf(ctx.getImageData(0, 0, w, h).data) };
}

/** The picture a whole person is looked for in: its size, how fine the outline has to be, and `quick` while it plays. */
export interface WholeLook {
  width: number;
  height: number;
  /** Longest side of the mask. */
  side: number;
  /** Only the first finder (raised arms may be lost). */
  quick?: boolean;
}

/** The person with arms and feet, with a fine outline: both finders together. Slower than findPerson. */
export function findWhole(image: CanvasImageSource, whole: WholeLook, factory: Factory): Surface | null {
  const { width, height } = whole;
  if (!seg || !(width > 0) || !(height > 0)) return findPerson(image, factory);
  try {
    // The frame is fetched once (from the graphics chip: slow), the smaller picture comes from that one.
    const big = smallPicture(fine, image, width, height, whole.side);
    fine = big.canvas;
    const edges = big.luma();
    const small = smallPicture(look, fine, big.w, big.h, LOOK_SIDE);
    look = small.canvas;
    const { w, h } = small;
    clock = Math.max(clock + 1, Math.floor(performance.now()));
    let one: Float32Array | null = null;
    let two: Float32Array | null = null;
    seg.segmentForVideo(look, clock, (r) => {
      const m = r.confidenceMasks?.length === 1 ? r.confidenceMasks[0] : null;
      if (m && m.width === w && m.height === h) one = m.getAsFloat32Array().slice();
    });
    if (body && !whole.quick)
      body.detectForVideo(look, clock, (r) => {
        const m = r.segmentationMasks?.[0];
        if (m && m.width === w && m.height === h) two = m.getAsFloat32Array().slice();
      });
    if (!one) return findPerson(image, factory);
    const data = refineMask(two ? joinBodies(one, two, w, h) : one, small.luma(), w, h, edges, big.w, big.h);
    const s = factory(big.w, big.h);
    s.ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, big.w, big.h), 0, 0);
    return s;
  } catch {
    return findPerson(image, factory);
  }
}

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

  /** `whole`: when arms, feet and a fine outline matter (see findWhole). */
  photo(key: string, image: CanvasImageSource, whole?: WholeLook): Surface | null {
    const k = whole ? `${key}|${whole.quick ? "quick" : body ? "whole" : "one"}` : key;
    if (this.photos.has(k)) return this.photos.get(k)!;
    if (!seg) return null;
    const m = whole ? findWhole(image, whole, this.factory) : findPerson(image, this.factory);
    this.photos.set(k, m);
    return m;
  }

  frame(key: string, image: CanvasImageSource, whole?: WholeLook): Surface | null {
    const k = whole ? `${key}|${whole.quick ? "quick" : body ? "whole" : "one"}` : key;
    const hit = this.frames.get(k);
    if (hit !== undefined) return hit;
    if (!seg) return null;
    const m = whole ? findWhole(image, whole, this.factory) : findPerson(image, this.factory);
    this.frames.set(k, m);
    if (this.frames.size > this.maxFrames) this.frames.delete(this.frames.keys().next().value!);
    return m;
  }

  clear() {
    this.photos.clear();
    this.frames.clear();
  }
}
