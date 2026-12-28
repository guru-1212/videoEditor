"use client";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { frameRoom, MAX_ZOOM, MIN_CUT, shownRatio, validFrame } from "@/lib/engine/cuts";
import type { Asset, MediaCut, MediaFrame } from "@/lib/engine/types";
import { Button, cn, IconButton, Slider } from "@/components/ui";
import { useFileUrl } from "./SongTools";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (n: number) => Math.round(n * 100) / 100;
const secs = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
const CENTRED: MediaFrame = { zoom: 1, x: 0, y: 0 };

/**
 * Pick the part of a video that is used, and place its picture in the reel's frame. The part
 * plays in a loop; what is seen in the frame is what the reel shows. The file itself is never
 * changed. Drags are kept here and handed over when the finger lifts (one undo step each).
 */
export function VideoCutter({
  asset,
  cut,
  frame,
  ratio,
  width,
  sound,
  voice,
  onCut,
  onFrame,
}: {
  asset: Asset;
  cut: MediaCut;
  frame: MediaFrame | undefined;
  /** Width / height of the reel's frame. */
  ratio: number;
  width: number;
  /** Start with the sound on (the talk with ChatGPT). */
  sound?: boolean;
  /** Heard instead of the video's own sound (the cleaned voice). */
  voice?: string;
  onCut: (c: MediaCut) => void;
  onFrame: (f: MediaFrame | undefined) => void;
}) {
  const D = asset.duration ?? 0;
  const height = Math.round(width / ratio);
  const video = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const src = useFileUrl(asset.files.preview ?? asset.files.original);
  const voiceSrc = useFileUrl(voice);
  const talk = useRef<HTMLAudioElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<MediaCut | null>(null);
  const [move, setMove] = useState<MediaFrame | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loud, setLoud] = useState(!!sound);
  const now = drag ?? cut;
  const place = move ?? frame ?? CENTRED;
  const part = useRef(now);
  const dragging = useRef(false);
  useEffect(() => {
    part.current = now;
    dragging.current = !!drag;
  });

  // Loop inside the part, and move the white line over the strip.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      if (!v || !D) return;
      const { in: a, out: b } = part.current;
      if (!dragging.current && !v.seeking && v.readyState >= 1 && (v.currentTime >= b - 0.02 || v.currentTime < a - 0.15 || v.ended)) {
        v.currentTime = a;
        if (v.ended) void v.play().catch(() => {});
      }
      const s = talk.current;
      if (s) {
        if (v.paused || v.seeking) s.pause();
        else {
          if (Math.abs(s.currentTime - v.currentTime) > 0.15) s.currentTime = v.currentTime;
          if (s.paused) void s.play().catch(() => {});
        }
      }
      if (line.current) line.current.style.left = `${clamp(v.currentTime / D, 0, 1) * 100}%`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [D, asset.id]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };

  /* ---- the part ---- */

  const setCut = (a: number, b: number) => onCut({ in: r2(clamp(a, 0, D - MIN_CUT)), out: r2(clamp(b, MIN_CUT, D)) });
  const grab = (what: "in" | "out" | "all", e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const w = strip.current!.getBoundingClientRect().width;
    const x0 = e.clientX;
    const from = cut;
    let last = from;
    const onMove = (m: PointerEvent) => {
      const d = ((m.clientX - x0) / w) * D;
      if (what === "in") last = { in: clamp(from.in + d, 0, from.out - MIN_CUT), out: from.out };
      else if (what === "out") last = { in: from.in, out: clamp(from.out + d, from.in + MIN_CUT, D) };
      else {
        const s = clamp(d, -from.in, D - from.out);
        last = { in: from.in + s, out: from.out + s };
      }
      setDrag(last);
      // Show the picture at the edge being moved.
      const v = video.current;
      if (v && !v.seeking) v.currentTime = what === "out" ? Math.max(0, last.out - 0.05) : last.in;
    };
    const done = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", done);
      el.removeEventListener("pointercancel", done);
      setDrag(null);
      if (last !== from) {
        setCut(last.in, last.out);
        // Hear / see the new part from its start (its last second when the end was moved).
        if (video.current) video.current.currentTime = what === "out" ? Math.max(last.in, last.out - 1) : last.in;
      }
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", done);
    el.addEventListener("pointercancel", done);
  };
  const nudge = (edge: "in" | "out", by: number) => {
    const next = edge === "in" ? { in: clamp(cut.in + by, 0, cut.out - MIN_CUT), out: cut.out } : { in: cut.in, out: clamp(cut.out + by, cut.in + MIN_CUT, D) };
    setCut(next.in, next.out);
    if (video.current) video.current.currentTime = edge === "in" ? next.in : Math.max(next.in, next.out - 1);
  };

  /* ---- the frame ---- */

  const shape = shownRatio(asset);
  const w = Math.max(1, shape / ratio) * width;
  const h = Math.max(1, ratio / shape) * height;
  const inside = (f: MediaFrame): MediaFrame => {
    const zoom = clamp(f.zoom, 1, MAX_ZOOM);
    const room = frameRoom(zoom, shape, ratio);
    return { zoom, x: clamp(f.x, -room.x, room.x), y: clamp(f.y, -room.y, room.y) };
  };
  const keep = (f: MediaFrame) => onFrame(validFrame(f, shape, ratio) ?? undefined);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ frame: MediaFrame; x: number; y: number; gap: number; moved: boolean } | null>(null);
  const middle = () => {
    const p = [...fingers.current.values()];
    const x = p.reduce((s, q) => s + q.x, 0) / p.length;
    const y = p.reduce((s, q) => s + q.y, 0) / p.length;
    return { x, y, gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const latest = useRef(place);
  useEffect(() => {
    latest.current = place;
  });
  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = { frame: latest.current, ...middle(), moved: gesture.current?.moved ?? false };
  };
  const moved = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = middle();
    if (!g.moved && Math.hypot(m.x - g.x, m.y - g.y) < 5 && Math.abs(m.gap - g.gap) < 5) return; // a tap, so far
    g.moved = true;
    const zoom = g.gap > 20 && m.gap > 20 ? g.frame.zoom * (m.gap / g.gap) : g.frame.zoom;
    const next = inside({ zoom, x: g.frame.x + (m.x - g.x) / width, y: g.frame.y + (m.y - g.y) / height });
    latest.current = next;
    setMove(next);
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (fingers.current.size) {
      gesture.current = { frame: latest.current, ...middle(), moved: true };
      return;
    }
    gesture.current = null;
    if (g?.moved) keep(latest.current);
    else if (e.type === "pointerup") toggle();
    setMove(null);
  };

  const pct = (t: number) => `${D ? (t / D) * 100 : 0}%`;
  return (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:gap-4 sm:items-start" data-video-cutter>
      <div className="flex flex-col items-center gap-1.5">
        <div
          className="relative shrink-0 cursor-move touch-none select-none overflow-hidden rounded-xl bg-black"
          style={{ width, height }}
          onPointerDown={down}
          onPointerMove={moved}
          onPointerUp={up}
          onPointerCancel={up}
          data-cut-frame
        >
          <video
            key={asset.id}
            ref={video}
            src={src || undefined}
            poster={asset.files.thumb ? fileUrl(asset.files.thumb) : undefined}
            muted={!loud || !!voiceSrc}
            playsInline
            autoPlay={!sound}
            preload="auto"
            onLoadedMetadata={(e) => (e.currentTarget.currentTime = part.current.in)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            className="pointer-events-none absolute left-1/2 top-1/2 max-w-none object-cover"
            style={{ width: w, height: h, transform: `translate(-50%, -50%) translate(${place.x * width}px, ${place.y * height}px) scale(${place.zoom})` }}
          />
          {voiceSrc && <audio key={voiceSrc} ref={talk} src={voiceSrc} muted={!loud} preload="auto" data-clean-voice />}
          {move && (
            <span className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} className="border border-white/25" />
              ))}
            </span>
          )}
          {!playing && !move && (
            <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/25 text-white">
              <Play size={32} />
            </span>
          )}
        </div>
        <p className="text-[11px] text-faint">Drag to place · pinch or use Zoom</p>
      </div>

      <div className="min-w-0 flex-1 space-y-3 sm:space-y-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="text-muted">Drag the yellow ends</span>
            <span className="font-semibold tabular-nums" data-cut-length>
              {(now.out - now.in).toFixed(1)} s
            </span>
          </div>
          <div className="px-3">
            <div ref={strip} className="relative h-12 touch-none sm:h-16 select-none rounded-md bg-panel-3" data-cut-strip>
              {asset.files.filmstrip && <div className="absolute inset-0 rounded-md opacity-90" style={{ backgroundImage: `url(${fileUrl(asset.files.filmstrip)})`, backgroundSize: "100% 100%" }} />}
              <div className="absolute inset-y-0 left-0 rounded-l-md bg-black/70" style={{ width: pct(now.in) }} />
              <div className="absolute inset-y-0 right-0 rounded-r-md bg-black/70" style={{ left: pct(now.out) }} />
              <div role="presentation" onPointerDown={(e) => grab("all", e)} className="absolute inset-y-0 cursor-grab border-y-[3px] border-beat active:cursor-grabbing" style={{ left: pct(now.in), width: pct(now.out - now.in) }} data-cut-part />
              <span ref={line} className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-white shadow" />
              {(["in", "out"] as const).map((edge) => (
                <button
                  key={edge}
                  type="button"
                  aria-label={edge === "in" ? "Start of the part" : "End of the part"}
                  onPointerDown={(e) => grab(edge, e)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    nudge(edge, e.key === "ArrowLeft" ? -0.1 : 0.1);
                  }}
                  data-cut-edge={edge}
                  // Wider than it looks, so a thumb can grab it.
                  className={cn("absolute -inset-y-1 flex w-9 cursor-ew-resize touch-none items-center", edge === "in" ? "-translate-x-full justify-end" : "justify-start")}
                  style={{ left: pct(now[edge]) }}
                >
                  <span className={cn("grid h-full w-3.5 place-items-center bg-beat", edge === "in" ? "rounded-l-md" : "rounded-r-md")}>
                    <i className="h-5 w-0.5 rounded bg-black/60" />
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs tabular-nums">
            {(["in", "out"] as const).map((edge) => (
              <span key={edge} className="flex items-center gap-1">
                <IconButton label={`${edge === "in" ? "Start" : "End"} 0.1 s earlier`} onClick={() => nudge(edge, -0.1)}>
                  <ChevronLeft size={16} />
                </IconButton>
                <span className="w-12 text-center">{secs(now[edge])}</span>
                <IconButton label={`${edge === "in" ? "Start" : "End"} 0.1 s later`} onClick={() => nudge(edge, 0.1)}>
                  <ChevronRight size={16} />
                </IconButton>
              </span>
            ))}
          </div>
        </div>
        <Slider label="Zoom" value={place.zoom} min={1} max={MAX_ZOOM} step={0.01} format={(v) => `${v.toFixed(2)}×`} defaultValue={1} onChange={(zoom) => keep(inside({ ...place, zoom }))} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={playing ? <Pause size={13} /> : <Play size={13} />} onClick={toggle}>
            {playing ? "Pause" : "Play"}
          </Button>
          {asset.hasAudio !== false && (
            <Button size="sm" variant="ghost" icon={loud ? <Volume2 size={13} /> : <VolumeX size={13} />} onClick={() => setLoud(!loud)} aria-pressed={loud}>
              {loud ? "Sound on" : "Sound off"}
            </Button>
          )}
          {frame && (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} onClick={() => onFrame(undefined)}>
              Reset picture
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
