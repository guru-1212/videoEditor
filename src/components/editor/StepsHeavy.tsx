"use client";
/**
 * "Heavy" in a "Beat Steps" reel: a picture of the song's sounds with a line to drag up and down (dB), and
 * the pitch that is listened to (Hz). What reaches the line gets a step; below it the ball rolls.
 */
import { GripHorizontal, Loader2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Field, Segmented } from "@/components/ui";
import { setSteps } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { heavySounds } from "@/lib/engine/beat-steps";
import { HEAVY_RANGES, HZ_APART, HZ_MAX, HZ_MIN, heavyOf, knowsPitch, LINE_MIN } from "@/lib/engine/beat-steps-heavy";
import { placeOf } from "@/lib/engine/beat-steps-story";
import type { StepsHeavy as Heavy } from "@/lib/engine/types";

const S = () => useEditor.getState();
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Bars next to each other in the picture. */
const BARS = 120;
/** While a finger drags, the reel follows this often (ms)… */
const EVERY = 90;
/** …and only when the finger is lifted, where working out a new way down takes longer than this. */
const LONG = 120;

const dB = (v: number) => (v ? `−${Math.abs(Math.round(v))} dB` : "0 dB");
const hz = (v: number) => `${Math.round(v)} Hz`;
/** Round numbers, finer where the ear is. */
const round = (v: number, way: (x: number) => number = Math.round) => {
  const by = v < 100 ? 1 : v < 1000 ? 5 : v < 10000 ? 50 : 100;
  return clamp(way(v / by) * by, HZ_MIN, HZ_MAX);
};
/** How far each end goes until it meets the other one. */
const lowMost = (h: Heavy) => round(h.high / HZ_APART, Math.floor);
const highLeast = (h: Heavy) => round(h.low * HZ_APART, Math.ceil);
const SPAN = Math.log(HZ_MAX / HZ_MIN);
/** Where a pitch is on the slider, 0..1: every octave is as wide as the next. */
const placeOfHz = (v: number) => Math.log(v / HZ_MIN) / SPAN;
const withEnd = (h: Heavy, end: "low" | "high", v: number): Heavy => heavyOf({ heavy: end === "low" ? { ...h, low: Math.min(round(v), lowMost(h)) } : { ...h, high: Math.max(round(v), highLeast(h)) } });
const same = (a: Heavy, b: Heavy) => a.line === b.line && a.low === b.low && a.high === b.high;

