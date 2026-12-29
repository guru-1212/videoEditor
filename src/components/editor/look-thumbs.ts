"use client";
/** Every filter drawn on the user's own photo or video frame, by the same code as the export. */
import { useEffect, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { browserFactory } from "@/lib/client/preview";
import { makeNoiseTile, SurfacePool, type Surface } from "@/lib/engine/canvas";
import { applyFx, type RenderEnv } from "@/lib/engine/compositor";
import { LOOK_IDS } from "@/lib/engine/looks";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, LookId } from "@/lib/engine/types";

const W = 132;
const H = 92;
type Thumbs = Partial<Record<LookId, string>>;
const cache = new Map<string, Promise<Thumbs>>();

async function draw(src: string): Promise<Thumbs> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const el = document.createElement("canvas");
  el.width = W;
  el.height = H;
  const ctx = el.getContext("2d");
  if (!ctx) return {};
  const target = { canvas: el, ctx, width: W, height: H } as unknown as Surface;
  const env: RenderEnv = { pool: new SurfacePool(browserFactory, W, H), factory: browserFactory, assets: {}, quality: "preview", getFrame: () => null, noise: makeNoiseTile(browserFactory, 128, 7) };
  const layer = makeClip({ trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 1, fx: { kind: "adjust", intensity: 1, look: "none" } });
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const out: Thumbs = {};
  for (const look of LOOK_IDS) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = "none";
    ctx.globalCompositeOperation = "source-over";
    // A tall picture shows its upper middle, where faces are.
    ctx.drawImage(img, (W - img.naturalWidth * k) / 2, (H - img.naturalHeight * k) * 0.35, img.naturalWidth * k, img.naturalHeight * k);
    if (look !== "none") applyFx(target, { ...layer, fx: { ...layer.fx!, look } }, 0, env, 0);
    env.pool.releaseAll();
    out[look] = el.toDataURL("image/jpeg", 0.75);
    // One at a time between frames, so a tap is never kept waiting.
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

/** The filters on this photo or video; empty until they are drawn (or when there is no picture). */
export function useLookThumbs(asset: Asset | undefined): Thumbs {
  const key = asset?.files.thumb;
  const [done, setDone] = useState<{ key: string; thumbs: Thumbs } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    let job = cache.get(key);
    if (!job) cache.set(key, (job = draw(fileUrl(key)).catch(() => ({}))));
    void job.then((thumbs) => alive && setDone({ key, thumbs }));
    return () => {
      alive = false;
    };
  }, [key]);
  return done && done.key === key ? done.thumbs : {};
}
