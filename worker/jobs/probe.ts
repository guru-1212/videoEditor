/**
 * Probe job: metadata, thumbnails, filmstrips, preview proxies and AI scoring for an upload.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { FFMPEG, probe, rawRgb, run } from "../../src/lib/server/ffmpeg";
import { scoreRgb } from "../../src/lib/server/scoring";
import { assetDir, getAsset, keyOf, resolveKey, saveAsset } from "../../src/lib/server/store";
import type { Asset } from "../../src/lib/engine/types";
import type { JobContext } from "../context";

/** Codecs every modern browser can play inside MP4/WebM. */
const BROWSER_SAFE = new Set(["h264", "vp8", "vp9", "av1"]);

export async function runProbe(ctx: JobContext) {
  const assetId = String(ctx.job.payload.assetId ?? ctx.job.assetId);
  const asset = await getAsset(assetId);
  if (!asset) throw new Error("Asset not found");
  const dir = assetDir(asset.id);
  const original = resolveKey(asset.files.original);
  try {
    await ctx.update(0.05, "Reading file");
    const info = await probe(original);
    const next: Asset = { ...asset, files: { ...asset.files } };

    if (asset.kind === "audio") {
      if (!info.hasAudio || info.duration <= 0) throw new Error("This file has no readable audio.");
      next.duration = round(info.duration);
      next.codec = info.audioCodec;
    } else if (asset.kind === "image") {
      if (!info.hasVideo) throw new Error("Unsupported or corrupt image.");
      await ctx.update(0.3, "Creating previews");
      // FFmpeg applies EXIF orientation while decoding, so derived files are upright.
      const alpha = /\.png$|\.webp$/i.test(original);
      const previewName = alpha ? "preview.png" : "preview.jpg";
      const masterName = alpha ? "master.png" : "master.jpg";
      const fitFilter = (max: number) => `scale='if(gt(iw,ih),min(iw,${max}),-2)':'if(gt(iw,ih),-2,min(ih,${max}))'`;
      await run(FFMPEG, ["-v", "error", "-y", "-i", original, "-frames:v", "1", "-vf", fitFilter(2048), ...(alpha ? [] : ["-q:v", "3"]), path.join(dir, previewName)]);
      await run(FFMPEG, ["-v", "error", "-y", "-i", original, "-frames:v", "1", "-vf", fitFilter(4096), ...(alpha ? [] : ["-q:v", "2"]), path.join(dir, masterName)]);
      await run(FFMPEG, ["-v", "error", "-y", "-i", original, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", path.join(dir, "thumb.jpg")]);
      const upright = await probe(path.join(dir, masterName));
      let w = info.width ?? upright.width ?? 1;
      let h = info.height ?? upright.height ?? 1;
      const uprightLandscape = (upright.width ?? 1) >= (upright.height ?? 1);
      if (uprightLandscape !== w >= h) [w, h] = [h, w];
      next.width = w;
      next.height = h;
      next.files.preview = keyOf(path.join(dir, previewName));
      next.files.thumb = keyOf(path.join(dir, "thumb.jpg"));
      next.files.master = keyOf(path.join(dir, masterName));
      await ctx.update(0.7, "Scoring image");
      next.score = await score(path.join(dir, "thumb.jpg"), w, h);
    } else {
      if (!info.hasVideo) throw new Error("This file has no video stream.");
      let w = info.width ?? 1;
      let h = info.height ?? 1;
      if (info.rotation === 90 || info.rotation === 270) [w, h] = [h, w];
      next.width = w;
      next.height = h;
      next.duration = round(info.duration);
      next.fps = info.fps ? round(info.fps) : undefined;
      next.hasAudio = info.hasAudio;
      next.codec = info.videoCodec;
      next.rotation = 0; // decoders apply rotation; stored dims are display dims
      const thumbAt = Math.min(Math.max(0, info.duration * 0.1), Math.max(0, info.duration - 0.1));
      await ctx.update(0.15, "Creating thumbnail");
      await run(FFMPEG, ["-v", "error", "-y", "-ss", thumbAt.toFixed(2), "-i", original, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", path.join(dir, "thumb.jpg")]);
      next.files.thumb = keyOf(path.join(dir, "thumb.jpg"));
      await ctx.update(0.3, "Creating filmstrip");
      const frames = 10;
      const fps = Math.max(0.01, frames / Math.max(0.5, info.duration));
      await run(FFMPEG, ["-v", "error", "-y", "-i", original, "-vf", `fps=${fps.toFixed(4)},scale=-2:96,tile=${frames}x1`, "-frames:v", "1", "-q:v", "5", path.join(dir, "filmstrip.jpg")]).catch(() => null);
      if (await exists(path.join(dir, "filmstrip.jpg"))) {
        next.files.filmstrip = keyOf(path.join(dir, "filmstrip.jpg"));
        next.filmstripFrames = frames;
      }
      const ext = asset.ext.toLowerCase();
      const needsProxy = !BROWSER_SAFE.has(info.videoCodec ?? "") || ext === "mkv" || (h > 1440 && w > 1440);
      if (needsProxy) {
        await ctx.update(0.4, "Creating preview proxy");
        const proxy = path.join(dir, "proxy.mp4");
        await run(
          FFMPEG,
          ["-v", "error", "-y", "-i", original, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", proxy],
          { onTime: (t) => void ctx.update(0.4 + 0.5 * Math.min(1, t / Math.max(0.1, info.duration)), "Creating preview proxy") },
        );
        next.files.preview = keyOf(proxy);
      }
      await ctx.update(0.95, "Scoring video");
      next.score = await score(path.join(dir, "thumb.jpg"), w, h);
    }
    next.status = "ready";
    next.error = undefined;
    await saveAsset(next);
    ctx.result({ assetId: next.id });
  } catch (e) {
    await saveAsset({ ...asset, status: "error", error: (e as Error).message.slice(0, 400) });
    throw e;
  }
}

async function score(thumb: string, w: number, h: number) {
  const sw = 96;
  const sh = Math.max(2, Math.round((sw * h) / Math.max(1, w) / 2) * 2);
  const rgb = await rawRgb(thumb, sw, sh);
  return scoreRgb(rgb, sw, sh);
}

const round = (n: number) => Math.round(n * 1000) / 1000;
async function exists(p: string) {
  return fs
    .stat(p)
    .then(() => true)
    .catch(() => false);
}
