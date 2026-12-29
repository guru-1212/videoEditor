/**
 * Phone version of the probe job (worker/jobs/probe.ts): reads an upload with the browser's own
 * decoders and creates the thumbnail, filmstrip, best moments and score the editor expects.
 */
import { analyzeFrames } from "@/lib/engine/highlights";
import type { Asset, AssetScore, VideoHighlights } from "@/lib/engine/types";
import { scoreRgb } from "@/lib/server/scoring";
import { canvas, closeVideo, openVideo, rgbOf, seekVideo, tick, toBlob, waitEvent } from "./media";
import { readMp4Info } from "./mp4";
import { readFile, urlFor, prepareUrls, writeFile } from "./opfs";

type Update = (progress: number, message: string) => void;
const round = (n: number) => Math.round(n * 1000) / 1000;
const dirOf = (a: Asset) => `assets/${a.id}`;

export async function probeAsset(asset: Asset, update: Update, signal: AbortSignal): Promise<Asset> {
  const file = await readFile(asset.files.original);
  if (!file) throw new Error("The uploaded file is missing");
  await prepareUrls([asset.files.original]);
  const url = urlFor(asset.files.original);
  const next: Asset = { ...asset, files: { ...asset.files } };
  if (asset.kind === "audio") {
    update(0.2, "Reading audio");
    const el = new Audio();
    el.preload = "metadata";
    const ready = waitEvent(el, "loadedmetadata", 60_000, "Reading the audio");
    el.src = url;
    await ready.catch(() => {
      throw new Error("This file has no readable audio.");
    });
    if (!(el.duration > 0) || !Number.isFinite(el.duration)) throw new Error("This file has no readable audio.");
    next.duration = round(el.duration);
    el.removeAttribute("src");
  } else if (asset.kind === "image") {
    update(0.3, "Creating previews");
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
      throw new Error("Unsupported or corrupt image.");
    });
    const w = bmp.width;
    const h = bmp.height;
    next.width = w;
    next.height = h;
    const png = /png|webp/i.test(asset.ext);
    // Big photos get a smaller copy for the live preview; the export uses the original.
    if (Math.max(w, h) > 2048) {
      const s = 2048 / Math.max(w, h);
      const { c, ctx } = canvas(w * s, h * s);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      const key = `${dirOf(asset)}/preview.${png ? "png" : "jpg"}`;
      await writeFile(key, await toBlob(c, png ? "image/png" : "image/jpeg", 0.88));
      next.files.preview = key;
    } else next.files.preview = asset.files.original;
    next.files.master = asset.files.original;
    const tw = 480;
    const th = Math.max(2, Math.round((tw * h) / Math.max(1, w)));
    const { c, ctx } = canvas(tw, th);
    ctx.drawImage(bmp, 0, 0, tw, th);
    next.files.thumb = `${dirOf(asset)}/thumb.jpg`;
    await writeFile(next.files.thumb, await toBlob(c));
    update(0.7, "Scoring image");
    next.score = scoreCanvas(c, w, h);
    bmp.close();
  } else {
    update(0.05, "Reading video");
    const info = await readMp4Info(file).catch(() => null);
    const v = await openVideo(url).catch(() => {
      throw new Error("This phone can't play this video format. Try an MP4 (H.264) file.");
    });
    try {
      const w = v.videoWidth || 1;
      const h = v.videoHeight || 1;
      const duration = Number.isFinite(v.duration) ? v.duration : 0;
      if (!(duration > 0)) throw new Error("This file has no video stream.");
      next.width = w;
      next.height = h;
      next.duration = round(duration);
      next.fps = info?.fps ? round(info.fps) : undefined;
      next.hasAudio = info ? info.hasAudio : true;
      next.rotation = 0;
      next.files.preview = asset.files.original;

      update(0.1, "Creating thumbnail");
      await seekVideo(v, Math.min(Math.max(0, duration * 0.1), Math.max(0, duration - 0.1)));
      const tw = 480;
      const th = Math.max(2, Math.round((tw * h) / w));
      const thumb = canvas(tw, th);
      thumb.ctx.drawImage(v, 0, 0, tw, th);
      next.files.thumb = `${dirOf(asset)}/thumb.jpg`;
      await writeFile(next.files.thumb, await toBlob(thumb.c));

      update(0.2, "Creating filmstrip");
      // One picture a second (10–24), so the timeline shows where a trimmed clip really starts.
      const frames = Math.min(24, Math.max(10, Math.ceil(duration)));
      const fh = 96;
      const fw = Math.max(2, Math.round((fh * w) / h / 2) * 2);
      const strip = canvas(fw * frames, fh);
      const step = duration / frames;
      for (let i = 0; i < frames; i++) {
        if (signal.aborted) throw new Error("Cancelled");
        await seekVideo(v, i * step);
        strip.ctx.drawImage(v, i * fw, 0, fw, fh);
      }
      next.files.filmstrip = `${dirOf(asset)}/filmstrip.jpg`;
      next.filmstripFrames = frames;
      await writeFile(next.files.filmstrip, await toBlob(strip.c, "image/jpeg", 0.7));

      update(0.3, "Finding the best moments");
      next.highlights = await highlightsOf(v, w, h, duration, signal, (f) => update(0.3 + 0.65 * f, "Finding the best moments"));
      update(0.97, "Scoring video");
      next.score = blendScore(scoreCanvas(thumb.c, w, h), next.highlights);
    } finally {
      closeVideo(v);
    }
  }
  next.status = "ready";
  next.error = undefined;
  return next;
}

