"use client";
import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { fileUrl } from "@/lib/client/api";
import { browserFactory } from "@/lib/client/preview";
import { type BeatHit } from "@/lib/engine/beat-recipe";
import { makeNoiseTile, SurfacePool, type Surface } from "@/lib/engine/canvas";
import { applyFx, type RenderEnv } from "@/lib/engine/compositor";
import { FX_KINDS } from "@/lib/engine/labels";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, LookId } from "@/lib/engine/types";

export interface StripBeat {
  t: number;
  db: number;
  color: string;
  /** Text for the badge while it plays, e.g. "−2.1 dB · Big hits". */
  info: string;
}

/**
 * The user's video playing WITH the song, and the planned beat effects firing on the real beats.
 * Effects and the filter are drawn by the export's own code, so this is what the reel will get.
 * Below it, every beat of the song part as a bar (taller = louder, colour = its group): tap a bar
 * to hear it and pick it.
 */
export function BeatPreview({
  asset,
  songUrl,
  from,
  to,
  songLength,
  hits,
  beats,
  look,
  width,
  height,
  picked,
  onPick,
  clockRef,
}: {
  asset: Asset | undefined;
  songUrl: string;
  from: number;
  to: number;
  /** Set when the song plays again ("Continue video" with videos longer than it): its own length. from..to then runs past it. */
  songLength?: number;
  /** Planned hits, in song time. */
  hits: BeatHit[];
  beats: StripBeat[];
  look: LookId;
  width: number;
  height: number;
  picked: number | null;
  onPick: (t: number) => void;
  /** Filled with a function giving the song time now (for tapping along). */
  clockRef?: MutableRefObject<(() => number) | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLSpanElement>(null);
  const now = useRef({ hits, beats, look, from, to });
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    now.current = { hits, beats, look, from, to };
  }, [hits, beats, look, from, to]);
  // A repeated song: which play of it the audio is on, so the time runs on past its end.
  const lap = useRef(0);
  const loopLen = useRef(songLength);
  useEffect(() => {
    loopLen.current = songLength;
  }, [songLength]);
  /** The time now, counted through the repeats. */
  const timeNow = () => {
    const a = audio.current;
    if (!a) return from;
    return loopLen.current ? lap.current * loopLen.current + a.currentTime : a.currentTime;
  };
  const timeNowRef = useRef(timeNow);
  useEffect(() => {
    timeNowRef.current = timeNow;
  });
  /** Jump to time `t` (counted through the repeats). */
  const seek = (t: number) => {
    const a = audio.current;
    if (!a) return;
    const L = loopLen.current;
    if (L) {
      lap.current = Math.max(0, Math.floor(t / L));
      a.currentTime = t - lap.current * L;
    } else a.currentTime = t;
  };
  const seekRef = useRef(seek);
  useEffect(() => {
    seekRef.current = seek;
  });
  /** The song reached its end: play it again while the reel goes on. */
  const onEnded = () => {
    const a = audio.current;
    const L = loopLen.current;
    if (!a || !L || (lap.current + 1) * L >= now.current.to - 0.05) return;
    lap.current += 1;
    a.currentTime = 0;
    void a.play().catch(() => setPlaying(false));
  };

  useEffect(() => {
    if (!clockRef) return;
    clockRef.current = () => timeNowRef.current();
    return () => void (clockRef.current = null);
  }, [clockRef, from]);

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
    const grade = makeClip({ trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 1e9, fx: { kind: "adjust", intensity: 1, look: "none" } });
    // One layer per hit, made once per plan (the shake's randomness follows the clip id).
    let layers = new Map<BeatHit, ReturnType<typeof makeClip>>();
    let planned: BeatHit[] = [];
    let raf = 0;
    let frame = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { hits, beats, look, from, to } = now.current;
      if (planned !== hits) {
        planned = hits;
        layers = new Map(hits.map((h) => [h, makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: h.t, duration: h.duration, fx: { kind: h.kind, intensity: h.intensity, color: "#ffffff" } })]));
      }
      const a = audio.current;
      let t = timeNowRef.current();
      if (a && (t >= to - 0.02 || t < from - 0.5)) {
        seekRef.current(from);
        t = from;
      }
      const span = Math.max(0.1, to - from);
      if (head.current) head.current.style.left = `${((t - from) / span) * 100}%`;

      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.filter = "none";
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      const v = video.current;
      const src = v && v.readyState >= 2 ? v : image.current?.complete ? image.current : null;
      const sw = src instanceof HTMLVideoElement ? src.videoWidth : (src?.naturalWidth ?? 0);
      const sh = src instanceof HTMLVideoElement ? src.videoHeight : (src?.naturalHeight ?? 0);
      if (src && sw && sh) {
        const k = Math.max(W / sw, H / sh);
        ctx.drawImage(src, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
      }
      ctx.restore();
      if (look !== "none") applyFx(target, { ...grade, fx: { ...grade.fx!, look } }, 0, env, frame);
      let active: BeatHit | null = null;
      for (const h of hits) {
        if (t >= h.t && t < h.t + h.duration) {
          applyFx(target, layers.get(h)!, t, env, frame);
          active = h;
        }
      }
      frame++;
      env.pool.releaseAll();
      // What just hit, so the user can learn which beat gets what.
      if (badge.current) {
        let last: StripBeat | null = null;
        for (const b of beats) if (b.t <= t + 0.02 && t - b.t < 0.35) last = b;
        const text = active ? `${FX_KINDS[active.kind].label}${last ? ` · ${last.info}` : ""}` : last ? last.info : "";
        if (badge.current.textContent !== text) badge.current.textContent = text;
        badge.current.style.opacity = text ? "1" : "0";
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [width, height, asset?.id]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      const t = timeNow();
      if (t < from || t >= to) seek(from);
      void a.play().catch(() => setPlaying(false));
      void video.current?.play().catch(() => {});
    } else a.pause();
  };

  const hitAt = useMemo(() => new Set(hits.map((h) => h.t.toFixed(2))), [hits]);
  const span = Math.max(0.1, to - from);
  const pickAt = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const t = from + ((clientX - r.left) / Math.max(1, r.width)) * span;
    let best: StripBeat | null = null;
    for (const b of beats) if (!best || Math.abs(b.t - t) < Math.abs(best.t - t)) best = b;
    if (!best) return;
    onPick(best.t);
    seek(Math.max(from, best.t - 0.6));
  };
  const url = asset ? fileUrl(asset.files.preview ?? asset.files.original) : "";

  return (
    <div className="flex flex-col items-center gap-2" data-beat-preview>
      <div className="relative shrink-0 select-none overflow-hidden rounded-xl bg-black" style={{ width, height }}>
        {asset?.kind === "video" ? (
          // Kept on the page (not display:none) so the browser keeps decoding its frames.
          <video ref={video} src={url} muted loop playsInline autoPlay className="pointer-events-none absolute h-px w-px opacity-0" />
        ) : asset ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={image} src={url} alt="" className="pointer-events-none absolute h-px w-px opacity-0" />
        ) : null}
        {songUrl && <audio ref={audio} src={songUrl} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={onEnded} onLoadedMetadata={() => seek(from)} />}
        <canvas ref={canvas} style={{ width, height }} className="block" />
        <button type="button" onClick={toggle} className={playing ? "absolute inset-0" : "absolute inset-0 grid place-items-center bg-black/35 text-white"} aria-label={playing ? "Pause" : "Play with the song"} data-beat-play>
          {!playing && (
            <span className="flex flex-col items-center gap-1 text-xs font-semibold">
              <Play size={30} /> Play with the song
            </span>
          )}
        </button>
        <span ref={badge} className="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/65 px-2 py-0.5 text-[10px] text-white opacity-0 transition-opacity" />
        {playing && (
          <button type="button" onClick={toggle} className="absolute bottom-1.5 right-1.5 rounded-full bg-black/60 p-1.5 text-white" aria-label="Pause">
            <Pause size={14} />
          </button>
        )}
      </div>
      <div
        className="relative h-14 w-full max-w-[320px] cursor-pointer touch-none overflow-hidden rounded-lg border border-line bg-[#0e0e13]"
        onPointerDown={(e) => pickAt(e.clientX, e.currentTarget)}
        data-beat-strip
        role="slider"
        aria-label="Beats of the song: tap one to pick it"
        aria-valuemin={from}
        aria-valuemax={to}
        aria-valuenow={picked ?? from}
      >
        {beats.map((b) => {
          const on = hitAt.has(b.t.toFixed(2));
          const h = 12 + Math.max(0, Math.min(1, 1 + b.db / 20)) * 88;
          return (
            <span
              key={b.t}
              className="absolute bottom-0 rounded-t-sm"
              style={{ left: `${((b.t - from) / span) * 100}%`, width: 2, height: `${h}%`, background: b.color, opacity: on ? 1 : 0.3, outline: picked != null && Math.abs(picked - b.t) < 1e-3 ? "2px solid #fff" : undefined }}
            />
          );
        })}
        {hits.map((h) => (
          <span key={`h${h.t}`} className="absolute top-0.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-white" style={{ left: `${((h.t - from) / span) * 100}%`, background: h.from === "drop" ? "#f97316" : h.from === "tap" ? "#38bdf8" : "#fff" }} />
        ))}
        <div ref={head} className="pointer-events-none absolute inset-y-0 w-px bg-accent-2" />
      </div>
    </div>
  );
}
