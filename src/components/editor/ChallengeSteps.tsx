"use client";
/** The steps only a "Challenge" reel has: its words, counting the reps, and ChatGPT's reaction. */
import { Check, Copy, Flag, MessageCircleReply, Pause, Play, Target, Trash2, Trophy, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { useEditor } from "@/lib/editor/store";
import { challengeVideo, finishOf } from "@/lib/engine/challenge";
import { CHALLENGE_PROMPT, goalOf, parseChallenge } from "@/lib/engine/challenge-text";
import type { AskSetup, Asset, ChallengeSetup, MediaCut } from "@/lib/engine/types";
import { Button, Field, NumberInput, Segmented, TextInput } from "@/components/ui";
import { useFileUrl } from "./SongTools";
import { TalkVideoTool } from "./TalkVideoTool";
import { Hero } from "./WizardParts";

const S = () => useEditor.getState();
const setAsk = (fn: (a: AskSetup) => void) => S().update((d) => void (d.ask && fn(d.ask as AskSetup)));
const setChallenge = (fn: (c: ChallengeSetup) => void, history = true) =>
  S().update((d) => {
    const c = (d.ask as AskSetup | undefined)?.challenge;
    if (c) fn(c);
  }, history ? undefined : { history: false });

const secs = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

/* ------------------------------------------------------------------ */
/* The words                                                           */
/* ------------------------------------------------------------------ */

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(CHALLENGE_PROMPT);
  } catch {
    // No clipboard permission in this WebView: the old way.
    const t = document.createElement("textarea");
    t.value = CHALLENGE_PROMPT;
    t.style.position = "fixed";
    t.style.opacity = "0";
    (document.querySelector("[role=dialog]") ?? document.body).appendChild(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    if (!ok) return S().notify("Couldn't copy. Open the text below and copy it by hand.", "error");
  }
  S().notify("Copied. Paste it into the same ChatGPT chat.", "ok");
}

const FIELDS: { key: "title" | "target" | "time" | "workout" | "hookText" | "pass" | "fail"; label: string; placeholder: string }[] = [
  { key: "hookText", label: "Hook (first second)", placeholder: "Can I do it?" },
  { key: "title", label: "Challenge", placeholder: "50 squats non-stop" },
  { key: "target", label: "Target", placeholder: "50 reps" },
  { key: "time", label: "Time limit", placeholder: "2 minutes" },
  { key: "workout", label: "Workout", placeholder: "Leg day" },
  { key: "pass", label: "When you pass", placeholder: "Told you!" },
  { key: "fail", label: "When you fail", placeholder: "Tomorrow again" },
];

