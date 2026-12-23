"use client";
/**
 * Check a template made from a reel, shot by shot: the original plays next to our copy of it, and
 * anything the scan got wrong (a cut, a transition, a camera move, slow motion, words) can be
 * fixed by hand.
 */
import { ChevronDown, Minus, Pause, Play, Plus, Scissors, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyScene, demoEnv, renderScene } from "@/lib/client/demo";
import { MOVE_LABELS, moveText, type MoveTag } from "@/lib/engine/camera-motion";
import { FRAMING_LABEL } from "@/lib/engine/shot-look";
import { shotKey, type RefChange, type RefMusic, type ShotEdit, type ShotInfo, type TemplateEdits } from "@/lib/engine/reference";
import type { StylePreset } from "@/lib/engine/styles";
import { TRANSITIONS } from "@/lib/engine/transitions";
import type { TransitionType } from "@/lib/engine/types";
import { Button, cn, Segmented, Select, TextInput } from "@/components/ui";

const W = 132;
const H = 234;
/** The shortest shot a cut can be moved to leave. */
const MIN_SHOT = 0.15;

const TRANSITION_OPTIONS = (Object.keys(TRANSITIONS) as TransitionType[]).map((t) => ({ value: t, label: t === "cut" ? "Plain cut" : TRANSITIONS[t].label }));
if (!TRANSITION_OPTIONS.some((o) => o.value === "cut")) TRANSITION_OPTIONS.unshift({ value: "cut", label: "Plain cut" });
const MOVE_OPTIONS = (Object.keys(MOVE_LABELS) as MoveTag[]).map((m) => ({ value: m, label: MOVE_LABELS[m][0].toUpperCase() + MOVE_LABELS[m].slice(1) }));
const clock = (t: number) => `${t.toFixed(1)}s`;

/** The shot changes as they stand, to edit. */
const changesOf = (shots: ShotInfo[], preset: StylePreset): RefChange[] =>
  shots.slice(1).map((s, k) => ({ t: s.start, type: s.transition, len: preset.shots?.[k + 1]?.transitionLen }));

