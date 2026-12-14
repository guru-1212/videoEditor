"use client";
/**
 * Guided setup › Pick a style: the picked style played with the user's own photos/videos, cut on
 * their song's beats, with the song playing along. Falls back to the sample pictures until there
 * is something of theirs to show.
 */
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PreviewMedia, wrapCanvas } from "@/lib/client/preview";
import { useEditor } from "@/lib/editor/store";
import { buildStylePreview } from "@/lib/editor/style-preview";
import { renderFrame } from "@/lib/engine/compositor";
import type { StyleId } from "@/lib/engine/types";

export function MyStylePreview({
  styleId,
  width,
  height,
  fallback,
  songFrom,
  overlay,
}: {
  styleId: StyleId | "auto";
  width: number;
  height: number;
  fallback: React.ReactNode;
  /** Start at this moment of the song (song seconds). */
  songFrom?: number | null;
  /** Drawn over the preview (under the sound button). */
  overlay?: React.ReactNode;
}) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const { media: picks, style, analysis, analysisStatus, beats, audioAssetId, settings, lyrics } = project;
  // Rebuilt only when something that changes the preview changes (not on every project edit).
  const reel = useMemo(
    () => (typeof document === "undefined" ? null : buildStylePreview(useEditor.getState().project!, assets, styleId, songFrom)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [styleId, assets, picks, style, analysis, analysisStatus, beats, audioAssetId, settings, lyrics, songFrom],
  );
  const [sound, setSound] = useState(true);
  const [media] = useState(() => new PreviewMedia());
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => () => media.dispose(), [media]);
  useEffect(() => media.configure({ assets }), [assets, media]);
  useEffect(() => media.configure({ volume: sound ? 1 : 0 }), [sound, media]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !reel) return;
    const { project: p, length } = reel;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(width * dpr) & ~1;
    const H = Math.round(height * dpr) & ~1;
    canvas.width = W;
    canvas.height = H;
    let t = 0;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const elapsed = (now - last) / 1000;
      last = now;
      t += Math.min(0.1, elapsed);
      // Follow the song's clock so the cuts stay on its beats.
      const music = media.masterTime(p, t, 1 + elapsed);
      if (music !== null) t = Math.abs(music - t) > 0.15 ? music : t + (music - t) * 0.2;
      if (t >= length) t = 0;
      media.sync(p, t, true);
      try {
        renderFrame(wrapCanvas(canvas), p, Math.min(t, length - 1e-4), media.env(W, H));
      } catch {
        /* a frame that can't be drawn yet (media still loading) */
      }
    };
    raf = requestAnimationFrame(tick);
    // The app going to the background: stop the song (frames stop by themselves).
    const onHide = () => document.hidden && media.pauseAll();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onHide);
      media.pauseAll();
    };
  }, [reel, width, height, media]);

  if (!reel) return <>{fallback}</>;
  return (
    <div className="relative" style={{ width, height }} data-my-style-preview>
      <canvas ref={canvasRef} style={{ width, height }} className="block rounded-lg bg-black" />
      {overlay}
      {reel.music && (
        <button
          type="button"
          onClick={() => setSound((s) => !s)}
          aria-label={sound ? "Turn the song off" : "Turn the song on"}
          className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80"
          data-style-sound={sound ? "on" : "off"}
        >
          {sound ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
      )}
    </div>
  );
}
