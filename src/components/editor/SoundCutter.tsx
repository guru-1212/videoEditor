"use client";
/** Choose which part of a sound is used: drag its ends over the whole recording, or play it and set them there. */
import { ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { loudnessOf } from "@/lib/client/talk-sound";
import { useEditor } from "@/lib/editor/store";
import { speakerAt } from "@/lib/engine/ai-talk";
import type { AiTalkLook, AiTalkVoice, Asset } from "@/lib/engine/types";
import { Button, IconButton } from "@/components/ui";
import { useFileUrl } from "./SongTools";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (n: number) => Math.round(n * 100) / 100;
const secs = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
/** The shortest part (s). */
const MIN = 0.3;
const BARS = 150;

export function SoundCutter({
  asset,
  from,
  to,
  clean,
  talk,
  hint,
  onChange,
}: {
  asset: Asset;
  /** The part that is used now, in the file's seconds. */
  from: number;
  to: number;
  /** Play the cleaned sound, when there is one. */
  clean?: boolean;
  /** An "AI Talk" recording: the picture of the sound shows who talks when, in their colours. */
  talk?: { voice: AiTalkVoice; look: Pick<AiTalkLook, "colorA" | "colorB"> };
  hint?: string;
  onChange: (from: number, to: number) => void;
}) {
  const D = asset.duration ?? 0;
  const src = useFileUrl((clean && asset.files.voice) || asset.files.original);
  const audio = useRef<HTMLAudioElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loud, setLoud] = useState<number[] | null>(null);
  const now = drag ?? { from, to };
  const at = useRef(from);
  const part = useRef(now);
  useEffect(() => {
    part.current = now;
  });

  useEffect(() => {
    let live = true;
    loudnessOf(asset).then((v) => live && setLoud(v), () => live && setLoud([]));
    return () => {
      live = false;
    };
    // Only another file has another picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id, asset.files.original, asset.files.waveform]);
  const bars = useMemo(() => {
    if (!loud) return [];
    const n = Math.min(BARS, Math.max(1, loud.length));
    return Array.from({ length: n }, (_, i) => Math.max(0, ...loud.slice(Math.floor((i * loud.length) / n), Math.max(Math.floor((i * loud.length) / n) + 1, Math.floor(((i + 1) * loud.length) / n)))));
  }, [loud]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = audio.current;
      if (!el || !D) return;
      if (!el.paused) {
        at.current = el.currentTime;
        if (el.currentTime >= part.current.to - 0.01) {
          el.pause();
          at.current = part.current.from;
        }
      }
      if (line.current) line.current.style.left = `${clamp(at.current / D, 0, 1) * 100}%`;
      if (clock.current) clock.current.textContent = secs(at.current);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [D]);

  /** Play from `t`, or from the line. */
  const play = (t = at.current) => {
    const el = audio.current;
    if (!el) return;
    useEditor.getState().setPlaying(false); // not two sounds at once
    const p = part.current;
    el.currentTime = at.current = t >= p.from - 0.01 && t < p.to - 0.05 ? t : p.from;
    void el.play().catch(() => {});
  };
  const set = (a: number, b: number) => {
    const x = r2(clamp(a, 0, D - MIN));
    const y = clamp(b, x + MIN, D);
    onChange(x, D - y < 0.05 ? D : r2(y));
  };
  const nudge = (edge: "from" | "to", by: number) => {
    const [a, b] = edge === "from" ? [clamp(from + by, 0, to - MIN), to] : [from, clamp(to + by, from + MIN, D)];
    set(a, b);
    part.current = { from: a, to: b };
    // Hear the new edge.
    play(edge === "from" ? a : Math.max(a, b - 1));
  };
  /** Second of the file under a point of the screen; past the ends too (the ends' grips lie outside). */
  const time = (x: number) => {
    const r = strip.current!.getBoundingClientRect();
    return ((x - r.left) / r.width) * D;
  };
  const grab = (edge: "from" | "to", e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    audio.current?.pause();
    const off = time(e.clientX) - now[edge];
    let last = { from, to };
    const move = (m: PointerEvent) => {
      const t = time(m.clientX) - off;
      last = edge === "from" ? { from: clamp(t, 0, to - MIN), to } : { from, to: clamp(t, from + MIN, D) };
      at.current = last[edge];
      setDrag(last);
    };
    const done = (m: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", done);
      el.removeEventListener("pointercancel", done);
      setDrag(null);
      if (m.type === "pointercancel" || (last.from === from && last.to === to)) return;
      set(last.from, last.to);
      at.current = edge === "from" ? last.from : Math.max(last.from, last.to - 1);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", done);
    el.addEventListener("pointercancel", done);
  };

  const pct = (t: number) => `${D ? clamp(t / D, 0, 1) * 100 : 0}%`;
  const all = from < 0.05 && to > D - 0.05;
  const state = (e: SyntheticEvent<HTMLAudioElement>) => setPlaying(!e.currentTarget.paused);
  return (
    <div className="space-y-2" data-sound-cutter>
      <audio ref={audio} src={src || undefined} preload="auto" onPlay={state} onPause={state} onEnded={state} />
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">Drag the yellow ends</span>
        <span className="font-semibold tabular-nums" data-sound-length>
          {(now.to - now.from).toFixed(1)} s{all ? "" : ` of ${D.toFixed(1)} s`}
        </span>
      </div>
      <div className="px-4">
        <div
          ref={strip}
          className="relative h-16 touch-none select-none rounded-md bg-[#0e0e13]"
          data-sound-strip
          onPointerDown={(e) => {
            const t = clamp(time(e.clientX), 0, D);
            at.current = t;
            if (playing) play(t);
          }}
        >
          {loud ? (
            <svg viewBox={`0 0 ${Math.max(1, bars.length)} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
              {bars.map((v, i) => {
                const t = ((i + 0.5) / bars.length) * D;
                const used = t >= now.from && t <= now.to;
                const color = talk ? (speakerAt(talk.voice, t) === "a" ? talk.look.colorA : talk.look.colorB) : "#34d399";
                return <rect key={i} x={i + 0.15} width={0.7} y={50 - v * 44} height={Math.max(2, v * 88)} fill={used ? color : "#3a3a4d"} />;
              })}
            </svg>
          ) : (
            <Loader2 size={18} className="absolute inset-0 m-auto animate-spin text-faint" />
          )}
          <span className="pointer-events-none absolute inset-y-0 border-y-[3px] border-beat" style={{ left: pct(now.from), width: pct(now.to - now.from) }} />
          <span ref={line} className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-white shadow" />
          {(["from", "to"] as const).map((edge) => (
            <button
              key={edge}
              type="button"
              aria-label={edge === "from" ? "Start of the sound" : "End of the sound"}
              data-sound-edge={edge}
              onPointerDown={(e) => grab(edge, e)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                e.preventDefault();
                e.stopPropagation();
                nudge(edge, e.key === "ArrowLeft" ? -0.1 : 0.1);
              }}
              // Wider than it looks, so a thumb can grab it.
              className={`absolute -inset-y-1 flex w-10 cursor-ew-resize touch-none items-center ${edge === "from" ? "-translate-x-full justify-end" : "justify-start"}`}
              style={{ left: pct(now[edge]) }}
            >
              <span className={`grid h-full w-4 place-items-center bg-beat ${edge === "from" ? "rounded-l-md" : "rounded-r-md"}`}>
                <i className="h-6 w-0.5 rounded bg-black/60" />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-1 text-xs tabular-nums">
        {(["from", "to"] as const).map((edge) => (
          <span key={edge} className="flex items-center">
            <IconButton label={`${edge === "from" ? "Start" : "End"} 0.1 s earlier`} onClick={() => nudge(edge, -0.1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <span className="w-12 text-center" data-sound-time={edge}>
              {secs(now[edge])}
            </span>
            <IconButton label={`${edge === "from" ? "Start" : "End"} 0.1 s later`} onClick={() => nudge(edge, 0.1)}>
              <ChevronRight size={16} />
            </IconButton>
          </span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button size="sm" className="!h-10" disabled={!src} icon={playing ? <Pause size={14} /> : <Play size={14} />} onClick={() => (playing ? audio.current?.pause() : play())}>
          {playing ? "Pause" : "Play"}
        </Button>
        <Button size="sm" className="!h-10" data-sound-here="from" icon={<ArrowRightToLine size={14} />} onClick={() => at.current < to - MIN && set(at.current, to)}>
          Start here
        </Button>
        <Button size="sm" className="!h-10" data-sound-here="to" icon={<ArrowLeftToLine size={14} />} onClick={() => at.current > from + MIN && set(from, at.current)}>
          End here
        </Button>
      </div>
      <div className="flex min-h-8 items-center gap-2 text-[11px] text-faint">
        <span className="min-w-0 flex-1">
          {hint ?? "Play it, and tap “Start here” or “End here” at the right moment."} Line: <span ref={clock} className="tabular-nums" />
        </span>
        {!all && (
          <Button size="sm" variant="ghost" data-sound-all icon={<RotateCcw size={13} />} onClick={() => onChange(0, D)}>
            Use all
          </Button>
        )}
      </div>
    </div>
  );
}
