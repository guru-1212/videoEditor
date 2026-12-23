"use client";
/**
 * Google's MediaPipe vision program (Apache-2.0), shared by the person cut-out (segmenter.ts) and
 * the pose finder (pose.ts). The phone app carries the files (public/models/mediapipe/, put there
 * by scripts/fetch-models.mjs), so they work offline. Where they aren't there (the PC version
 * before a build), they are downloaded once from public CDNs and kept in cache storage.
 */

const VERSION = "0.10.14";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const LOCAL = "/models/mediapipe/";
const CACHE = "reel-studio-models-v1";

export const MP_FILES = {
  bundle: { local: "vision_bundle.mjs", cdn: `${CDN}/vision_bundle.mjs`, type: "text/javascript", size: 140_000 },
  loader: { local: "vision_wasm_internal.js", cdn: `${CDN}/wasm/vision_wasm_internal.js`, type: "text/javascript", size: 210_000 },
  wasm: { local: "vision_wasm_internal.wasm", cdn: `${CDN}/wasm/vision_wasm_internal.wasm`, type: "application/wasm", size: 9_420_000 },
  selfie: { local: "selfie_segmenter.tflite", cdn: `${MODELS}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`, type: "application/octet-stream", size: 250_000 },
  pose: { local: "pose_landmarker_lite.task", cdn: `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`, type: "application/octet-stream", size: 5_780_000 },
} as const;
export type MpFile = keyof typeof MP_FILES;

async function cacheOpen(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE);
  } catch {
    return null;
  }
}

/** The copy carried by the app, or null (not there: a dev server answers a missing file with a page). */
async function localBlob(f: (typeof MP_FILES)[MpFile]): Promise<Blob | null> {
  try {
    const res = await fetch(LOCAL + f.local);
    if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) return null;
    const b = await res.blob();
    return b.size > 1000 ? new Blob([b], { type: f.type }) : null;
  } catch {
    return null;
  }
}

/** Download once (with progress), then serve from cache storage. */
async function cdnBlob(f: (typeof MP_FILES)[MpFile], onBytes: (n: number) => void): Promise<Blob> {
  const c = await cacheOpen();
  const hit = await c?.match(f.cdn);
  if (hit) {
    const b = await hit.blob();
    onBytes(b.size);
    return new Blob([b], { type: f.type });
  }
  const res = await fetch(f.cdn, { mode: "cors" });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const reader = res.body.getReader();
  const parts: BlobPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    onBytes(value.byteLength);
  }
  const blob = new Blob(parts, { type: f.type });
  await c?.put(f.cdn, new Response(blob, { headers: { "Content-Type": f.type } })).catch(() => undefined);
  return blob;
}

const blobs = new Map<MpFile, Promise<Blob>>();

/** One of the files, from the app itself or the CDN; asked for twice, it is read once. */
export function mpBlob(name: MpFile, onBytes: (n: number) => void = () => {}): Promise<Blob> {
  let p = blobs.get(name);
  if (!p) {
    const f = MP_FILES[name];
    p = (async () => {
      const own = await localBlob(f);
      if (own) onBytes(own.size);
      return own ?? cdnBlob(f, onBytes);
    })();
    p.catch(() => blobs.delete(name));
    blobs.set(name, p);
    return p;
  }
  return p.then((b) => {
    onBytes(b.size);
    return b;
  });
}

/** Are these files on the phone already (carried by the app, or downloaded before)? */
export async function mpOnPhone(names: MpFile[]): Promise<boolean> {
  const c = await cacheOpen();
  for (const n of names) {
    const f = MP_FILES[n];
    if (await c?.match(f.cdn)) continue;
    const res = await fetch(LOCAL + f.local, { method: "HEAD" }).catch(() => null);
    if (!res?.ok || (res.headers.get("content-type") ?? "").includes("text/html")) return false;
  }
  return true;
}

export interface VisionModule {
  ImageSegmenter: { createFromOptions(f: unknown, o: unknown): Promise<unknown> };
  PoseLandmarker: { createFromOptions(f: unknown, o: unknown): Promise<unknown> };
}
let vision: Promise<{ module: VisionModule; fileset: { wasmLoaderPath: string; wasmBinaryPath: string } }> | null = null;

/** The vision program, loaded once (its files must have been read with mpBlob first, or are read here). */
export function mpVision(onBytes: (n: number) => void = () => {}) {
  if (!vision) {
    vision = (async () => {
      const [bundle, loader, wasm] = await Promise.all([mpBlob("bundle", onBytes), mpBlob("loader", onBytes), mpBlob("wasm", onBytes)]);
      // A runtime import the bundler must not touch (the module comes from a file, not the app's code).
      const load = new Function("u", "return import(u)") as (u: string) => Promise<VisionModule>;
      const tasks = await load(URL.createObjectURL(bundle));
      return { module: tasks, fileset: { wasmLoaderPath: URL.createObjectURL(loader), wasmBinaryPath: URL.createObjectURL(wasm) } };
    })();
    vision.catch(() => (vision = null));
  }
  return vision;
}
