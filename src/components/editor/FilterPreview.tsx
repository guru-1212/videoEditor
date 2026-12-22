"use client";
import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { browserFactory } from "@/lib/client/preview";
import { makeNoiseTile, SurfacePool, type Surface } from "@/lib/engine/canvas";
import { applyFx, type RenderEnv } from "@/lib/engine/compositor";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, LookId } from "@/lib/engine/types";

/**
 * The user's own video (or photo) playing with a filter on it. The filter is drawn by the same
 * code as the export (an adjustment layer over the picture), so what is seen is what is made.
 * Hold the picture to see it without the filter.
 */
export function FilterPreview({ asset, look, width, height }: { asset: Asset; look: LookId; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const lookNow = useRef(look);
  const without = useRef(false);
  const [holding, setHolding] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    lookNow.current = look;
  }, [look]);
  useEffect(() => {
    without.current = holding;
  }, [holding]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(width * dpr);
    const H = Math.round(height * dpr);
    el.width = W;
    el.height = H;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const target = { canvas: el, ctx, width: W, height: H } as unknown as Surface;
    const env: RenderEnv = { pool: new SurfacePool(browserFactory, W, H), factory: browserFactory, assets: {}, quality: "preview", getFrame: () => null, noise: makeNoiseTile(browserFactory, 128, 7) };
    const layer = makeClip({ trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 1e9, fx: { kind: "adjust", intensity: 1, look: "none" } });
    let raf = 0;
    let frame = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const v = video.current;
      const src = v && v.readyState >= 2 ? v : image.current?.complete ? image.current : null;
      const sw = src instanceof HTMLVideoElement ? src.videoWidth : (src?.naturalWidth ?? 0);
      const sh = src instanceof HTMLVideoElement ? src.videoHeight : (src?.naturalHeight ?? 0);
      if (!src || !sw || !sh) return;
      // Fill the frame (cropped like the reel's "Fill").
      const k = Math.max(W / sw, H / sh);
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.filter = "none";
      ctx.globalAlpha = 1;
      ctx.drawImage(src, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
      ctx.restore();
      const l = lookNow.current;
      if (l !== "none" && !without.current) applyFx(target, { ...layer, fx: { ...layer.fx!, look: l } }, 0, env, frame++);
      // Hand the scratch surfaces back each frame, as the export does (otherwise they pile up).
      env.pool.releaseAll();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [width, height, asset.id]);

  const url = fileUrl(asset.files.preview ?? asset.files.original);
  const play = () => {
    const v = video.current;
    if (!v) return;
    v.play().then(
      () => setPaused(false),
      () => setPaused(true),
    );
  };
  return (
    <div
      className="relative shrink-0 select-none overflow-hidden rounded-xl bg-black"
      style={{ width, height }}
      data-filter-preview
      onPointerDown={() => setHolding(true)}
      onPointerUp={() => setHolding(false)}
      onPointerLeave={() => setHolding(false)}
      onPointerCancel={() => setHolding(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {asset.kind === "video" ? (
        // Kept on the page (not display:none) so the browser keeps decoding its frames.
        <video ref={video} src={url} muted loop playsInline autoPlay onCanPlay={play} onPause={() => setPaused(true)} onPlay={() => setPaused(false)} className="pointer-events-none absolute h-px w-px opacity-0" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={image} src={url} alt="" className="pointer-events-none absolute h-px w-px opacity-0" />
      )}
      <canvas ref={canvas} style={{ width, height }} className="block" />
      {asset.kind === "video" && paused && (
        <button type="button" onClick={play} className="absolute inset-0 grid place-items-center bg-black/30 text-white" aria-label="Play the preview">
          <Play size={30} />
        </button>
      )}
      <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">
        {holding ? "Without the filter" : look === "none" ? "No filter" : "Hold to see without"}
      </span>
    </div>
  );
}