export function StepChallenge() {
  const ask = useEditor((s) => s.project!.ask!);
  const ch = ask.challenge!;
  const [show, setShow] = useState(false);
  const paste = (answer: string) =>
    setAsk((x) => {
      const { day, question, ...words } = parseChallenge(answer);
      x.answer = answer;
      if (day) x.day = day;
      if (question !== undefined) x.endText = question;
      Object.assign(x.challenge!, words);
      if (words.target !== undefined) x.challenge!.count = goalOf(words.target).count;
    });
  const nothing = ask.answer.trim().length > 0 && !Object.keys(parseChallenge(ask.answer)).length;
  return (
    <>
      <Hero icon={<Target size={20} />} title="The challenge in words" text="ChatGPT writes the text for the reel. Copy the request, send it in the same chat, and paste its answer here." />
      <div className="max-w-xl space-y-5" data-challenge-text>
        <div className="space-y-2 rounded-xl border border-line bg-panel-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon={<Copy size={13} />} onClick={() => void copyPrompt()}>
              Copy the request
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShow(!show)} aria-expanded={show}>
              {show ? "Hide it" : "Show it"}
            </Button>
          </div>
          {show && <pre className="select-text whitespace-pre-wrap text-[11px] leading-relaxed text-muted">{CHALLENGE_PROMPT}</pre>}
        </div>
        <div>
          <textarea
            value={ask.answer}
            onChange={(e) => paste(e.target.value)}
            rows={5}
            aria-label="ChatGPT’s answer"
            placeholder={"Paste the answer here\nDAY: 4\nCHALLENGE: 50 squats non-stop\n…"}
            className="w-full rounded-lg border border-line bg-panel-2 p-3 text-base outline-none placeholder:text-faint focus:border-accent sm:text-sm"
          />
          {nothing && <p className="mt-1 text-xs text-warn">No lines like “CHALLENGE: …” found. Copy the request above, or type the words below.</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map(({ key, label, placeholder }) => (
            <Field key={key} label={label}>
              <TextInput
                aria-label={label}
                value={ch[key]}
                placeholder={placeholder}
                className="h-10 text-base sm:text-sm"
                onChange={(e) =>
                  setChallenge((c) => {
                    c[key] = e.target.value;
                    if (key === "target") c.count = goalOf(e.target.value).count;
                  })
                }
              />
            </Field>
          ))}
          <Field label="Day">
            <NumberInput label="Day" decimals={0} value={ask.day} min={1} max={9999} step={1} onChange={(v) => setAsk((x) => void (x.day = Math.max(1, Math.round(v))))} />
          </Field>
        </div>
        <Field label="Question at the end" hint="empty = none">
          <TextInput aria-label="Question at the end" value={ask.endText} className="h-10 text-base sm:text-sm" onChange={(e) => setAsk((x) => void (x.endText = e.target.value))} />
        </Field>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Counting                                                            */
/* ------------------------------------------------------------------ */

export function StepCount() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const ch = project.ask!.challenge!;
  const found = challengeVideo(project.media, assets);
  return (
    <>
      <Hero icon={<Trophy size={20} />} title="Count it" text={ch.count === "reps" ? "Play your challenge and tap once for every rep. The number runs on the reel." : ch.count === "timer" ? "A clock runs on the reel. It starts where your cut starts." : "Nothing is counted on the reel."} small />
      <div className="space-y-3" data-challenge-count>
        {found ? <Counter key={found.asset.id} asset={found.asset} cut={found.cut} ch={ch} /> : <p className="rounded-xl border border-line bg-panel-2 p-3 text-sm text-muted">Add the video of your challenge first (Clips).</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="How did it end?">
            <Segmented
              className="w-full"
              value={ch.result}
              onChange={(v) => setChallenge((c) => void (c.result = v))}
              options={[
                { value: "pass", label: "Passed" },
                { value: "fail", label: "Failed" },
              ]}
            />
          </Field>
          <Field label="Show on the reel">
            <Segmented
              className="w-full"
              value={ch.count}
              onChange={(v) => setChallenge((c) => void (c.count = v))}
              options={[
                { value: "reps", label: "Reps" },
                { value: "timer", label: "Clock" },
                { value: "none", label: "Nothing" },
              ]}
            />
          </Field>
        </div>
      </div>
    </>
  );
}

const SPEEDS = [1, 1.5, 2] as const;

function Counter({ asset, cut, ch }: { asset: Asset; cut: MediaCut; ch: ChallengeSetup }) {
  const video = useRef<HTMLVideoElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const src = useFileUrl(asset.files.preview ?? asset.files.original);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const D = asset.duration ?? 0;
  const { in: from, out: to } = cut;
  const end = finishOf(ch, cut);
  const taps = ch.taps.filter((t) => t >= from && t <= to);
  const goal = goalOf(ch.target);
  const pct = (t: number) => `${to > from ? ((t - from) / (to - from)) * 100 : 0}%`;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = video.current;
      if (!v) return;
      if (!v.paused && v.currentTime >= to) v.pause();
      const t = Math.min(to, Math.max(from, v.currentTime));
      if (line.current) line.current.style.left = `${to > from ? ((t - from) / (to - from)) * 100 : 0}%`;
      if (clock.current) clock.current.textContent = secs(t - from);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to]);

  const play = () => {
    const v = video.current;
    if (!v) return;
    if (v.currentTime >= to - 0.05 || v.currentTime < from) v.currentTime = from;
    v.playbackRate = speed;
    void v.play().catch(() => {});
  };
  const tap = () => {
    const v = video.current;
    if (!v) return;
    // The first tap starts the video; it isn't a rep.
    if (v.paused) return play();
    const t = Math.round(v.currentTime * 100) / 100;
    setChallenge((c) => {
      // Counting a part again replaces what was tapped there.
      if (c.taps.some((x) => Math.abs(x - t) < 0.12)) return;
      c.taps = [...c.taps, t].sort((a, b) => a - b);
    }, false);
  };
  const seek = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (video.current) video.current.currentTime = from + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (to - from);
  };

  return (
    <div className="space-y-3">
      <div className="relative mx-auto h-[27dvh] max-h-72 overflow-hidden rounded-xl bg-black">
        <video
          ref={video}
          src={src || undefined}
          poster={asset.files.thumb ? fileUrl(asset.files.thumb) : undefined}
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = from)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onClick={() => (playing ? video.current?.pause() : play())}
          className="h-full w-full object-contain"
        />
        {ch.count === "reps" && (
          <span className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/70 px-2.5 py-1 text-xl font-bold tabular-nums text-beat" data-rep-count>
            {taps.length}
            {goal.count === "reps" && goal.n > 0 ? `/${goal.n}` : ""}
          </span>
        )}
        <span ref={clock} className="pointer-events-none absolute right-2 top-2 rounded-lg bg-black/70 px-2 py-1 text-xs tabular-nums text-white" />
      </div>

      <div className="relative h-10 touch-none select-none overflow-hidden rounded-md bg-panel-3" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seek(e); }} onPointerMove={(e) => e.buttons && seek(e)} data-count-strip>
        {asset.files.filmstrip && D > 0 && (
          <div className="absolute inset-y-0 opacity-60" style={{ left: `${(-from / (to - from)) * 100}%`, width: `${(D / (to - from)) * 100}%`, backgroundImage: `url(${fileUrl(asset.files.filmstrip)})`, backgroundSize: "100% 100%" }} />
        )}
        <div className="absolute inset-y-0 border-x-2 border-ok bg-ok/30" style={{ left: pct(end.from), width: `calc(${pct(end.result)} - ${pct(end.from)})` }} data-finish />
        {ch.count === "reps" && taps.map((t) => <i key={t} className="absolute bottom-0 h-4 w-0.5 bg-beat" style={{ left: pct(t) }} />)}
        <span ref={line} className="pointer-events-none absolute inset-y-0 w-0.5 bg-white" />
      </div>

      <div className="flex items-center gap-2 [&>button]:!h-14">
        <Button aria-label={playing ? "Pause" : "Play"} icon={playing ? <Pause size={16} /> : <Play size={16} />} onClick={() => (playing ? video.current?.pause() : play())} />
        {ch.count === "reps" && (
          <button
            type="button"
            // On the way down, not on release: the moment counts.
            onPointerDown={(e) => {
              e.preventDefault();
              tap();
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              if (!e.repeat) tap();
            }}
            className="h-14 flex-1 touch-none select-none rounded-xl bg-accent text-base font-bold text-white active:scale-[0.98] active:bg-accent/80"
            data-tap
          >
            {playing ? "TAP for every rep" : taps.length ? "Go on counting" : "Start, then tap every rep"}
          </button>
        )}
        <Button
          aria-label={`Speed ${speed}×`}
          onClick={() => {
            const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
            setSpeed(next);
            if (video.current) video.current.playbackRate = next;
          }}
        >
          {speed}×
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {ch.count === "reps" && taps.length > 0 && (
          <>
            <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={() => setChallenge((c) => void c.taps.pop())}>
              Take one back
            </Button>
            <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setChallenge((c) => void (c.taps = []))}>
              Count again
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" icon={<Flag size={13} />} onClick={() => setChallenge((c) => void (c.finish = Math.round((video.current?.currentTime ?? from) * 100) / 100))} data-finish-here>
          Last reps start here
        </Button>
        {ch.finish != null && (
          <Button size="sm" variant="ghost" icon={<Check size={13} />} onClick={() => setChallenge((c) => void delete c.finish)}>
            Let the app choose
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        <span className="font-semibold text-ok">Green</span>: the last {(end.result - end.from).toFixed(1)} s play uncut, with your own sound and the song low. Then the result shows.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The reaction                                                        */
/* ------------------------------------------------------------------ */

export function StepReaction() {
  const ask = useEditor((s) => s.project!.ask!);
  return (
    <>
      <Hero
        icon={<MessageCircleReply size={20} />}
        small={!!ask.react}
        title="ChatGPT’s reaction"
        text={`Add the video where you tell ChatGPT “${ask.challenge?.result === "fail" ? "failed" : "done"}” and it answers. It ends the reel, without the song. No video? Tap Next.`}
      />
      <div className="space-y-4" data-ask-react>
        <TalkVideoTool which="react" title="Add the reaction video" hint="Three or four seconds are enough." long={{ over: 7, text: "long for an end: about 4 s is best" }} />
        {ask.react && (
          <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setAsk((x) => void (x.react = null))}>
            End without a reaction
          </Button>
        )}
      </div>
    </>
  );
}