/** The words box: applied a moment after typing stops (the template is rebuilt each time). */
function Words({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const commit = (v: string) => {
    clearTimeout(wait.current);
    if (v !== value) onCommit(v);
  };
  return (
    <TextInput
      className="min-w-0 flex-1"
      maxLength={60}
      placeholder="Type the words on this shot"
      value={text}
      onChange={(e) => {
        const v = e.target.value;
        setText(v);
        clearTimeout(wait.current);
        wait.current = setTimeout(() => commit(v), 500);
      }}
      onBlur={() => commit(text)}
      data-testid="shot-words"
    />
  );
}

/** Our copy and the original, playing together. */
function Compare({ video, preset, music, duration, player }: { video: string; preset: StylePreset; music: RefMusic; duration: number; player: React.RefObject<HTMLVideoElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const built = useMemo(() => copyScene(preset, music, duration), [preset, music, duration]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(W * dpr) & ~1;
    c.height = Math.round(H * dpr) & ~1;
    const env = demoEnv(c.width, c.height);
    let raf = 0;
    let last = -1;
    // Follows the original's clock, so seeking and pausing it moves the copy too.
    const loop = () => {
      const t = Math.min(built.length - 0.01, player.current?.currentTime ?? 0);
      if (Math.abs(t - last) > 0.01) {
        renderScene(c, built.scene, t, env);
        last = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [built, player]);

  const toggle = () => {
    const v = player.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };

  return (
    <div className="space-y-2">
      <div className="flex justify-center gap-2" data-testid="compare">
        <figure className="space-y-1">
          <video ref={player} src={video} playsInline loop preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onClick={toggle} style={{ width: W, height: H }} className="rounded-lg bg-black object-contain" />
          <figcaption className="text-center text-[11px] text-muted">Original reel</figcaption>
        </figure>
        <figure className="space-y-1">
          <canvas ref={canvas} onClick={toggle} style={{ width: W, height: H }} className="rounded-lg bg-black" data-testid="copy-canvas" />
          <figcaption className="text-center text-[11px] text-muted">Your copy (sample photos)</figcaption>
        </figure>
      </div>
      <Button className="mx-auto flex h-9" icon={playing ? <Pause size={15} /> : <Play size={15} />} onClick={toggle} data-testid="compare-play">
        {playing ? "Pause" : "Play both"}
      </Button>
    </div>
  );
}

export function ShotEditor({
  video,
  preset,
  music,
  duration,
  shots,
  edits,
  onEdits,
}: {
  /** The reference reel, to play. */
  video: string;
  preset: StylePreset;
  music: RefMusic;
  duration: number;
  shots: ShotInfo[];
  edits: TemplateEdits;
  onEdits: (e: TemplateEdits) => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const stopAt = useRef<number | null>(null);

  // "Show this shot": plays it once, then stops.
  useEffect(() => {
    const t = setInterval(() => {
      const v = player.current;
      if (v && stopAt.current != null && (v.currentTime >= stopAt.current || v.paused)) {
        v.pause();
        stopAt.current = null;
      }
    }, 60);
    return () => clearInterval(t);
  }, []);
  const show = (s: ShotInfo) => {
    const v = player.current;
    if (!v) return;
    v.currentTime = Math.max(0, s.start - 0.3);
    stopAt.current = Math.min(duration - 0.02, s.end);
    void v.play().catch(() => {});
  };

  const setShot = (s: ShotInfo, patch: ShotEdit) => {
    const key = shotKey(s.start);
    onEdits({ ...edits, shots: { ...edits.shots, [key]: { ...edits.shots?.[key], ...patch } } });
  };
  const setCuts = (cuts: RefChange[], moved?: { from: number; to: number }) => {
    const next = { ...edits.shots };
    // What was set for a shot goes with it when its start moves.
    if (moved && next[shotKey(moved.from)]) {
      next[shotKey(moved.to)] = next[shotKey(moved.from)];
      delete next[shotKey(moved.from)];
    }
    onEdits({ cuts: [...cuts].sort((a, b) => a.t - b.t), shots: next });
  };
  const setTransition = (k: number, type: TransitionType) => setCuts(changesOf(shots, preset).map((c, i) => (i === k - 1 ? { t: c.t, type } : c)));
  const nudge = (k: number, by: number) => {
    const s = shots[k];
    const t = Math.round(Math.max(shots[k - 1].start + MIN_SHOT, Math.min(s.end - MIN_SHOT, s.start + by)) * 1000) / 1000;
    setCuts(
      changesOf(shots, preset).map((c, i) => (i === k - 1 ? { ...c, t } : c)),
      { from: s.start, to: t },
    );
    if (player.current) player.current.currentTime = t;
  };
  const split = (k: number) => {
    const s = shots[k];
    const at = player.current?.currentTime ?? 0;
    const t = at > s.start + MIN_SHOT && at < s.end - MIN_SHOT ? Math.round(at * 1000) / 1000 : Math.round(((s.start + s.end) / 2) * 1000) / 1000;
    setCuts([...changesOf(shots, preset), { t, type: "cut" }]);
    setOpen(k + 1);
  };
  const join = (k: number) => {
    setCuts(changesOf(shots, preset).filter((_, i) => i !== k - 1));
    setOpen(k - 1);
  };

  return (
    <div className="space-y-3" data-testid="shot-editor">
      <Compare video={video} preset={preset} music={music} duration={duration} player={player} />
      <p className="text-[11px] leading-relaxed text-muted">Play both and look for differences. Then tap a shot to fix it: {shots.length} shots found.</p>
      <ol className="space-y-1.5">
        {shots.map((s, k) => (
          <li key={shotKey(s.start)} className="rounded-lg border border-line bg-panel-2 text-xs" data-testid="shot-row">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left"
              aria-expanded={open === k}
              onClick={() => {
                setOpen(open === k ? null : k);
                if (open !== k) show(s);
              }}
            >
              <span className="w-5 shrink-0 text-right text-faint">{k + 1}</span>
              <span className="w-16 shrink-0 tabular-nums text-muted">
                {clock(s.start)} · {clock(s.end - s.start)}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {k > 0 && s.transition !== "cut" ? `${TRANSITIONS[s.transition]?.label ?? s.transition} · ` : ""}
                {s.sure ? moveText(s.moves) : "move not sure"}
                {s.speed < 1 ? " · slow" : s.speed > 1 ? " · fast" : ""}
                {s.framing ? ` · ${FRAMING_LABEL[s.framing]}` : ""}
                {s.text ? ` · “${s.text.content}”` : ""}
              </span>
              <ChevronDown size={14} className={cn("shrink-0 text-muted", open === k && "rotate-180")} />
            </button>
            {open === k && (
              <div className="space-y-2.5 border-t border-line p-3">
                {k > 0 && (
                  <label className="flex items-center gap-2">
                    <span className="w-24 shrink-0 text-muted">Comes in with</span>
                    <Select className="min-w-0 flex-1" aria-label="Transition" value={s.transition} options={TRANSITION_OPTIONS} onChange={(t) => setTransition(k, t)} />
                  </label>
                )}
                <label className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-muted">Camera</span>
                  <Select className="min-w-0 flex-1" aria-label="Camera move" value={s.moves[0] ?? "still"} options={MOVE_OPTIONS} onChange={(m) => setShot(s, { move: m })} />
                </label>
                <div className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-muted">Video speed</span>
                  <Segmented
                    size="sm"
                    className="min-w-0 flex-1"
                    value={s.speed < 1 ? "slow" : s.speed > 1 ? "fast" : "normal"}
                    onChange={(v) => setShot(s, { speed: v === "slow" ? 0.5 : v === "fast" ? 1.6 : 1 })}
                    options={[
                      { value: "slow", label: "Slow" },
                      { value: "normal", label: "Normal" },
                      { value: "fast", label: "Fast" },
                    ]}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-muted">Words</span>
                  <Words value={s.text?.content ?? ""} onCommit={(content) => setShot(s, { text: { place: s.text?.place ?? "middle", content } })} />
                </div>
                {s.text && (
                  <div className="flex items-center gap-2">
                    <span className="w-24 shrink-0 text-muted">Where</span>
                    <Segmented
                      size="sm"
                      className="min-w-0 flex-1"
                      value={s.text.place}
                      onChange={(place) => setShot(s, { text: { content: s.text!.content, place } })}
                      options={[
                        { value: "top", label: "Top" },
                        { value: "middle", label: "Middle" },
                        { value: "bottom", label: "Bottom" },
                      ]}
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  {k > 0 && (
                    <>
                      <span className="w-24 shrink-0 text-muted">Starts at</span>
                      <Button size="sm" icon={<Minus size={13} />} onClick={() => nudge(k, -0.05)}>
                        Earlier
                      </Button>
                      <Button size="sm" icon={<Plus size={13} />} onClick={() => nudge(k, 0.05)}>
                        Later
                      </Button>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" icon={<Play size={13} />} onClick={() => show(s)}>
                    Show
                  </Button>
                  <Button size="sm" icon={<Scissors size={13} />} disabled={s.end - s.start < MIN_SHOT * 2.5} onClick={() => split(k)}>
                    Add a cut here
                  </Button>
                  {k > 0 && (
                    <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => join(k)}>
                      Remove this cut
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
