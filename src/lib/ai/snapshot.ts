/**
 * Pictures for the AI editor: the edited reel at a moment (taken from the preview, exactly as it
 * draws it: filters, effects and text included), and frames of a source video. Both come back as
 * small JPEGs (base64, no data: prefix) so they cost few tokens.
 */
import type { Asset } from "@/lib/engine/types";
import { closeVideo, openVideo, seekVideo } from "@/lib/local/media";
import { LOCAL_MODE } from "@/lib/local/mode";
import { prepareUrls } from "@/lib/local/opfs";
import { fileUrl } from "@/lib/client/api";

type Snapper = (t: number) => Promise<string | null>;
let snapper: Snapper | null = null;

/** The preview registers how to take a picture of the reel (null when it goes away). */
export function setReelSnapper(fn: Snapper | null) {
  snapper = fn;
}

/** The reel at `t` seconds, or null when no preview is on screen. */
export function snapshotReel(t: number): Promise<string | null> {
  return snapper ? snapper(t) : Promise.resolve(null);
}

/** A canvas (or video frame) as a small JPEG, `height` pixels tall. */
export function toJpeg(src: CanvasImageSource, w: number, h: number, height = 360): string {
  const k = Math.min(1, height / Math.max(1, h));
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w * k));
  c.height = Math.max(2, Math.round(h * k));
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.72).split(",")[1] ?? "";
}

/** Frames of a video at these times (seconds into the video). */
export async function sourceFrames(asset: Asset, times: number[]): Promise<{ t: number; jpeg: string }[]> {
  if (asset.kind !== "video") {
    const key = asset.files.preview ?? asset.files.thumb ?? asset.files.original;
    if (LOCAL_MODE) await prepareUrls([key]);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = fileUrl(key);
    await img.decode();
    return [{ t: 0, jpeg: toJpeg(img, img.naturalWidth, img.naturalHeight) }];
  }
  const key = asset.files.preview ?? asset.files.original;
  if (LOCAL_MODE) await prepareUrls([key]);
  const v = await openVideo(fileUrl(key));
  try {
    const out: { t: number; jpeg: string }[] = [];
    for (const t of times) {
      await seekVideo(v, t);
      out.push({ t, jpeg: toJpeg(v, v.videoWidth, v.videoHeight) });
    }
    return out;
  } finally {
    closeVideo(v);
  }
}