/** Best moments for a video stored before (used by the "highlights only" backfill). */
export async function probeHighlights(asset: Asset, signal: AbortSignal): Promise<Asset> {
  await prepareUrls([asset.files.original]);
  const v = await openVideo(urlFor(asset.files.original));
  try {
    const highlights = await highlightsOf(v, v.videoWidth || 16, v.videoHeight || 9, v.duration || 0, signal, () => undefined);
    return { ...asset, highlights, score: blendScore(asset.score, highlights) };
  } finally {
    closeVideo(v);
  }
}

function scoreCanvas(src: HTMLCanvasElement, w: number, h: number): AssetScore {
  const sw = 96;
  const sh = Math.max(2, Math.round((sw * h) / Math.max(1, w) / 2) * 2);
  const { ctx } = canvas(sw, sh);
  ctx.drawImage(src, 0, 0, sw, sh);
  return scoreRgb(rgbOf(ctx, sw, sh), sw, sh);
}

/**
 * Small frames through the whole video (up to 4 per second, at most ~120: each one is a seek,
 * which is slow on phones), scored with the same code as the server.
 */
async function highlightsOf(v: HTMLVideoElement, w: number, h: number, duration: number, signal: AbortSignal, progress: (f: number) => void): Promise<VideoHighlights> {
  const empty: VideoHighlights = { hop: 0, score: [], motion: [], luma: [], scenes: [] };
  if (!(duration > 0.5)) return empty;
  const fps = Math.min(4, Math.max(0.5, 120 / duration));
  const count = Math.max(2, Math.floor(duration * fps));
  const sw = 64;
  const sh = Math.max(2, Math.round((sw * h) / Math.max(1, w) / 2) * 2);
  const { ctx } = canvas(sw, sh);
  const rgb = new Uint8Array(count * sw * sh * 3);
  try {
    for (let i = 0; i < count; i++) {
      if (signal.aborted) throw new Error("Cancelled");
      await seekVideo(v, i / fps);
      ctx.drawImage(v, 0, 0, sw, sh);
      rgb.set(rgbOf(ctx, sw, sh), i * sw * sh * 3);
      if (i % 8 === 7) {
        progress(i / count);
        await tick();
      }
    }
  } catch (e) {
    if (signal.aborted) throw e;
    return empty;
  }
  return analyzeFrames(rgb, sw, sh, count, 1 / fps);
}

function blendScore(s: Asset["score"], h: VideoHighlights): Asset["score"] {
  if (!s || h.score.length < 2) return s;
  const best = [...h.score].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(h.score.length / 4)));
  const top = best.reduce((x, y) => x + y, 0) / best.length;
  return { ...s, overall: round(0.5 * s.overall + 0.5 * top) };
}
