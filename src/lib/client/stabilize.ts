"use client";
/**
 * Measure how the camera moved in a video, on the phone: play it (muted) and compare each frame
 * with the one before (the same measuring used to copy a reel's camera moves). engine/stabilize.ts
 * turns the path into the correction.
 */
import { estimateStep, lumaOf, motionSize, NO_STEP, type CamStep } from "@/lib/engine/camera-motion";
import { buildStab, type StabData } from "@/lib/engine/stabilize";
import type { Asset } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { prepareUrls } from "@/lib/local/opfs";
import { closeVideo, openVideo, seekVideo } from "@/lib/local/media";
import { fileUrl } from "./api";

/** Longest part of a video that is measured (the rest is left as it is). */
export const MAX_STEADY_S = 60;
/** Frames closer than this are skipped (the measure is made about 30 times a second). */
const GAP = 0.03;

type Sample = { t: number; step: CamStep };

export async function measureShake(asset: Asset, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<StabData> {
  const key = asset.files.preview || asset.files.original;
  if (LOCAL_MODE) await prepareUrls([key]);
  const v = await openVideo(fileUrl(key));
  try {
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : asset.duration ?? 0;
    if (!(duration > 0.5)) return buildStab([], 0);
    const end = Math.min(duration, MAX_STEADY_S);
    const ar = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 9 / 16;
    const { w, h } = motionSize(ar);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    let prev: { t: number; lum: Float32Array } | null = null;
    const samples: Sample[] = [];
    const add = (t: number) => {
      if (prev && t - prev.t < GAP) return;
      ctx.drawImage(v, 0, 0, w, h);
      const lum = lumaOf(ctx.getImageData(0, 0, w, h).data, w * h);
      if (prev) {
        // A long gap (the phone skipped frames) is left unmeasured rather than guessed.
        const step = t - prev.t <= 0.25 ? estimateStep(prev.lum, lum, w, h) ?? NO_STEP : NO_STEP;
        samples.push({ t, step });
      } else samples.push({ t, step: NO_STEP });
      prev = { t, lum };
    };

    // Played muted next to the page, so the browser really draws its frames.
    Object.assign(v.style, { position: "fixed", left: "0", bottom: "0", width: "2px", height: "2px", opacity: "0.01", pointerEvents: "none" });
    document.body.appendChild(v);
    const played = "requestVideoFrameCallback" in v ? await byPlaying(v, add, end, signal, onProgress) : false;
    if (!played) {
      // No frame callbacks (or it wouldn't play): step through it, 20 frames a second.
      samples.length = 0;
      prev = null;
      for (let t = 0; t < end; t += 0.05) {
        if (signal.aborted) throw new Error("Cancelled");
        await seekVideo(v, t);
        add(t);
        onProgress(t / end);
      }
    }
    onProgress(1);
    return buildStab(samples, end);
  } finally {
    closeVideo(v);
    v.remove();
  }
}

/** Play from the start and measure every frame shown. False when it never played. */
function byPlaying(v: HTMLVideoElement, add: (t: number) => void, end: number, signal: AbortSignal, onProgress: (f: number) => void): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    let handle = 0;
    let settled = false;
    let last = -1;
    let count = 0;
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
        add(t);
        count++;
        last = t;
        onProgress(Math.min(1, t / end));
      }
      if (t >= end - 0.02) return finish(true);
      handle = v.requestVideoFrameCallback(onFrame);
    };
    const onEnded = () => finish(count >= 10);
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
      } else if (Date.now() - lastSeen > 4000) finish(count >= 10 && last >= end * 0.9);
    }, 500);
    handle = v.requestVideoFrameCallback(onFrame);
    v.muted = true;
    v.currentTime = 0;
    v.playbackRate = 1;
    v.play().catch(() => finish(false));
  });
}
