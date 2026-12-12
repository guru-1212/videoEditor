"use client";
/**
 * Motion tracking on the phone: makes a text/sticker follow the thing the user tapped in the
 * preview. Video frames are read small and grey (a separate <video>, never the preview's),
 * tracked with engine/tracking.ts, and turned into x/y keyframes. Photos need no tracking:
 * the point is carried along with the photo's own move.
 */
import { lumaOf } from "@/lib/engine/camera-motion";
import { visibleMediaAt } from "@/lib/engine/compositor";
import { sourceTimeAt, transformAt, valueAt } from "@/lib/engine/keyframes";
import { followKeys, frameToSource, sourceToFrame, trackPoint } from "@/lib/engine/tracking";
import { frameSize, type Asset, type Clip, type Keyframe, type Project } from "@/lib/engine/types";
import { fileUrl } from "./api";

const STEP = 1 / 15; // seconds between tracked frames
const GRID = 176; // long side of the tracked frames, px

export interface FollowResult {
  x: Keyframe[];
  y: Keyframe[];
  /** Seconds (relative to the text) the path covers. */
  until: number;
  /** 0..1 average match quality (1 for photos). */
  sure: number;
  kind: "photo" | "video";
}

function seek(el: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener("seeked", done);
      resolve();
    };
    const timer = setTimeout(() => {
      el.removeEventListener("seeked", done);
      reject(new Error("The video took too long to seek"));
    }, 8000);
    el.addEventListener("seeked", done);
    el.currentTime = t;
  });
}

async function openVideo(url: string): Promise<HTMLVideoElement> {
  const el = document.createElement("video");
  el.preload = "auto";
  el.muted = true;
  el.playsInline = true;
  el.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    el.addEventListener("loadeddata", () => resolve(), { once: true });
    el.addEventListener("error", () => reject(new Error("Couldn't open the video")), { once: true });
    el.src = url;
  });
  return el;
}

/**
 * Follow the frame point (fx, fy: 0..1 of the frame) seen at time `at`, for the text clip.
 * Throws a user-readable Error when it can't.
 */
export async function followPoint(project: Project, assets: Record<string, Asset>, text: Clip, at: number, fx: number, fy: number, onProgress: (f: number) => void): Promise<FollowResult> {
  const under = visibleMediaAt(project, at)
    .filter(({ clip }) => clip.type === "media" && clip.assetId && assets[clip.assetId] && at >= clip.start && at < clip.start + clip.duration)
    .pop();
  if (!under) throw new Error("There's no photo or video under that spot to follow.");
  const media = under.clip;
  const asset = assets[media.assetId!];
  const { width: W, height: H } = frameSize(project.settings.aspectRatio, 1080);
  const sw = asset.width || 1920;
  const sh = asset.height || 1080;
  const src0 = frameToSource(media.fit, transformAt(media, at - media.start), W, H, sw, sh, fx, fy);
  if (!src0 || src0.u < 0 || src0.u > 1 || src0.v < 0 || src0.v > 1) throw new Error("That spot isn't on the photo or video. Tap on the picture.");

  // Times to follow: from the text's start (or the clip's) to its end (or the clip's).
  const from = Math.max(text.start, media.start);
  const to = Math.min(text.start + text.duration, media.start + media.duration);
  const times: number[] = [];
  for (let t = from; t < to - 1e-3; t += STEP) times.push(t);
  times.push(Math.max(from, to - 1e-3));
  const k0 = times.reduce((best, t, i) => (Math.abs(t - at) < Math.abs(times[best] - at) ? i : best), 0);

  let uv: { u: number; v: number; c: number }[];
  if (asset.kind === "image") {
    uv = times.map(() => ({ ...src0, c: 1 }));
  } else {
    const el = await openVideo(fileUrl(asset.files.preview || asset.files.original));
    try {
      const vw = el.videoWidth || sw;
      const vh = el.videoHeight || sh;
      const s = GRID / Math.max(vw, vh);
      const w = Math.max(16, Math.round(vw * s));
      const h = Math.max(16, Math.round(vh * s));
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext("2d", { willReadFrequently: true })!;
      const frames: Float32Array[] = [];
      const dur = el.duration || asset.duration || 0;
      for (let i = 0; i < times.length; i++) {
        const srcT = Math.max(0, Math.min(sourceTimeAt(media, times[i] - media.start), Math.max(0, dur - 0.04)));
        await seek(el, srcT);
        ctx.drawImage(el, 0, 0, w, h);
        frames.push(lumaOf(ctx.getImageData(0, 0, w, h).data, w * h));
        onProgress(((i + 1) / times.length) * 0.9);
      }
      const start = { x: src0.u * w, y: src0.v * h };
      // Forward from the tapped frame, and backward to the start.
      const fwd = trackPoint(frames.slice(k0), w, h, start);
      const back = trackPoint(frames.slice(0, k0 + 1).reverse(), w, h, start).reverse();
      const pts = [...back.slice(0, -1), ...fwd];
      uv = pts.map((p) => ({ u: p.x / w, v: p.y / h, c: p.c }));
    } finally {
      el.removeAttribute("src");
      el.load();
    }
  }

  // Back onto the screen through the clip's own move at each time.
  const path = times.map((t, i) => {
    const p = sourceToFrame(media.fit, transformAt(media, t - media.start), W, H, sw, sh, uv[i].u, uv[i].v);
    return { t: t - text.start, x: p.x, y: p.y };
  });
  const lt0 = at - text.start;
  const offset = { x: valueAt(text, "x", lt0) - path[k0].x, y: valueAt(text, "y", lt0) - path[k0].y };
  const keys = followKeys(path, offset);
  onProgress(1);
  return { ...keys, until: path[path.length - 1].t, sure: uv.reduce((s, p) => s + p.c, 0) / uv.length, kind: asset.kind === "image" ? "photo" : "video" };
}