/** `from`..`to`: the part of the song in the reel. */
export function StepsHeavy({ from, to, landings }: { from: number; to: number; landings: number }) {
  const project = useEditor((s) => s.project)!;
  const listening = useEditor((s) => Object.values(s.jobs).some((j) => j.type === "analyze" && (j.status === "queued" || j.status === "running")));
  const { analysis, beats, steps } = project;
  // The picture follows the finger at once, the reel right behind it.
  const [held, setHeld] = useState<Heavy | null>(null);
  const now = held ?? heavyOf(steps!);
  /** One finger at a time: `id` is the one that drags. */
  const drag = useRef<{ id: number; from: Heavy; next: Heavy; timer: ReturnType<typeof setTimeout> | null; done: boolean } | null>(null);
  /** How long the page was busy with the last change (ms), until the preview showed it. */
  const busy = useRef(0);

  const apply = (h: Heavy) => {
    if (same(h, heavyOf(S().project!.steps!))) return;
    const t = performance.now();
    setSteps((s) => void (s.heavy = h));
    requestAnimationFrame(() => requestAnimationFrame(() => (busy.current = performance.now() - t)));
  };
  const begin = (id: number) => {
    const at = heavyOf(S().project!.steps!);
    drag.current = { id, from: at, next: at, timer: null, done: false };
    S().begin();
  };
  const move = (h: Heavy) => {
    const d = drag.current;
    if (!d || same(h, d.next)) return;
    d.next = h;
    setHeld(h);
    if (busy.current > LONG) return;
    d.timer ??= setTimeout(() => {
      d.timer = null;
      if (busy.current > LONG) return;
      d.done = true;
      apply(d.next);
    }, Math.max(EVERY, 3 * busy.current));
  };
  /** One drag is one step to take back. `keep`: not when it was no drag after all, but the page was scrolled. */
  const end = (keep = true) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.timer) clearTimeout(d.timer);
    if (keep && !same(d.next, d.from)) apply(d.next);
    else if (d.done) {
      S().cancelTx();
      // (So that it is saved like this.)
      setSteps(() => {}, { history: false });
    }
    S().commit();
    setHeld(null);
  };
  // (The panel was closed with the finger still on it.)
  const last = useRef(end);
  useEffect(() => void (last.current = end));
  useEffect(() => () => last.current(), []);
  const mine = (e: PointerEvent) => drag.current?.id === e.pointerId;

  const { line, low, high } = now;
  const sounds = useMemo(() => heavySounds({ ...S().project!, analysis, beats, steps: { ...steps!, heavy: { line, low, high } } }), [analysis, beats, steps, line, low, high]);
  const bars = useMemo(() => {
    const out: { at: number; level: number; on: boolean }[] = [];
    for (const n of sounds) {
      if (n.time < from || n.time >= to) continue;
      const at = Math.floor(((n.time - from) / (to - from)) * BARS);
      // (A beat set by hand has a step however soft it is.)
      const level = n.keep ? Math.max(n.level, line) : n.level;
      const bar = out[out.length - 1];
      if (bar?.at === at) [bar.level, bar.on] = [Math.max(bar.level, level), bar.on || n.on];
      else out.push({ at, level, on: n.on });
    }
    return out;
  }, [sounds, from, to, line]);

  const picture = useRef<HTMLDivElement>(null);
  /** How far down the picture a loudness is, 0..1. */
  const down = (v: number) => clamp(v / LINE_MIN, 0, 1);
  const lineAt = (y: number) => {
    const r = picture.current!.getBoundingClientRect();
    return Math.round(clamp((y - r.top) / r.height, 0, 1) * LINE_MIN);
  };
  /** Where the finger holds the line: it doesn't jump when it is taken a little beside it. */
  const grip = useRef(0);

  const track = useRef<HTMLDivElement>(null);
  const range = useRef<{ id: number; x: number; y: number; end: "low" | "high" | null } | null>(null);
  const hzAt = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return HZ_MIN * Math.exp(clamp((x - r.left) / r.width, 0, 1) * SPAN);
  };
  /** The closer end moves; where both are close, the one on that side. */
  const nearer = (x: number): "low" | "high" => {
    const v = hzAt(x);
    return Math.log(v / low) < Math.log(high / v) ? "low" : "high";
  };

  const key = (e: KeyboardEvent, steps: Record<string, () => Heavy>) => {
    e.stopPropagation();
    const go = steps[e.key];
    if (!go) return;
    e.preventDefault();
    apply(go());
  };
  const louder = (by: number) => ({ ...now, line: clamp(line + by, LINE_MIN, 0) });
  const lineKeys = { ArrowUp: () => louder(1), ArrowRight: () => louder(1), ArrowDown: () => louder(-1), ArrowLeft: () => louder(-1), PageUp: () => louder(5), PageDown: () => louder(-5), Home: () => louder(-99), End: () => louder(99) };
  const thumb = (which: "low" | "high") => {
    const v = now[which];
    const times = (k: number) => () => withEnd(now, which, clamp(v * k, HZ_MIN, HZ_MAX));
    return (
      <span
        role="slider"
        tabIndex={0}
        aria-label={which === "low" ? "Lowest pitch" : "Highest pitch"}
        aria-valuemin={which === "low" ? HZ_MIN : highLeast(now)}
        aria-valuemax={which === "low" ? lowMost(now) : HZ_MAX}
        aria-valuenow={Math.round(v)}
        aria-valuetext={hz(v)}
        data-heavy-hz={which}
        onKeyDown={(e) => key(e, { ArrowUp: times(1.06), ArrowRight: times(1.06), ArrowDown: times(1 / 1.06), ArrowLeft: times(1 / 1.06), PageUp: times(1.5), PageDown: times(1 / 1.5), Home: times(0), End: times(1e9) })}
        className="absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-accent bg-white shadow outline-none focus-visible:ring-2 focus-visible:ring-accent-2 focus-visible:ring-offset-2 focus-visible:ring-offset-panel-2"
        style={{ left: `${placeOfHz(v) * 100}%` }}
      />
    );
  };

  const known = knowsPitch(analysis?.notes);
  const chosen = HEAVY_RANGES.find((r) => r.low === low && r.high === high);
  return (
    <div className="select-none space-y-4" data-heavy>
      <Field group label="How loud a sound must be" hint={<span className="tabular-nums text-fg/80">{dB(line)}</span>}>
        {/* A tap beside the line brings it there; only the line itself stops the page from scrolling. */}
        <div className="relative h-40 cursor-pointer rounded-lg bg-[#0e0e13] pb-2 pt-4" data-heavy-picture onClick={(e) => apply({ ...now, line: lineAt(e.clientY) })}>
          <div ref={picture} className="relative h-full">
            <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
              {bars.map((b) => {
                const y = Math.min(97, down(b.level) * 100);
                return <rect key={b.at} x={b.at + 0.1} width={0.8} y={y} height={100 - y} fill={b.on ? "#8a6bff" : "#3a3a4d"} {...(b.on && { "data-lit": "" })} />;
              })}
            </svg>
            <div
              role="slider"
              tabIndex={0}
              aria-label="How loud a sound must be for a step"
              aria-orientation="vertical"
              aria-valuemin={LINE_MIN}
              aria-valuemax={0}
              aria-valuenow={Math.round(line)}
              aria-valuetext={`${dB(line)}, ${landings} landings`}
              data-heavy-line={Math.round(line)}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                if (e.button || drag.current || range.current) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                const r = picture.current!.getBoundingClientRect();
                grip.current = e.clientY - (r.top + down(line) * r.height);
                begin(e.pointerId);
              }}
              onPointerMove={(e) => mine(e) && move({ ...drag.current!.next, line: lineAt(e.clientY - grip.current) })}
              onPointerUp={(e) => mine(e) && end()}
              onPointerCancel={(e) => mine(e) && end()}
              onKeyDown={(e) => key(e, lineKeys)}
              className="group absolute inset-x-0 z-10 flex h-12 -translate-y-1/2 cursor-ns-resize touch-none items-center outline-none"
              style={{ top: `${down(line) * 100}%` }}
            >
              <span className="h-0.5 w-full bg-white shadow-[0_0_6px_#000]" />
              <span className="absolute right-1.5 flex h-7 items-center gap-1 rounded-full bg-white px-2 text-[11px] font-semibold tabular-nums text-[#14141f] shadow group-focus-visible:ring-2 group-focus-visible:ring-accent-2">
                <GripHorizontal size={13} /> {dB(line)}
              </span>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-faint">
          {landings ? "Drag the line. Sounds that reach it get a step; below it " : bars.some((b) => b.level >= LINE_MIN) ? "No sound reaches the line in this part: pull it down. Until then " : "There are no such sounds in this part. Choose Middle or All, or another part of the song. Until then "}
          {placeOf(steps!.look) ? "the ball flies high until the next one." : "the ball rolls on the rail."}
        </p>
      </Field>
      <Field group label="Which sounds count" hint={<span className="tabular-nums text-fg/80" data-heavy-range={`${Math.round(low)}-${Math.round(high)}`}>{`${hz(low)} – ${hz(high)}`}</span>}>
        <Segmented<string> className="w-full [&>button]:h-10 [&>button]:px-1" value={chosen?.id ?? ""} onChange={(id) => apply({ ...now, ...(({ low, high }) => ({ low, high }))(HEAVY_RANGES.find((r) => r.id === id)!) })} options={HEAVY_RANGES.map((r) => ({ value: r.id, label: r.label, title: r.title }))} />
        <div
          className="relative h-12 cursor-pointer touch-pan-y px-3"
          data-heavy-track
          onPointerDown={(e) => {
            if (e.button || drag.current || range.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            range.current = { id: e.pointerId, x: e.clientX, y: e.clientY, end: null };
          }}
          onPointerMove={(e) => {
            const d = range.current;
            if (d?.id !== e.pointerId) return;
            if (!d.end) {
              // (A finger that goes up or down scrolls the page.)
              const [dx, dy] = [Math.abs(e.clientX - d.x), Math.abs(e.clientY - d.y)];
              if (dx < (e.pointerType === "mouse" ? 3 : 8) || dx <= dy) return;
              d.end = nearer(d.x);
              begin(d.id);
            }
            if (drag.current) move(withEnd(drag.current.next, d.end, hzAt(e.clientX)));
          }}
          onPointerUp={(e) => {
            const d = range.current;
            if (d?.id !== e.pointerId) return;
            range.current = null;
            if (d.end) end();
            else if (Math.abs(e.clientX - d.x) < 8 && Math.abs(e.clientY - d.y) < 8) apply(withEnd(now, nearer(e.clientX), hzAt(e.clientX)));
          }}
          onPointerCancel={(e) => {
            if (range.current?.id !== e.pointerId) return;
            range.current = null;
            end(false);
          }}
        >
          <div ref={track} className="relative h-full">
            <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line-2" />
            <span className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-accent" style={{ left: `${placeOfHz(low) * 100}%`, right: `${(1 - placeOfHz(high)) * 100}%` }} />
            {thumb("low")}
            {thumb("high")}
          </div>
        </div>
        <p className="-mt-1 flex justify-between px-1 text-[11px] text-faint" aria-hidden>
          <span>deep</span>
          <span>{chosen ? chosen.title : "Your own range"}</span>
          <span>high</span>
        </p>
        {!known && (
          <p className="flex items-start gap-1.5 text-[11px] text-muted" role="status" data-heavy-old>
            {listening && <Loader2 size={12} className="mt-0.5 shrink-0 animate-spin text-accent-2" />}
            {listening ? "Listening to your song once more, to tell deep sounds from high ones. Until then only the line counts." : "For this song only the line counts: the app doesn’t know yet which sounds are deep or high."}
          </p>
        )}
      </Field>
    </div>
  );
}
