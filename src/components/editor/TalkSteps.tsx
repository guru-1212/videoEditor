"use client";
/** The steps only an "AI Talk" reel has: the recordings, who talks when, and the look (picture, colours, title). */
import { ArrowDown, ArrowUp, Crop, ImagePlus, Loader2, Mic2, Palette, Pause, Play, Trash2, Undo2, Users } from "lucide-react";
import { type SyntheticEvent, useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { PreviewMedia, wrapCanvas } from "@/lib/client/preview";
import { listenTo, makePicture, whenReady } from "@/lib/client/talk-media";
import { useEditor } from "@/lib/editor/store";
import { cropKept, keptParts, type Range } from "@/lib/engine/talk-fit";
import { setTalkLook, setTalkVoice } from "@/lib/editor/talk-look";
import { generateTalk, looksTogether, markSpeaker, PICTURE_COLORS, speakerAt, TALK_COLORS } from "@/lib/engine/ai-talk";
import { renderFrame } from "@/lib/engine/compositor";
import { ACCEPT, FORMATS, formatTime } from "@/lib/engine/formats";
import { ASPECT_RATIOS, type AiSide, type AiTalkLook, type AiTalkSetup, type AiTalkVoice, type AspectRatio, type Asset } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { DropZone } from "@/components/library/DropZone";
import { Button, cn, Field, IconButton, Segmented, Slider, TextInput, Toggle } from "@/components/ui";
import { CleanVoice } from "./CleanVoice";
import { useFileUrl } from "./SongTools";
import { SoundCutter } from "./SoundCutter";
import { Hero, Uploads } from "./WizardParts";

const S = () => useEditor.getState();
const setTalk = (fn: (t: AiTalkSetup) => void, history = true) =>
  S().update((d) => void (d.talk && fn(d.talk as AiTalkSetup)), history ? undefined : { history: false });
const useTalk = () => useEditor((s) => s.project!.talk!);

/** What is being worked on, kept outside the steps so going back and forth doesn't start it twice. */
export const useTalkBusy = create<{ listening: string[]; picture: boolean; pictureError: string | null }>()(() => ({ listening: [], picture: false, pictureError: null }));

/* ------------------------------------------------------------------ */
/* The recordings                                                      */
/* ------------------------------------------------------------------ */

const other = (w: AiSide): AiSide => (w === "a" ? "b" : "a");

async function addRecordings(files: File[]) {
  const project = S().project?.id;
  const added = await S().upload(files, { addToProject: false, soundOnly: true });
  for (const a of added) {
    if (a.kind !== "audio") {
      S().notify(`${a.name}: this is not a recording.`, "error");
      continue;
    }
    useTalkBusy.setState((s) => ({ listening: [...s.listening, a.name] }));
    try {
      const { voice, sure } = await listenTo(await whenReady(a.id));
      if (S().project?.id !== project) return;
      setTalk((t) => {
        if (t.voices.some((v) => v.assetId === voice.assetId)) return;
        // Several recordings: most likely one AI in each, in turns.
        const before = t.voices[t.voices.length - 1];
        if (before && !sure) {
          if (t.voices.length === 1 && before.who === "both" && !before.parts.some((p) => p.who === "b")) before.who = "a";
          voice.who = before.who === "both" ? "both" : other(before.who);
        }
        t.voices.push(voice);
        t.together = t.voices.length === 2 && t.voices.every((v) => v.who !== "both") && looksTogether(t.voices[0], t.voices[1]);
      });
      await S().refreshAssets([a.id]); // now it may be cleaned
    } catch (e) {
      S().notify(`${a.name}: ${(e as Error).message}`, "error");
    } finally {
      useTalkBusy.setState((s) => ({ listening: s.listening.filter((n) => n !== a.name) }));
    }
  }
}

export function StepVoices() {
  const talk = useTalk();
  const listening = useTalkBusy((s) => s.listening);
  const assets = useEditor((s) => s.assets);
  const two = talk.voices.length === 2 && talk.voices.every((v) => v.who !== "both");
  return (
    <>
      <Hero icon={<Mic2 size={20} />} small={!!talk.voices.length} title="Your AIs talking" text="Add the recording: sound, or a video (only its sound is used). Any language. “Crop” chooses the part that is used." />
      <div className="max-w-2xl space-y-4" data-talk-voices>
        <DropZone
          onFiles={(f) => void addRecordings(f)}
          accept={ACCEPT.music}
          compact={!!talk.voices.length}
          title={talk.voices.length ? "Add another recording" : "Add the recording"}
          hint={talk.voices.length ? undefined : `${FORMATS.audio.label} · ${FORMATS.video.label}. One file with both AIs, or one file per AI.`}
        />
        <Uploads />
        {listening.map((n) => (
          <p key={n} className="flex items-center gap-2 text-sm text-muted">
            <Loader2 size={15} className="animate-spin text-accent-2" /> Listening to {n}…
          </p>
        ))}
        <ul className="space-y-2">
          {talk.voices.map((v, i) => (
            <VoiceRow key={v.assetId} voice={v} asset={assets[v.assetId]} index={i} count={talk.voices.length} />
          ))}
        </ul>
        {LOCAL_MODE && talk.voices.length > 0 && (
          <div className="rounded-xl border border-line bg-panel-2 p-3">
            <CleanVoice ids={talk.voices.map((v) => v.assetId)} checked={!!talk.clean} onChange={setTalkClean} />
          </div>
        )}
        {two && (
          <div className="rounded-xl border border-line bg-panel-2 p-3" data-talk-together>
            <Toggle label="Both files are the same talk (play them together)" checked={talk.together} onChange={(v) => setTalk((t) => void (t.together = v))} />
            <p className="mt-1 text-[11px] text-faint">{talk.together ? "On: they start at the same time." : "Off: the second file starts when the first one ends."}</p>
          </div>
        )}
      </div>
    </>
  );
}

/** For the setup and for the recordings that lie on the timeline already. */
function setTalkClean(on: boolean) {
  S().update((d) => {
    if (!d.talk) return;
    d.talk.clean = on;
    const ids = new Set(d.talk.voices.map((v) => v.assetId));
    for (const c of d.clips) if (c.type === "audio" && c.assetId && ids.has(c.assetId)) c.voice = on;
  });
}

/** A recording's sound, cleaned when that is on and done. Changing over keeps the place and goes on playing. */
function useTalkSound(asset: Asset | undefined) {
  const clean = useEditor((s) => !!s.project?.talk?.clean) && LOCAL_MODE;
  const src = useFileUrl(asset && ((clean && asset.files.voice) || asset.files.original));
  const was = useRef({ t: 0, playing: false });
  return {
    src: src || undefined,
    onTimeUpdate: (e: SyntheticEvent<HTMLAudioElement>) => {
      const el = e.currentTarget;
      if (el.readyState > 1) was.current = { t: el.currentTime, playing: !el.paused };
    },
    onLoadedMetadata: (e: SyntheticEvent<HTMLAudioElement>) => {
      const el = e.currentTarget;
      if (was.current.t < 0.05) return;
      el.currentTime = Math.min(was.current.t, el.duration || Infinity);
      if (was.current.playing) void el.play().catch(() => {});
    },
  };
}

/** Use only [from, to] of a recording. Two files of the same talk are cropped alike, so they stay together. */
function cropRecording(index: number, from: number, to: number) {
  setTalk((t) => {
    for (const v of t.together ? t.voices : [t.voices[index]]) {
      const long = S().assets[v.assetId]?.duration ?? 0;
      const whole = from < 0.05 && to > long - 0.05;
      const keep = cropKept(keptParts(v, long), Math.min(from, long), Math.min(to, long));
      // Opened up to all of it: also what was cut out in between comes back.
      if (whole) delete v.keep;
      else v.keep = keep;
    }
  });
}

function VoiceRow({ voice, asset, index, count }: { voice: AiTalkVoice; asset: Asset | undefined; index: number; count: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const sound = useTalkSound(asset);
  const [playing, setPlaying] = useState(false);
  const [cropping, setCropping] = useState(false);
  const look = useTalk().look;
  const clean = useTalk().clean;
  const kept = keptParts(voice, asset?.duration ?? 0);
  const used = kept.reduce((s, [a, b]) => s + b - a, 0);
  const cropped = used < (asset?.duration ?? 0) - 0.05;
  const move = (by: number) =>
    setTalk((t) => {
      const [x] = t.voices.splice(index, 1);
      t.voices.splice(index + by, 0, x);
    });
  return (
    <li className="space-y-2 rounded-xl border border-line bg-panel-2 p-3" data-talk-voice>
      <audio ref={audio} {...sound} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <div className="flex items-center gap-1">
        <IconButton label={playing ? "Stop listening" : "Listen"} disabled={!sound.src} onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </IconButton>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{asset?.name ?? "This file is gone"}</span>
          <span className="text-xs text-muted" data-talk-used>
            {cropped ? `${formatTime(used)} of ${formatTime(asset?.duration ?? 0)} is used${kept.length > 1 ? `, in ${kept.length} pieces` : ""}` : formatTime(asset?.duration ?? 0)}
          </span>
        </span>
        <Button
          size="sm"
          className="!h-10"
          data-talk-crop
          aria-expanded={cropping}
          disabled={!asset?.duration}
          icon={<Crop size={14} />}
          onClick={() => {
            audio.current?.pause();
            setCropping(!cropping);
          }}
        >
          {cropping ? "Done" : "Crop"}
        </Button>
        {count > 1 && (
          <>
            <IconButton label="Play earlier" disabled={!index} onClick={() => move(-1)}>
              <ArrowUp size={16} />
            </IconButton>
            <IconButton label="Play later" disabled={index === count - 1} onClick={() => move(1)}>
              <ArrowDown size={16} />
            </IconButton>
          </>
        )}
        <IconButton label="Remove this recording" onClick={() => setTalk((t) => void t.voices.splice(index, 1))}>
          <Trash2 size={16} />
        </IconButton>
      </div>
      {cropping && asset && <SoundCutter asset={asset} from={kept[0][0]} to={kept[kept.length - 1][1]} clean={clean} talk={{ voice, look }} onChange={(a, b) => cropRecording(index, a, b)} />}
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted">Who is heard in it?</p>
        <Segmented
          className="w-full [&>button]:h-9"
          value={voice.who}
          onChange={(who) =>
            setTalk((t) => {
              t.voices[index].who = who;
              if (who === "both") t.together = false;
            })
          }
          options={[
            { value: "both", label: "Both AIs" },
            { value: "a", label: "AI 1 (left)" },
            { value: "b", label: "AI 2 (right)" },
          ]}
        />
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Who talks when                                                      */
/* ------------------------------------------------------------------ */

export function StepWhoTalks() {
  const talk = useTalk();
  const mixed = talk.voices.filter((v) => v.who === "both");
  const assets = useEditor((s) => s.assets);
  const [at, setAt] = useState(0);
  const voice = mixed[Math.min(at, mixed.length - 1)];
  const found = mixed.every((v) => v.parts.some((p) => p.who === "b"));
  return (
    <>
      <Hero
        icon={<Users size={20} />}
        small
        title="Who talks when?"
        text={found ? "The two voices were told apart. Play it and check: tap a block to change who talks in it." : "The voices sound alike, so tell the app: play it, and tap the AI’s button each time the other one starts."}
      />
      {mixed.length > 1 && (
        <Segmented className="mb-3 w-full max-w-2xl" value={at} onChange={setAt} options={mixed.map((v, i) => ({ value: i, label: `Recording ${i + 1}` }))} />
      )}
      {voice && assets[voice.assetId] && <SpeakerMarker key={voice.assetId} voice={voice} asset={assets[voice.assetId]} look={talk.look} />}
    </>
  );
}

/** Pixels per second of the strip: the shortest word is still wide enough to tap. */
const PX = 44;

function SpeakerMarker({ voice, asset, look }: { voice: AiTalkVoice; asset: Asset; look: AiTalkLook }) {
  const audio = useRef<HTMLAudioElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const sound = useTalkSound(asset);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<AiSide>(() => speakerAt(voice, 0));
  /** Earlier markings, for "Take back". */
  const [past, setPast] = useState<AiTalkVoice["parts"][]>([]);
  const total = asset.duration ?? 0;
  const color = { a: look.colorA, b: look.colorB };
  const kept = keptParts(voice, total);
  /** What was cropped or cut out: shown darker, it isn't in the reel. */
  const gone = [0, ...kept.flat(), total].reduce<Range[]>((l, x, i, all) => (i % 2 && x - all[i - 1] > 0.05 ? [...l, [all[i - 1], x]] : l), []);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = audio.current;
      const s = strip.current;
      if (!el || !s) return;
      const t = el.currentTime;
      if (!el.paused) s.scrollLeft = t * PX;
      if (clock.current) clock.current.textContent = `${formatTime(t)} / ${formatTime(total)}`;
      setNow(speakerAt(voice, t));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [voice, total]);

  // Starts where the reel does.
  const first = kept[0][0];
  useEffect(() => {
    if (strip.current) strip.current.scrollLeft = first * PX;
  }, [first]);

  const change = (parts: AiTalkVoice["parts"]) => {
    setPast((p) => [...p.slice(-30), voice.parts]);
    setTalkVoice(voice.assetId, (v) => {
      v.parts = parts.map((x) => ({ ...x }));
      v.marked = true;
    });
  };
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };
  return (
    <div className="max-w-2xl space-y-3" data-talk-who>
      <audio ref={audio} {...sound} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <div className="relative">
        {/* The line in the middle is "now"; the strip moves under it. */}
        <div
          ref={strip}
          onScroll={(e) => {
            const el = audio.current;
            if (el?.paused) el.currentTime = Math.min(total, e.currentTarget.scrollLeft / PX);
          }}
          className="overflow-x-auto overscroll-x-contain rounded-xl border border-line bg-panel-2 [scrollbar-width:none]"
          data-talk-strip
        >
          <div className="relative mx-[50%] h-20" style={{ width: Math.max(1, total * PX) }}>
            {voice.parts.map((p, i) => (
              <button
                key={`${i}-${p.s}`}
                type="button"
                aria-label={`${formatTime(p.s)}: AI ${p.who === "a" ? 1 : 2}`}
                data-who={p.who}
                onClick={() => change(voice.parts.map((x, k) => (k === i ? { ...x, who: other(x.who) } : x)))}
                className="absolute h-9 rounded-md text-xs font-bold text-black/80"
                style={{ left: p.s * PX, width: Math.max(10, (p.e - p.s) * PX - 2), top: p.who === "a" ? 2 : 42, background: color[p.who] }}
              >
                {p.e - p.s > 0.6 ? (p.who === "a" ? 1 : 2) : ""}
              </button>
            ))}
            {gone.map(([a, b]) => (
              <span key={a} data-talk-gone className="pointer-events-none absolute inset-y-0 grid place-items-center overflow-hidden bg-black/75 text-[10px] text-faint" style={{ left: a * PX, width: (b - a) * PX }}>
                {b - a > 1.5 ? "cut out" : ""}
              </span>
            ))}
          </div>
        </div>
        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 bg-white" />
      </div>
      <div className="flex items-center gap-2">
        <Button aria-label={playing ? "Pause" : "Play"} className="!h-14 !w-14 shrink-0" icon={playing ? <Pause size={18} /> : <Play size={18} />} onClick={toggle} />
        {(["a", "b"] as const).map((w) => (
          <button
            key={w}
            type="button"
            data-talk-mark={w}
            // On the way down: the moment counts.
            onPointerDown={(e) => {
              e.preventDefault();
              change(markSpeaker(voice.parts, audio.current?.currentTime ?? 0, w));
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              if (!e.repeat) change(markSpeaker(voice.parts, audio.current?.currentTime ?? 0, w));
            }}
            className={cn("h-14 flex-1 touch-none select-none rounded-xl border-2 text-sm font-bold transition-opacity active:scale-[0.98]", now === w ? "text-black" : "text-fg opacity-70")}
            style={{ borderColor: color[w], background: now === w ? color[w] : "transparent" }}
          >
            AI {w === "a" ? "1 (left)" : "2 (right)"} talks now
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span ref={clock} className="tabular-nums" />
        <span className="ml-auto" />
        <Button size="sm" variant="ghost" onClick={() => change(voice.parts.map((p) => ({ ...p, who: other(p.who) })))}>
          Swap all
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Undo2 size={13} />}
          disabled={!past.length}
          onClick={() => {
            const last = past[past.length - 1];
            setPast((p) => p.slice(0, -1));
            setTalkVoice(voice.assetId, (v) => void (v.parts = last.map((x) => ({ ...x }))));
          }}
        >
          Take back
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The look                                                            */
/* ------------------------------------------------------------------ */

/** Asked for while another picture is being made (a photo picked right after changing the shape): made next. */
let nextPicture: (() => void) | null = null;

/** Make the picture for the reel's shape, and put the ball where it belongs on it. */
async function preparePicture(sources: string[], shape: AspectRatio) {
  const project = S().project?.id;
  if (useTalkBusy.getState().picture) {
    nextPicture = () => void (S().project?.id === project && preparePicture(sources, shape));
    return;
  }
  useTalkBusy.setState({ picture: true, pictureError: null });
  try {
    const files = sources.map((id) => S().assets[id]);
    if (files.some((f) => !f)) throw new Error("Your picture is no longer in the library. Pick it again.");
    const { asset, look } = await makePicture(files, shape);
    if (S().project?.id !== project) return;
    useEditor.setState((s) => ({ assets: { ...s.assets, [asset.id]: asset } }));
    setTalk((t) => {
      const mine = sources.length > 0;
      const changed = t.sources.join() !== sources.join();
      Object.assign(t, { picture: asset.id, shape, sources });
      Object.assign(t.look, look);
      if (!changed) return;
      // The template's picture has a ball of its own to hide; the user's picture stays as it is.
      Object.assign(t.look, mine ? { own: null, recolor: false, cover: false } : { own: [...PICTURE_COLORS], recolor: true, cover: true });
    }, false);
  } catch (e) {
    useTalkBusy.setState({ pictureError: (e as Error).message });
  } finally {
    useTalkBusy.setState({ picture: false });
    const next = nextPicture;
    nextPicture = null;
    next?.();
  }
}

async function pickPictures(files: File[]) {
  const added = await S().upload(files.slice(0, 2), { addToProject: false });
  const pictures = added.filter((a) => a.kind === "image");
  if (!pictures.length) return added.length ? S().notify("Pick one or two photos.", "error") : undefined;
  try {
    await Promise.all(pictures.map((a) => whenReady(a.id)));
    await S().refreshAssets(pictures.map((a) => a.id));
    await preparePicture(pictures.map((a) => a.id), S().project!.settings.aspectRatio);
  } catch (e) {
    S().notify((e as Error).message, "error");
  }
}

export function StepTalkLook() {
  const project = useEditor((s) => s.project)!;
  const talk = project.talk!;
  const shape = project.settings.aspectRatio;
  const { picture, pictureError } = useTalkBusy();
  const missing = useEditor((s) => !talk.picture || !s.assets[talk.picture]);
  const todo = missing || talk.shape !== shape;
  useEffect(() => {
    if (todo && !picture && !pictureError) void preparePicture(talk.sources, shape);
  }, [todo, picture, pictureError, talk.sources, shape]);
  return (
    <>
      <Hero icon={<Palette size={20} />} small title="Title, colours and picture" text="The preview shows your own reel. Change what you like: it follows at once." />
      <div className="grid gap-5 sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]" data-talk-look>
        <div className="mx-auto w-fit">
          <TalkPreview />
        </div>
        <div className="space-y-5">
          <Field label="Title" hint="what this video is about">
            <TextInput aria-label="Title" value={talk.title} maxLength={90} placeholder="Will AI take our jobs?" className="h-10 text-base sm:text-sm" onChange={(e) => setTalk((t) => void (t.title = e.target.value))} />
          </Field>
          <Field label="Small line above it" hint="empty = none">
            <TextInput aria-label="Small line above it" value={talk.line} maxLength={32} className="h-10 text-base sm:text-sm" onChange={(e) => setTalk((t) => void (t.line = e.target.value))} />
          </Field>
          <TalkLookControls look={talk.look} />
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Picture</p>
            <DropZone onFiles={(f) => void pickPictures(f)} accept={FORMATS.image.exts.map((e) => `.${e}`).join(",")} compact title={<span className="flex items-center gap-2 text-sm"><ImagePlus size={15} /> Use my own picture</span>} hint="One picture with both AIs, or two (left, then right)." />
            <Uploads />
            {picture && (
              <p className="flex items-center gap-2 text-xs text-muted">
                <Loader2 size={13} className="animate-spin text-accent-2" /> Making the picture…
              </p>
            )}
            {pictureError && (
              <p className="flex items-center gap-2 text-xs text-bad">
                {pictureError}
                <Button size="sm" onClick={() => void preparePicture(talk.sources, shape)}>
                  Try again
                </Button>
              </p>
            )}
            {talk.sources.length > 0 && (
              <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={() => void preparePicture([], shape)}>
                Back to the template’s picture
              </Button>
            )}
          </div>
          <div className="space-y-1">
        <p className="text-xs font-medium text-muted">Shape</p>
            <Segmented
              className="w-full [&>button]:h-9"
              value={shape}
              onChange={(v) =>
                S().update((d) => {
                  d.settings.aspectRatio = v;
                  d.exportSettings.aspectRatio = v;
                })
              }
              options={(
                [
                  ["9:16", "Reel"],
                  ["16:9", "YouTube"],
                  ["1:1", "Square"],
                  ["4:5", "Post"],
                ] as const
              ).map(([value, label]) => ({ value, label }))}
            />
          </div>
        </div>
      </div>
    </>
  );
}

/** Colours and the ball: in the setup, and in the ball's own panel on the timeline. */
export function TalkLookControls({ look }: { look: AiTalkLook }) {
  const start = () => S().begin();
  const end = () => S().commit();
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const COLORS = [
    ["colorA", "AI 1"],
    ["colorBall", "Ball"],
    ["colorB", "AI 2"],
  ] as const;
  return (
    <div className="space-y-4" data-talk-colors>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted">Colours</p>
        <div className="flex flex-wrap gap-2">
          {TALK_COLORS.map((c) => {
            const on = look.colorA === c.a && look.colorB === c.b && look.colorBall === c.ball;
            return (
              <button
                key={c.id}
                type="button"
                title={c.name}
                aria-label={c.name}
                aria-pressed={on}
                data-talk-set={c.id}
                onClick={() => setTalkLook((l) => Object.assign(l, { colorA: c.a, colorB: c.b, colorBall: c.ball }))}
                className={cn("flex h-11 items-center gap-1 rounded-lg border px-2.5", on ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-line-2")}
              >
                {[c.a, c.ball, c.b].map((x, i) => (
                  <i key={i} className="h-5 w-5 rounded-full" style={{ background: x }} />
                ))}
              </button>
            );
          })}
        </div>
        <div className="flex gap-3">
          {COLORS.map(([key, label]) => (
            <Field key={key} label={label} className="flex-1">
              <input
                type="color"
                aria-label={`Colour of ${label}`}
                value={look[key]}
                onChange={(e) => setTalkLook((l) => void (l[key] = e.target.value))}
                className="h-10 w-full cursor-pointer rounded-md border border-line bg-panel-2"
              />
            </Field>
          ))}
        </div>
        <Toggle label="Colour the picture too" checked={look.recolor} onChange={(v) => setTalkLook((l) => void (l.recolor = v))} />
      </div>
      <div className="space-y-2">
        <Slider label="Ball size" value={look.size} min={0.05} max={0.24} step={0.002} format={percent} onStart={start} onEnd={end} onChange={(v) => setTalkLook((l) => void (l.size = Math.round(v * 1000) / 1000))} />
        <Slider label="Ball: left ↔ right" value={look.x} min={0.1} max={0.9} step={0.005} defaultValue={0.5} format={percent} onStart={start} onEnd={end} onChange={(v) => setTalkLook((l) => void (l.x = Math.round(v * 1000) / 1000))} />
        <Slider label="Ball: up ↕ down" value={look.y} min={0.1} max={0.9} step={0.005} format={percent} onStart={start} onEnd={end} onChange={(v) => setTalkLook((l) => void (l.y = Math.round(v * 1000) / 1000))} />
        <Toggle label="Darken the picture behind the ball" checked={look.cover} onChange={(v) => setTalkLook((l) => void (l.cover = v))} />
      </div>
    </div>
  );
}

/** The reel as it will be, moving without sound: starts where someone talks. */
function TalkPreview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const width = w > h ? 300 : Math.round((330 * w) / h);
  const height = Math.round((width * h) / w);
  const media = useRef<PreviewMedia | null>(null);
  useEffect(() => {
    const m = (media.current = new PreviewMedia());
    void document.fonts?.load('900 40px "Montserrat"');
    void document.fonts?.load('700 40px "Montserrat"');
    return () => m.dispose();
  }, []);
  const { talk, tracks, settings, clips } = project;
  const scene = useMemo(() => {
    try {
      const made = generateTalk({ ...S().project!, talk, tracks, settings, clips: clips.filter((c) => c.type === "audio") }, assets, { seed: "preview", mode: "full", fresh: true });
      return { tracks, settings, clips: made.clips, length: Math.max(1, made.generation.songEnd) };
    } catch {
      return null; // the picture is still being made
    }
  }, [talk, tracks, settings, clips, assets]);
  const show = useRef(scene);
  useEffect(() => {
    show.current = scene;
  }, [scene]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const target = wrapCanvas(el);
    const t0 = performance.now();
    let raf = 0;
    let shown = 0;
    const draw = (at: number) => {
      raf = requestAnimationFrame(draw);
      const s = show.current;
      const m = media.current;
      // 30 pictures a second are enough here, and leave the phone cool.
      if (!s || !m || at - shown < 30) return;
      shown = at;
      m.configure({ assets: S().assets });
      renderFrame(target, s, ((at - t0) / 1000 + 0.5) % s.length, m.env(el.width, el.height));
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [width, height]);
  return (
    <div className="relative overflow-hidden rounded-xl bg-black ring-1 ring-line" style={{ width, height }}>
      <canvas ref={canvas} className="h-full w-full" data-talk-preview={scene ? "on" : "off"} />
      {!scene && <Loader2 size={22} className="absolute inset-0 m-auto animate-spin text-accent-2" />}
    </div>
  );
}
