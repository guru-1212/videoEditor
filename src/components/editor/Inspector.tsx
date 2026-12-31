"use client";
import { StepsLookControls } from "./BeatSteps";
import { endingTime } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { pairOf } from "@/lib/engine/beat-steps-story";
import { LOCAL_MODE } from "@/lib/local/mode";
import { CleanVoice } from "./CleanVoice";
import type { Draft } from "immer";
import { ChevronLeft, ChevronRight, Diamond, Dices, Link2, Link2Off, Lock, RefreshCw, RotateCcw, Trash2, Unlock } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { segmenterState, subscribeSegmenter } from "@/lib/client/segmenter";
import { CUTOUT_BG_IDS, CUTOUT_BGS, cutoutActive, makeCutout } from "@/lib/engine/cutout";
import { CHROMA_PRESETS, makeChroma } from "@/lib/engine/chroma";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { EASING_LABELS } from "@/lib/engine/easing";
import { FONT_FAMILIES } from "@/lib/engine/fonts";
import { formatTime } from "@/lib/engine/formats";
import { removeKeyframe, upsertKeyframe, valueAt, withSpeedOf } from "@/lib/engine/keyframes";
import { CropSoundSection, FollowToggle, TalkMatch } from "./TalkSound";
import { WaterControls } from "./Water";
import { BackControls, BackLooks } from "./BackLight";
import { GlowControls, GlowLooks } from "./BeatGlow";
import { withGlowLook } from "@/lib/engine/beat-glow";
import { TalkLookControls } from "./TalkSteps";
import { BEAT_FX_KINDS, CLIP_EFFECTS, CLIP_EFFECT_IDS, FX_KINDS, TEXT_ANIMATIONS, TEXT_OUT_ANIMATIONS } from "@/lib/engine/labels";
import { ATMOS_KIND_IDS, ATMOS_KINDS, LIGHT_BLENDS, LIGHT_KIND_IDS, LIGHT_KINDS, makeAtmos, makeLight, placeLight, subjectPoint } from "@/lib/engine/lights";
import type { AtmosKind, AtmosSpec, ChromaSpec, CutoutBg, CutoutSpec, LightBlend, LightKind, LightSpec } from "@/lib/engine/types";
import { TRACK_IDS, uid } from "@/lib/engine/project";
import { refitContext } from "@/lib/engine/refit";
import { familyOf, restValue, setProp, type ClipFamily } from "@/lib/engine/clip-settings";
import { shakeLabel, steadyOn } from "@/lib/engine/stabilize";
import { SPEED_EDIT_IDS, SPEED_EDITS, smoothOn, speedEditOf, type SpeedEdit } from "@/lib/engine/speed";
import { LOOKS, LOOK_IDS } from "@/lib/engine/looks";
import { MOTIONS, MOTION_PRESETS } from "@/lib/engine/motion";
import { keepsWhole, styleOf } from "@/lib/engine/styles";
import { localBeats, songPlacements, timelineBeats } from "@/lib/engine/timeline-ops";
import { TRANSITIONS, TRANSITION_TYPES } from "@/lib/engine/transitions";
import { ASPECT_RATIOS, DEFAULT_COLOR, DEFAULT_TRANSFORM, type AnimProp, type Asset, type Clip, type ColorAdjust, type EasingName, type MotionPreset, type MotionSpec, type FxSpec, type Project, type TextAnimation, type TextOutAnimation, type TextSpec } from "@/lib/engine/types";
import { moveText, SURE } from "@/lib/engine/camera-motion";
import { useLookThumbs } from "./look-thumbs";
import { WatermarkFields } from "./WatermarkFields";
import { Badge, Button, cn, Field, IconButton, NumberInput, Progress, Section, Segmented, Select, Slider, TextInput, Tip, Toggle } from "@/components/ui";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { CROP_IDS, CROPS, cropSpec } from "@/lib/engine/crops";

const S = () => useEditor.getState();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const EASINGS = (Object.keys(EASING_LABELS) as EasingName[]).filter((e) => e !== "custom").map((e) => ({ value: e, label: EASING_LABELS[e] }));

/**
 * Every panel here edits a list of clips of one family (see clip-settings.ts): one selected clip is
 * a list of one, so whatever works on one clip works on many. The first clip's values are shown.
 */
type ForClips = { clips: Clip[] };

/** Change all these clips, as one undo step. */
function patch(clips: Clip[], fn: (c: Draft<Clip>) => void) {
  const ids = new Set(clips.map((c) => c.id));
  S().update((d) => {
    for (const c of d.clips) if (ids.has(c.id)) fn(c);
  });
}

/** Replace all these clips by a changed copy, as one undo step. */
export function change(clips: Clip[], fn: (c: Clip) => Clip) {
  const ids = new Set(clips.map((c) => c.id));
  S().setClips((all) => all.map((c) => (ids.has(c.id) ? fn(c) : c)));
}

/** Do these clips have different values? */
const differ = (clips: Clip[], get: (c: Clip) => unknown) => clips.some((c) => get(c) !== get(clips[0]));

/** Slider bound to a clip field with a single undo step per drag. `mixed`: the selected clips have different values now. */
function ClipSlider({ mixed, format, ...props }: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void; defaultValue?: number; disabled?: boolean; mixed?: boolean }) {
  const show = mixed ? (v: number) => `Different · ${format ? format(v) : Math.round(v * 100) / 100}` : format;
  return <Slider {...props} format={show} onStart={() => S().begin()} onEnd={() => S().commit()} />;
}

/** What part of a clip an edit touched, for the edit preview. */
function editParts(c: Clip) {
  return {
    transition: JSON.stringify(c.transitionIn ?? null),
    // A falling ball or water lasts the whole reel: a change of its look shows where the user is looking.
    fx: c.fx?.kind === "beatSteps" || c.fx?.kind === "water" || c.fx?.kind === "beatGlow" ? "" : JSON.stringify(c.fx ?? null),
    text: JSON.stringify(c.text ?? null),
    look: JSON.stringify([c.look, c.color, c.effects, c.crop ?? null]),
    motion: JSON.stringify(c.motion ?? null),
  };
}

/**
 * When the selected clip's transition, effect, text, look or motion changes, replay just that
 * moment in the preview (a cut, an effect hit, or a few seconds around the text).
 */
export function useEditPreview(clip: Clip | null) {
  const parts = clip ? editParts(clip) : null;
  const key = clip ? `${clip.id}|${Object.values(parts!).join("|")}` : "";
  const prev = useRef<{ id: string; parts: ReturnType<typeof editParts> } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = clip && parts ? { id: clip.id, parts } : null;
    if (!clip || !parts || !before || before.id !== clip.id) return;
    const show = S().previewEdit;
    const end = clip.start + clip.duration;
    if (before.parts.transition !== parts.transition) {
      const tr = clip.transitionIn;
      const half = tr ? tr.duration / 2 : 0;
      show({ at: clip.start, before: 1.2 + half, after: 1.2 + half, label: tr && tr.type !== "cut" ? TRANSITIONS[tr.type].label : "Cut", plays: 2 });
    } else if (before.parts.fx !== parts.fx && clip.fx?.kind === "light") {
      // Lights last a while: show the middle of the layer (fully faded in), once.
      show({ at: clip.start, before: 0, after: Math.min(clip.duration, 3), label: clip.label ?? "Light", plays: 1, stopAt: clip.start + Math.min(clip.duration / 2, 1.5) });
    } else if (before.parts.fx !== parts.fx && clip.fx) {
      show({ at: clip.start, before: 1, after: Math.min(clip.duration, 3) + 0.8, label: FX_KINDS[clip.fx.kind].label, plays: 2, stopAt: clip.start + Math.min(0.12, clip.duration / 2) });
    } else if (before.parts.text !== parts.text && clip.text) {
      // A couple of seconds before the text, the text itself, and a couple after.
      show({ at: clip.start, before: 2.5, after: Math.min(clip.duration, 3) + 2.5, label: `“${clip.text.content.split("\n")[0].slice(0, 24)}”`, plays: 1, stopAt: clip.start + Math.min(0.8, clip.duration / 2) });
    } else if (before.parts.look !== parts.look) {
      show({ at: clip.start, before: 0, after: Math.min(clip.duration, 3), label: "Look", plays: 1, stopAt: clip.start + Math.min(clip.duration / 2, 1.5) });
    } else if (before.parts.motion !== parts.motion) {
      show({ at: clip.start, before: 0, after: end - clip.start, label: clip.motion ? MOTIONS[clip.motion.preset].label : "Motion", plays: 2, stopAt: clip.start });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Where a second of the song is on the timeline. */
const songToReel = (p: Project, t: number) => {
  const at = songPlacements(p).find((x) => t + x.offset >= x.lo && t + x.offset <= x.hi);
  return at ? t + at.offset : null;
};

const FAMILY_NAMES: Record<ClipFamily, [one: string, many: string]> = {
  media: ["photo / video", "photos / videos"],
  text: ["text", "texts"],
  fx: ["effect", "effects"],
  blur: ["blur layer", "blur layers"],
  light: ["light", "lights"],
  grade: ["colour layer", "colour layers"],
  sound: ["sound", "sounds"],
  steps: ["falling ball", "falling balls"],
  water: ["water", "waters"],
  glow: ["beat light", "beat lights"],
};

/** The selected clips by family, the biggest group first. */
export function families(clips: Clip[]): [ClipFamily, Clip[]][] {
  const m = new Map<ClipFamily, Clip[]>();
  for (const c of clips) m.set(familyOf(c), [...(m.get(familyOf(c)) ?? []), c]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

type InspectorTabs = { value: ReturnType<typeof S>["inspectorTab"]; label: string }[];
const MEDIA_TABS: InspectorTabs = [
  { value: "clip", label: "Clip" },
  { value: "transform", label: "Transform" },
  { value: "animation", label: "Motion" },
  { value: "effects", label: "Look" },
  { value: "fx", label: "Effects" },
  { value: "transition", label: "Transition" },
];
const TEXT_TABS: InspectorTabs = [
  { value: "clip", label: "Text" },
  { value: "transform", label: "Transform" },
];

export function Inspector() {
  const project = useEditor((s) => s.project)!;
  const selection = useEditor((s) => s.selection);
  const tab = useEditor((s) => s.inspectorTab);
  const [wanted, setWanted] = useState<ClipFamily | null>(null);
  const selected = project.clips.filter((c) => selection.includes(c.id));
  const groups = families(selected);
  const [family, clips] = groups.find(([f]) => f === wanted) ?? groups[0] ?? [null, []];
  useEditPreview(clips[0] ?? null);

  const tabs = family === "media" ? MEDIA_TABS : family === "text" ? TEXT_TABS : [];
  const t = tabs.some((x) => x.value === tab) ? tab : "clip";
  // A panel starts fresh for another selection (open questions, etc.).
  const key = clips.map((c) => c.id).join();
  let body: React.ReactNode;
  if (!clips.length) body = <ProjectPanel project={project} />;
  else if (family === "media")
    body =
      t === "clip" ? <ClipPanel key={key} clips={clips} /> : t === "transform" ? <TransformPanel clips={clips} /> : t === "animation" ? <MotionPanel clips={clips} /> : t === "effects" ? <LookPanel clips={clips} /> : t === "fx" ? <ClipEffectsPanel clips={clips} /> : <TransitionPanel clips={clips} />;
  else if (family === "text") body = t === "transform" ? <TransformPanel clips={clips} /> : <TextPanel clips={clips} />;
  else if (family === "sound") body = <AudioPanel clips={clips} />;
  else body = <FxPanel clips={clips} />;

  const many = selected.length > 1;
  const first = selected[0];
  const title = !first ? "Project" : many ? `${selected.length} clips` : first.type === "media" ? (first.label ?? "Clip") : first.type === "fx" ? "Effect" : first.type === "text" ? "Text" : "Audio";

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-line bg-panel md:h-auto md:w-[320px] md:border-l">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
        {first && (
          <IconButton size="sm" label={first.locked ? `Unlock clip${many ? "s" : ""}` : `Lock clip${many ? "s" : ""} (kept when regenerating)`} onClick={cmd.toggleLock} active={selected.every((c) => c.locked)}>
            {first.locked ? <Lock size={13} /> : <Unlock size={13} />}
          </IconButton>
        )}
        {first && (
          <IconButton size="sm" label="Delete" onClick={() => cmd.deleteSelected()}>
            <Trash2 size={13} />
          </IconButton>
        )}
      </div>
      {many && <GroupPicker groups={groups} family={family!} onPick={setWanted} />}
      {tabs.length > 1 && (
        <div className="flex gap-0.5 border-b border-line px-2 py-1.5">
          {tabs.map((x) => (
            <button
              key={x.value}
              onClick={() => S().set({ inspectorTab: x.value })}
              className={cn("flex-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors", t === x.value ? "bg-panel-3 text-fg" : "text-muted hover:text-fg")}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}

/** Several clips selected: what the settings below change, and a choice when they are of different kinds. */
function GroupPicker({ groups, family, onPick }: { groups: [ClipFamily, Clip[]][]; family: ClipFamily; onPick: (f: ClipFamily) => void }) {
  return (
    <div data-edit-group={family} className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2 text-[11px] text-muted">
      <span>Changes go on:</span>
      {groups.map(([f, list]) => (
        <button
          key={f}
          type="button"
          data-group={f}
          aria-pressed={f === family}
          onClick={() => onPick(f)}
          className={cn("rounded-full border px-2 py-0.5", f === family ? "border-accent bg-accent-soft text-fg" : "border-line text-muted")}
        >
          {list.length} {FAMILY_NAMES[f][list.length > 1 ? 1 : 0]}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Clip timing                                                         */
/* ------------------------------------------------------------------ */

export function TimingFields({ clips }: ForClips) {
  const clip = clips[0];
  const many = clips.length > 1;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {!many && (
          <Field label="Start">
            <NumberInput label="Start" value={clip.start} step={0.05} min={0} suffix="s" onChange={(v) => patch(clips, (c) => void (c.start = r3(v)))} />
          </Field>
        )}
        <Field label={many ? "Length of each" : "Duration"} >
          <NumberInput label="Duration" mixed={differ(clips, (c) => c.duration)} value={clip.duration} step={0.05} min={0.1} suffix="s" onChange={(v) => cmd.setLength(clips.map((c) => c.id), r3(v))} />
        </Field>
      </div>
      {many && <p className="text-[11px] text-faint">Each clip has its own start, so only the length is set together.</p>}
    </>
  );
}

/** The clips whose media passes a test (videos, videos with sound…). */
function useWhere(clips: Clip[], test: (a: Asset) => boolean): Clip[] {
  const assets = useEditor((s) => s.assets);
  return clips.filter((c) => c.assetId && assets[c.assetId] && test(assets[c.assetId]));
}
const isVideo = (a: Asset) => a.kind === "video";
const hasSound = (a: Asset) => a.kind === "video" && !!a.hasAudio;

/** "3 of 5: the others are photos" when a setting only fits some of the selected clips. */
function Only({ n, of, what }: { n: number; of: number; what: string }) {
  if (n === of) return null;
  return (
    <p data-only className="-mt-1 text-[11px] text-faint">
      For {n} of the {of} selected clips ({what}).
    </p>
  );
}

export function FramingSection({ clips }: ForClips) {
  return (
    <Section help="framing" title="Framing">
      <Segmented
        value={differ(clips, (c) => c.fit) ? ("" as Clip["fit"]) : clips[0].fit}
        onChange={(v) => patch(clips, (c) => void (c.fit = v))}
        className="w-full"
        options={[
          { value: "cover", label: "Fill", title: "Crop to fill the frame" },
          { value: "contain", label: "Fit", title: "Show the whole picture with bars" },
          { value: "blur", label: "Blur fill", title: "Whole picture over a blurred copy" },
        ]}
      />
    </Section>
  );
}

export function CropSection({ clips }: ForClips) {
  const assets = useEditor((s) => s.assets);
  const counts = countBy(clips, (c) => c.crop?.id ?? "whole");
  return (
    <Section help="crop" title="Part of the picture">
      <p className="-mt-1 text-[11px] text-faint">A photo used again gets a different part, so it looks like a new shot.</p>
      <div data-crop-choice className="grid grid-cols-3 gap-1.5">
        {[null, ...CROP_IDS].map((id) => {
          const n = counts[id ?? "whole"] ?? 0;
          return (
            <button
              key={id ?? "whole"}
              type="button"
              data-crop={id ?? "whole"}
              onClick={() =>
                patch(clips, (c) => {
                  c.crop = id ? cropSpec(id) : null;
                  const name = (c.assetId ? assets[c.assetId]?.name : undefined) ?? c.label?.split(" · ")[0];
                  if (name) c.label = id ? `${name} · ${CROPS[id].label}` : name;
                })
              }
              className={cn(
                "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                n === clips.length ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
              )}
            >
              <span className="truncate">{id ? CROPS[id].label : "Whole"}</span>
              {id && <AppliedTick n={n} of={clips.length} />}
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function setCleanVoice(clips: Clip[], on: boolean) {
  const ids = new Set(clips.map((c) => c.id));
  S().update((d) => {
    for (const c of d.clips) if (ids.has(c.id)) c.voice = on;
    // A "Simple" reel without a song remembers it for when it is made again.
    if (keepsWhole(d.style) && !d.ask && !d.talk && !d.audioAssetId) d.cleanVoice = d.clips.some((c) => c.type === "media" && c.voice);
  });
}

/** Sound of videos and of clips on the sound rows, together. */
export function VolumeSection({ clips }: ForClips) {
  const assets = useEditor((s) => s.assets);
  const heard = clips.filter((c) => c.type === "audio" || (c.assetId && assets[c.assetId] && hasSound(assets[c.assetId])));
  const videos = heard.filter((c) => c.type === "media");
  // Not for the reel's song: it would be taken for noise.
  const song = useEditor((s) => s.project?.audioAssetId);
  const voices = heard.filter((c) => c.assetId && c.assetId !== song && assets[c.assetId]);
  const over = videos.filter((c) => c.duck != null);
  if (!heard.length) return <p className="text-[11px] text-faint">{clips.length > 1 ? "These clips have no sound." : "This clip has no sound."}</p>;
  const allMuted = heard.every((c) => c.volume < 0.005);
  return (
    <>
      <Only n={heard.length} of={clips.length} what="the others have no sound" />
      <ClipSlider label={videos.length === heard.length ? "Clip volume" : "Volume"} value={heard[0].volume} mixed={differ(heard, (c) => c.volume)} min={0} max={2} step={0.01} format={pct} defaultValue={videos.length === heard.length ? 0 : 1} onChange={(v) => patch(heard, (c) => void (c.volume = r3(v)))} />
      <Button size="sm" data-mute={allMuted ? "on" : "off"} onClick={() => patch(heard, (c) => void (c.volume = allMuted ? 1 : 0))}>
        {allMuted ? "Turn sound on (100%)" : "Mute"}
      </Button>
      {LOCAL_MODE && voices.length > 0 && <CleanVoice ids={[...new Set(voices.map((c) => c.assetId!))]} checked={voices.every((c) => c.voice)} onChange={(v) => setCleanVoice(voices, v)} hint={voices.every((c) => c.volume < 0.005) ? "The sound is off here. Turn it on to hear the voice." : undefined} />}
      {over.length > 0 && <ClipSlider label="Song under this clip" value={over[0].duck!} mixed={differ(over, (c) => c.duck)} min={0} max={1} step={0.01} format={pct} defaultValue={0.28} onChange={(v) => patch(over, (c) => void (c.duck = r3(v)))} />}
    </>
  );
}

export function SpeedSection({ clips }: ForClips) {
  const videos = useWhere(clips, isVideo);
  const first = videos[0];
  const asset = useEditor((s) => (first?.assetId ? s.assets[first.assetId] : undefined));
  if (!first) return null;
  return (
    <>
      <Only n={videos.length} of={clips.length} what="the others are photos" />
      <ClipSlider label="Speed" value={restValue(first, "speed")} mixed={differ(videos, (c) => restValue(c, "speed"))} min={0.25} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} defaultValue={1} onChange={(v) => change(videos, (c) => setProp(c, "speed", v))} />
      {videos.length === 1 && (
        <Field label="Source in" hint={asset?.duration ? `of ${formatTime(asset.duration)}` : undefined}>
          <NumberInput value={first.sourceIn} min={0} max={asset?.duration} step={0.1} suffix="s" onChange={(v) => patch(videos, (c) => void (c.sourceIn = r3(v)))} />
        </Field>
      )}
    </>
  );
}

function ClipPanel({ clips }: ForClips) {
  const clip = clips[0];
  const many = clips.length > 1;
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  const videos = useWhere(clips, isVideo);
  // Water drops and Beat Steps lay their pictures out themselves: there is no other shot or motion to try.
  const rolls = useEditor((s) => !s.project?.water && !s.project?.steps);
  const again = (media: boolean, motion: boolean, transition: boolean) => S().generate({ mode: "clips", clipIds: clips.map((c) => c.id), reroll: { media, motion, transition } });
  return (
    <>
      <Section help="timing" title="Timing">
        <TimingFields clips={clips} />
        {!many && clip.gen && (
          <p className="text-[11px] text-faint">
            Generated · slot {clip.gen.slot + 1}
            {clip.gen.section ? ` · ${clip.gen.section}` : ""}
            {clip.gen.reason ? ` · ${clip.gen.reason}` : ""}
          </p>
        )}
      </Section>
      <FramingSection clips={clips} />
      <CropSection clips={clips} />
      {videos.length > 0 && (
        <Section help="speed" title="Speed & sound">
          <SpeedSection clips={clips} />
          <VolumeSection clips={clips} />
          <p className="text-[11px] text-faint">Fine-tune any speed edit below by keyframing “Speed” in the Transform tab.</p>
        </Section>
      )}
      {videos.length > 0 && <SpeedEdits clips={videos} />}
      {videos.length > 0 && <SteadySection clips={videos} />}
      <CutoutSection clips={clips} />
      <ChromaSection clips={clips} />
      {!many && (
        <Section title="Label">
          <TextInput value={clip.label ?? ""} placeholder={asset?.name} onChange={(e) => patch(clips, (c) => void (c.label = e.target.value || undefined))} />
        </Section>
      )}
      {rolls && (
        <Section title="Regenerate">
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => again(true, false, false)}>
              New shot
            </Button>
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => again(false, true, false)}>
              New motion
            </Button>
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => again(false, false, true)}>
              New transition
            </Button>
            <Button size="sm" icon={<Dices size={13} />} onClick={() => again(true, true, true)}>
              All
            </Button>
          </div>
        </Section>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Transform & keyframes                                               */
/* ------------------------------------------------------------------ */

const PROPS: { prop: AnimProp; label: string; min: number; max: number; step: number; fmt: (v: number) => string; toUi?: (v: number) => number; fromUi?: (v: number) => number; suffix?: string }[] = [
  { prop: "x", label: "Position X", min: -1, max: 1, step: 0.005, fmt: (v) => `${Math.round(v * 100)}%`, toUi: (v) => v * 100, fromUi: (v) => v / 100, suffix: "%" },
  { prop: "y", label: "Position Y", min: -1, max: 1, step: 0.005, fmt: (v) => `${Math.round(v * 100)}%`, toUi: (v) => v * 100, fromUi: (v) => v / 100, suffix: "%" },
  { prop: "scaleX", label: "Scale", min: 0.1, max: 4, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%`, toUi: (v) => v * 100, fromUi: (v) => v / 100, suffix: "%" },
  { prop: "rotation", label: "Rotation", min: -180, max: 180, step: 0.5, fmt: (v) => `${v.toFixed(1)}°`, suffix: "°" },
  { prop: "rotateY", label: "3D rotation", min: -80, max: 80, step: 0.5, fmt: (v) => `${v.toFixed(1)}°`, suffix: "°" },
  { prop: "opacity", label: "Opacity", min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%`, toUi: (v) => v * 100, fromUi: (v) => v / 100, suffix: "%" },
  { prop: "blur", label: "Blur", min: 0, max: 40, step: 0.5, fmt: (v) => `${v.toFixed(1)}px`, suffix: "px" },
];

/** The value sliders (place, size, angle, opacity…), all of them or only some, with keyframes for one clip. */
export function TransformFields({ clips, only, title = "Transform" }: ForClips & { only?: AnimProp[]; title?: string }) {
  const clip = clips[0];
  const many = clips.length > 1;
  const time = useEditor((s) => s.time);
  const selKf = useEditor((s) => s.selectedKeyframe);
  const [uniform, setUniform] = useState(true);
  const lt = r3(time - clip.start);
  // Keyframes belong to a moment, so they are set on one clip at a time, with the playhead on it.
  const inside = !many && lt >= 0 && lt <= clip.duration;
  const videos = useWhere(clips, isVideo);
  let props = [...PROPS];
  if (!uniform) props.splice(3, 0, { ...PROPS[2], prop: "scaleY", label: "Scale Y" });
  if (only) props = props.filter((p) => only.includes(p.prop) || (p.prop === "scaleY" && only.includes("scaleX")));
  else if (videos.length) props.push({ prop: "speed", label: "Speed", min: 0.1, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, suffix: "×" });

  const setValue = (prop: AnimProp, v: number) => {
    const targets: AnimProp[] = prop === "scaleX" && uniform ? ["scaleX", "scaleY"] : [prop];
    change(prop === "speed" ? videos : clips, (c) => targets.reduce((x, p) => setProp(x, p, v, inside ? lt : null), c));
  };
  const shown = (c: Clip, prop: AnimProp) => (inside ? valueAt(c, prop, lt) : restValue(c, prop));

  const toggleKey = (prop: AnimProp) => {
    if (!inside) return S().notify("Move the playhead inside the clip to add keyframes");
    const targets: AnimProp[] = prop === "scaleX" && uniform ? ["scaleX", "scaleY"] : [prop];
    patch(clips, (c) => {
      for (const p of targets) {
        const at = c.keyframes[p]?.find((k) => Math.abs(k.t - lt) < 1 / 60);
        if (at) c.keyframes = removeKeyframe(c.keyframes as Clip["keyframes"], p, at.id) as typeof c.keyframes;
        else c.keyframes = upsertKeyframe(c.keyframes as Clip["keyframes"], p, { t: lt, v: r3(valueAt(clip, p, lt)), easing: "easeInOut" }) as typeof c.keyframes;
      }
      c.motion = null;
    });
  };

  const jumpKey = (prop: AnimProp, dir: 1 | -1) => {
    const list = clip.keyframes[prop] ?? [];
    const k = dir > 0 ? list.find((x) => x.t > lt + 1e-3) : [...list].reverse().find((x) => x.t < lt - 1e-3);
    if (k) {
      S().setTime(clip.start + k.t);
      S().set({ selectedKeyframe: { clipId: clip.id, prop, id: k.id } });
    }
  };

  const selected = selKf && selKf.clipId === clip.id ? clip.keyframes[selKf.prop as AnimProp]?.find((k) => k.id === selKf.id) : undefined;
  const keyAtPlayhead = (prop: AnimProp) => clip.keyframes[prop]?.find((k) => Math.abs(k.t - lt) < 1 / 60);

  return (
    <>
      <Section
        title={title}
        actions={
          <div className="flex items-center gap-1">
            {(!only || only.includes("scaleX")) && <IconButton size="sm" label={uniform ? "Uniform scale (on)" : "Uniform scale (off)"} onClick={() => setUniform(!uniform)} active={uniform}>
              {uniform ? <Link2 size={12} /> : <Link2Off size={12} />}
            </IconButton>}
            <IconButton
              size="sm"
              label={only ? "Reset" : "Reset transform & keyframes"}
              onClick={() =>
                patch(clips, (c) => {
                  if (only) {
                    for (const p of props.map((x) => x.prop)) {
                      if (p === "speed") continue;
                      c.transform[p] = DEFAULT_TRANSFORM[p];
                      if (c.keyframes[p]) {
                        delete c.keyframes[p];
                        c.motion = null;
                      }
                    }
                    if (only.includes("scaleX")) {
                      c.transform.scaleY = 1;
                      delete c.keyframes.scaleY;
                    }
                    return;
                  }
                  c.transform = { ...DEFAULT_TRANSFORM };
                  c.keyframes = {};
                  c.motion = null;
                  c.speed = 1;
                })
              }
            >
              <RotateCcw size={12} />
            </IconButton>
          </div>
        }
      >
        <p className="-mt-1 text-[11px] text-faint">
          {many ? "Changes all the selected clips. A clip that moves keeps its move." : inside ? `Playhead ${formatTime(lt, true)} into clip. ◆ adds a keyframe; once a property has keyframes, edits create keys at the playhead.` : "Move the playhead over this clip to keyframe."}
        </p>
        <div className="space-y-3">
          {props.map((m) => {
            const list = m.prop === "speed" ? videos : clips;
            const v = shown(list[0], m.prop);
            const mixed = many && list.some((c) => Math.abs(shown(c, m.prop) - v) > 1e-3);
            const animated = !many && !!clip.keyframes[m.prop]?.length;
            const at = keyAtPlayhead(m.prop);
            return (
              <div key={m.prop} data-prop={m.prop} data-mixed={mixed ? "yes" : "no"} className="space-y-1">
                <div className="flex items-center gap-1">
                  <span className={cn("flex-1 text-xs", animated ? "text-beat" : "text-muted")}>
                    {m.label}
                    {mixed && <span className="text-faint"> · different</span>}
                  </span>
                  {!many && (
                    <>
                  <IconButton size="sm" label="Previous keyframe" disabled={!animated} onClick={() => jumpKey(m.prop, -1)}>
                    <ChevronLeft size={12} />
                  </IconButton>
                  <Tip label={at ? "Remove keyframe" : "Add keyframe at playhead"}>
                    <button
                      type="button"
                      aria-label={at ? "Remove keyframe" : "Add keyframe at playhead"}
                      onClick={() => toggleKey(m.prop)}
                      className={cn("grid h-6 w-6 place-items-center rounded hover:bg-panel-3", at ? "text-beat" : animated ? "text-beat/50" : "text-faint")}
                    >
                      <Diamond size={11} fill={at ? "currentColor" : "none"} />
                    </button>
                  </Tip>
                  <IconButton size="sm" label="Next keyframe" disabled={!animated} onClick={() => jumpKey(m.prop, 1)}>
                    <ChevronRight size={12} />
                  </IconButton>
                    </>
                  )}
                  <NumberInput
                    className="w-20"
                    label={m.label}
                    mixed={mixed}
                    value={m.toUi ? m.toUi(v) : v}
                    step={m.toUi ? m.step * 100 : m.step}
                    suffix={m.suffix}
                    decimals={1}
                    onChange={(x) => setValue(m.prop, m.fromUi ? m.fromUi(x) : x)}
                  />
                </div>
                <ClipSlider label={undefined as unknown as string} value={v} min={m.min} max={m.max} step={m.step} onChange={(x) => setValue(m.prop, x)} />
              </div>
            );
          })}
        </div>
      </Section>
      {selected && selKf && (
        <Section title={`Keyframe · ${selKf.prop} @ ${selected.t.toFixed(2)}s`}>
          <Field label="Easing into next key">
            <Select
              value={selected.easing}
              options={EASINGS}
              onChange={(e) =>
                patch(clips, (c) => {
                  const k = c.keyframes[selKf.prop as AnimProp]?.find((x) => x.id === selKf.id);
                  if (k) k.easing = e;
                })
              }
            />
          </Field>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              patch(clips, (c) => void (c.keyframes = removeKeyframe(c.keyframes as Clip["keyframes"], selKf.prop as AnimProp, selKf.id) as typeof c.keyframes));
              S().set({ selectedKeyframe: null });
            }}
          >
            Delete keyframe
          </Button>
        </Section>
      )}
    </>
  );
}

function TransformPanel({ clips }: ForClips) {
  return <TransformFields clips={clips} />;
}

/* ------------------------------------------------------------------ */
/* Motion presets                                                      */
/* ------------------------------------------------------------------ */

/** The reference shot's move for a clip made from a reel template (from the project's template copy). */
function refPath(project: Project, clip: Clip): MotionSpec["path"] | undefined {
  const k = clip.gen?.refShot;
  const shot = k != null ? project.style.custom?.camera?.shots[k] : undefined;
  return shot ? { keys: shot.keys, shake: shot.shake, conf: shot.conf, tags: shot.tags } : undefined;
}

/**
 * Clips made from a reel template: which shot of the reference this clip copies, the move found
 * there and how sure it was; a way back to it after picking another motion.
 */
function RefMoveCard({ clip, onUse }: { clip: Clip; onUse: () => void }) {
  const project = useEditor((s) => s.project)!;
  const k = clip.gen?.refShot;
  if (k == null) return null;
  const path = clip.motion?.preset === "copied" ? clip.motion.path : refPath(project, clip);
  const sure = clip.motion?.path?.conf ?? clip.gen?.refSure ?? path?.conf ?? 0;
  const tags = path?.tags ?? [];
  const still = tags.length === 1 && tags[0] === "still";
  const copied = clip.motion?.preset === "copied";
  const pct = `${Math.round(sure * 100)}%`;
  return (
    <Section help="copied-move" title="Camera move from the reference">
      <div data-ref-move={copied ? "copied" : sure < SURE ? "unsure" : still ? "still" : "changed"} className="space-y-1.5 text-[11px]">
        <p className="text-fg">
          Shot {k + 1} of the reel: <b>{tags.length ? moveText(tags) : "not measured"}</b>
        </p>
        <p className={sure < SURE ? "text-amber-400" : "text-muted"}>
          {copied
            ? `Copied onto this clip, fitted so no empty edge shows · sure ${pct}. Change its strength with Intensity below.`
            : sure < SURE
              ? `Not sure about this shot (${pct}): a similar move was picked instead.`
              : still
                ? "The camera was still in this shot, so a gentle move was picked instead."
                : "You picked another motion for this clip."}
        </p>
        {!copied && path && !still && (
          <Button size="sm" variant="outline" className="w-full" data-use-ref-move onClick={onUse}>
            {sure < SURE ? "Use the reference's move anyway" : "Use the reference's move"}
          </Button>
        )}
      </div>
    </Section>
  );
}

export function MotionPanel({ clips }: ForClips) {
  const project = useEditor((s) => s.project)!;
  const clip = clips[0];
  const many = clips.length > 1;
  const nameOf = (c: Clip) => c.motion?.preset ?? (Object.keys(c.keyframes).some((k) => k !== "speed") ? "custom" : "none");
  const counts = countBy(clips, nameOf);
  const moving = clips.filter((c) => c.motion && c.motion.preset !== "none");
  const lead = moving[0]?.motion;
  /** Change each clip's motion (`to` returns null to leave a clip as it is) and rebuild its moves. */
  const setMotion = (to: (c: Clip) => MotionSpec | "none" | null) => {
    const beats = timelineBeats(project).map((b) => b.t);
    change(clips, (c) => {
      const m = to(c);
      if (!m) return c;
      const motion = m === "none" ? null : m;
      return { ...c, motion, keyframes: withSpeedOf(motion ? buildMotionKeyframes(motion, { duration: c.duration, beats: localBeats(beats, c), seed: c.id }) : {}, c.keyframes) };
    });
  };
  const apply = (preset: MotionPreset, intensity?: number) =>
    setMotion((c) => {
      if (preset === "none") return "none";
      const path = preset === "copied" ? (c.motion?.preset === "copied" ? c.motion.path : refPath(project, c)) : undefined;
      if (preset === "copied" && !path) return null;
      return { preset, intensity: intensity ?? c.motion?.intensity ?? 1, easing: c.motion?.easing, focusX: c.motion?.focusX, focusY: c.motion?.focusY, ...(path ? { path } : {}) };
    });
  /** Change one setting of the motions that are there, each keeping its own preset. */
  const tune = (x: Partial<MotionSpec>) => setMotion((c) => (c.motion && c.motion.preset !== "none" ? { ...c.motion, ...x } : null));
  return (
    <>
      {!many && <RefMoveCard clip={clip} onUse={() => apply("copied", clip.motion?.preset === "copied" ? clip.motion.intensity : 1)} />}
      <Section help="motion" title="Motion preset">
        {counts.custom > 0 && <Badge className="bg-beat/15 text-beat">Custom keyframes{many ? ` · ${counts.custom} of ${clips.length}` : ""}</Badge>}
        <div className="grid grid-cols-2 gap-1.5">
          {MOTION_PRESETS.map((m) => (
            <Tip key={m} label={MOTIONS[m].description}>
              <button
                type="button"
                data-motion={m}
                onClick={() => apply(m)}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                  counts[m] === clips.length ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
                )}
              >
                <span className="truncate">{MOTIONS[m].label}</span>
                {m !== "none" && <AppliedTick n={counts[m] ?? 0} of={clips.length} />}
              </button>
            </Tip>
          ))}
        </div>
      </Section>
      {lead && (
        <Section title="Settings">
          <Only n={moving.length} of={clips.length} what="the others have no motion" />
          <ClipSlider label="Intensity" value={lead.intensity} mixed={differ(moving, (c) => c.motion!.intensity)} min={0.1} max={1.5} step={0.05} defaultValue={1} format={pct} onChange={(v) => tune({ intensity: r3(v) })} />
          {moving.some((c) => c.motion!.preset !== "copied") && (
            <Field label="Easing">
              <Select mixed={differ(moving, (c) => c.motion!.easing ?? "easeInOut")} value={lead.easing ?? "easeInOut"} options={EASINGS} onChange={(e) => tune({ easing: e })} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <ClipSlider label="Focus X" value={lead.focusX ?? 0.5} mixed={differ(moving, (c) => c.motion!.focusX ?? 0.5)} min={0} max={1} step={0.01} defaultValue={0.5} format={pct} onChange={(v) => tune({ focusX: r3(v) })} />
            <ClipSlider label="Focus Y" value={lead.focusY ?? 0.5} mixed={differ(moving, (c) => c.motion!.focusY ?? 0.5)} min={0} max={1} step={0.01} defaultValue={0.5} format={pct} onChange={(v) => tune({ focusY: r3(v) })} />
          </div>
          <p className="text-[11px] text-faint">Presets write regular keyframes — tweak them in Transform any time.</p>
        </Section>
      )}
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={clips.map((c) => c.id)} />
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Look, colour, clip effects                                          */
/* ------------------------------------------------------------------ */

const COLOR_FIELDS: { key: keyof ColorAdjust; label: string; min: number; max: number }[] = [
  { key: "brightness", label: "Brightness", min: -1, max: 1 },
  { key: "contrast", label: "Contrast", min: -1, max: 1 },
  { key: "saturation", label: "Saturation", min: -1, max: 1 },
  { key: "temperature", label: "Temperature", min: -1, max: 1 },
  { key: "hue", label: "Hue", min: -180, max: 180 },
  { key: "fade", label: "Fade", min: 0, max: 1 },
  { key: "vignette", label: "Vignette", min: 0, max: 1 },
  { key: "grain", label: "Grain", min: 0, max: 1 },
];

/** Green tick on an option that is already applied; "2/5" when only some of the selected clips have it. */
export function AppliedTick({ n = 1, of = 1, className }: { n?: number; of?: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span
      data-applied={n < of ? `${n}/${of}` : "all"}
      aria-label={n < of ? `Applied to ${n} of ${of}` : "Applied"}
      className={cn("pointer-events-none inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-ok px-1 text-[9px] font-bold leading-none text-black", className)}
    >
      {n < of ? `${n}/${of}` : "✓"}
    </span>
  );
}

/** Count how many of `clips` give each key (e.g. how many selected clips use each motion). */
export function countBy(clips: Clip[], key: (c: Clip) => string | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of clips) {
    const k = key(c);
    if (k) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** "Copy from the left / right clip" buttons: motion, look, colour and effects. */
export function CopyFromNeighbors({ ids }: { ids: string[] }) {
  const project = useEditor((s) => s.project)!;
  const chosen = project.clips.filter((c) => ids.includes(c.id) && c.type === "media");
  const has = (side: -1 | 1) =>
    chosen.some((c) => project.clips.some((o) => o.trackId === c.trackId && o.type === "media" && o.id !== c.id && (side < 0 ? o.start < c.start : o.start > c.start)));
  if (!chosen.length) return null;
  return (
    <div data-copy-from className="space-y-1">
      <p className="text-[11px] text-muted">Copy motion, look and effects from the clip next to {chosen.length > 1 ? "each one" : "this one"}:</p>
      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" icon={<ChevronLeft size={13} />} disabled={!has(-1)} onClick={() => cmd.copyFromNeighbor(-1, chosen.map((c) => c.id))} data-copy-left>
          From left clip
        </Button>
        <Button size="sm" icon={<ChevronRight size={13} />} disabled={!has(1)} onClick={() => cmd.copyFromNeighbor(1, chosen.map((c) => c.id))} data-copy-right>
          From right clip
        </Button>
      </div>
    </div>
  );
}

/** The filters, each shown on `asset` (else on the reel's first photo or video). */
export function LookGrid({ value, onPick, marks, of = 1, asset }: { value: string; onPick: (l: (typeof LOOK_IDS)[number]) => void; marks?: Record<string, number>; of?: number; asset?: Asset }) {
  const first = useEditor((s) => s.project?.media.map((m) => s.assets[m.assetId]).find((a) => a && a.kind !== "audio" && a.files.thumb));
  const thumbs = useLookThumbs(asset?.files.thumb ? asset : first);
  const counts = marks ?? (value && value !== "none" ? { [value]: 1 } : {});
  const gym = LOOK_IDS.filter((l) => LOOKS[l].group === "gym");
  const rest = LOOK_IDS.filter((l) => LOOKS[l].group !== "gym");
  const grid = (ids: typeof LOOK_IDS) => (
    <div className="grid grid-cols-3 gap-1.5">
      {ids.map((l) => (
        <Tip key={l} label={LOOKS[l].description}>
          <button
            type="button"
            data-look={l}
            onClick={() => onPick(l)}
            className={cn("relative overflow-hidden rounded-md border text-[10px] transition-colors", value === l ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-2")}
          >
            {l !== "none" && <AppliedTick n={counts[l] ?? 0} of={of} className="absolute right-0.5 top-0.5" />}
            <div
              data-look-thumb={thumbs[l] ? "own" : "colour"}
              className="h-16 bg-cover bg-center"
              style={{ backgroundImage: thumbs[l] ? `url(${thumbs[l]})` : `linear-gradient(135deg, ${LOOKS[l].swatch[0]}, ${LOOKS[l].swatch[1]})` }}
            />
            <div className="truncate bg-panel-2 px-1 py-0.5 text-muted">{LOOKS[l].label}</div>
          </button>
        </Tip>
      ))}
    </div>
  );
  return (
    <div className="space-y-2" data-look-grid>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-accent-2" data-look-group="gym">
        Gym · HD (sharper detail)
      </p>
      {grid(gym)}
      <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">More filters</p>
      {grid(rest)}
    </div>
  );
}

export function FilterSection({ clips }: ForClips) {
  const asset = useEditor((s) => (clips[0].assetId ? s.assets[clips[0].assetId] : undefined));
  return (
    <Section help="look" title="Look">
      <LookGrid asset={asset} value={differ(clips, (c) => c.look) ? "" : clips[0].look} marks={countBy(clips, (c) => c.look)} of={clips.length} onPick={(l) => patch(clips, (c) => void (c.look = l))} />
    </Section>
  );
}

export function ColourSection({ clips }: ForClips) {
  return (
    <Section
      title="Colour"
      actions={
        <IconButton size="sm" label="Reset colour" onClick={() => patch(clips, (c) => void (c.color = { ...DEFAULT_COLOR }))}>
          <RotateCcw size={12} />
        </IconButton>
      }
    >
      {COLOR_FIELDS.map((f) => (
        <ClipSlider
          key={f.key}
          label={f.label}
          value={clips[0].color[f.key]}
          mixed={differ(clips, (c) => c.color[f.key])}
          min={f.min}
          max={f.max}
          step={f.key === "hue" ? 1 : 0.01}
          defaultValue={0}
          format={(v) => (f.key === "hue" ? `${Math.round(v)}°` : `${Math.round(v * 100)}`)}
          onChange={(v) => patch(clips, (c) => void (c.color[f.key] = r3(v)))}
        />
      ))}
    </Section>
  );
}

function LookPanel({ clips }: ForClips) {
  return (
    <>
      <FilterSection clips={clips} />
      <ColourSection clips={clips} />
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={clips.map((c) => c.id)} />
      </Section>
    </>
  );
}

/** Effects that stay on for the whole clip (shake, glow…). One-beat hits live on the Beat FX row. */
export function ClipEffectsPanel({ clips }: ForClips) {
  return (
    <>
      <Section help="clip-effects-list" title="Effects on the whole clip">
        {CLIP_EFFECT_IDS.map((type) => {
          const on = clips.filter((c) => c.effects.some((e) => e.type === type && e.enabled));
          const amount = (c: Clip) => c.effects.find((e) => e.type === type)?.amount ?? 0;
          return (
            <div key={type} className="space-y-1.5">
              <Toggle
                label={
                  <Tip label={CLIP_EFFECTS[type].description}>
                    <span className="inline-flex items-center gap-1.5">
                      {CLIP_EFFECTS[type].label}
                      <AppliedTick n={on.length} of={clips.length} />
                    </span>
                  </Tip>
                }
                checked={on.length === clips.length}
                onChange={(yes) =>
                  patch(clips, (c) => {
                    const e = c.effects.find((x) => x.type === type);
                    if (e) e.enabled = yes;
                    else if (yes) c.effects.push({ id: uid("fx"), type, enabled: true, amount: 0.6 });
                  })
                }
              />
              {on.length > 0 && (
                <ClipSlider
                  label={`${CLIP_EFFECTS[type].label} amount`}
                  value={amount(on[0])}
                  mixed={differ(on, amount)}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) =>
                    patch(on, (c) => {
                      const e = c.effects.find((x) => x.type === type);
                      if (e) e.amount = r3(v);
                    })
                  }
                />
              )}
            </div>
          );
        })}
        <p data-help="clip-effects" className="text-[11px] text-faint">
          These stay on for the whole clip. For a hit on one beat, use Effects → Beat effects, or tap an orange build-up on the Beats row.
        </p>
      </Section>
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={clips.map((c) => c.id)} />
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Transition                                                          */
/* ------------------------------------------------------------------ */

export function TransitionPanel({ clips }: ForClips) {
  const clip = clips[0];
  const counts = countBy(clips, (c) => c.transitionIn?.type ?? "cut");
  const having = clips.filter((c) => c.transitionIn && c.transitionIn.type !== "cut");
  const tr = having[0]?.transitionIn;
  const type = clip.transitionIn?.type ?? "cut";
  /** Change a setting of the transitions that are there, each keeping its own kind. */
  const tune = (fn: (t: NonNullable<Draft<Clip>["transitionIn"]>, c: Draft<Clip>) => void) => patch(having, (c) => c.transitionIn && fn(c.transitionIn, c));
  const setDuration = (v: number) => tune((t, c) => void (t.duration = r3(Math.min(v, 3, c.duration * 2))));
  const project = useEditor((s) => s.project)!;
  const period = project.analysis?.bpm ? 60 / project.analysis.bpm : 0.5;
  return (
    <>
      <Section help="transition" title={clips.length > 1 ? "Transition into these clips" : "Transition into this clip"}>
        <div className="grid grid-cols-2 gap-1.5">
          {TRANSITION_TYPES.map((t) => (
            <Tip key={t} label={TRANSITIONS[t].description}>
              <button
                type="button"
                data-transition={t}
                onClick={() => cmd.setTransition(t, clips.map((c) => c.id))}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                  counts[t] === clips.length ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
                )}
              >
                <span className="truncate">{TRANSITIONS[t].label}</span>
                {t !== "cut" && <AppliedTick n={counts[t] ?? 0} of={clips.length} />}
              </button>
            </Tip>
          ))}
        </div>
      </Section>
      {tr && (
        <Section title="Settings">
          <Only n={having.length} of={clips.length} what="the others have a plain cut" />
          <ClipSlider
            label="Duration"
            value={tr.duration}
            mixed={differ(having, (c) => c.transitionIn!.duration)}
            min={0.1}
            max={Math.min(3, having[0].duration * 2)}
            step={0.01}
            format={(v) => `${v.toFixed(2)}s · ${(v / period).toFixed(1)} beats`}
            onChange={setDuration}
          />
          <div className="flex gap-1">
            {[0.5, 1, 2].map((b) => (
              <Button key={b} size="sm" variant="outline" className="flex-1" onClick={() => setDuration(b * period)}>
                {b} beat{b === 1 ? "" : "s"}
              </Button>
            ))}
          </div>
          <Field label="Easing">
            <Select mixed={differ(having, (c) => c.transitionIn!.easing)} value={tr.easing} options={EASINGS} onChange={(e) => tune((t) => void (t.easing = e))} />
          </Field>
          <ClipSlider label="Intensity" value={tr.intensity ?? 1} min={0.2} max={1.5} step={0.05} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => tune((t) => void (t.intensity = r3(v)))} />
        </Section>
      )}
      <Section title="Apply">
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" onClick={() => cmd.transitionAll(type)}>
            Use on all cuts
          </Button>
          <Button size="sm" icon={<Dices size={13} />} onClick={() => cmd.randomizeTransitions(true)}>
            Randomize all
          </Button>
          {clips.length > 1 && (
            <Button size="sm" className="col-span-2" icon={<Dices size={13} />} onClick={() => cmd.randomizeTransitions(false)}>
              Randomize the selected clips
            </Button>
          )}
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Text, FX, audio                                                     */
/* ------------------------------------------------------------------ */

function TextPanel({ clips }: ForClips) {
  return (
    <>
      <TextWordsSection clips={clips} />
      <TextStyleSection clips={clips} />
      <FollowSection clips={clips} />
      <TextMotionSection clips={clips} />
      <Section title="Timing">
        <TimingFields clips={clips} />
      </Section>
    </>
  );
}

const setText = (clips: Clip[], fn: (x: NonNullable<Draft<Clip>["text"]>) => void) => patch(clips, (c) => c.text && fn(c.text));

export function TextWordsSection({ clips }: ForClips) {
  const t = clips[0].text!;
  const set = (fn: Parameters<typeof setText>[1]) => setText(clips, fn);
  const mixed = (get: (x: TextSpec) => unknown) => differ(clips, (c) => get(c.text!));
  return (
      <Section title="Text">
        {clips.length > 1 ? (
          <p data-words-each className="-mt-1 text-[11px] text-faint">Each text keeps its own words. Tap one text to change what it says.</p>
        ) : (
        <textarea
          aria-label="Words"
          value={t.content}
          rows={3}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => set((x) => void (x.content = e.target.value))}
          className="w-full resize-none rounded-md border border-line bg-panel-2 p-2 text-sm outline-none focus:border-accent"
        />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Font">
            <Select mixed={mixed((x) => x.font)} value={t.font} options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))} onChange={(v) => set((x) => void (x.font = v))} />
          </Field>
          <Field label="Weight">
            <Select mixed={mixed((x) => x.weight)} value={t.weight} options={[400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))} onChange={(v) => set((x) => void (x.weight = v))} />
          </Field>
        </div>
        <ClipSlider label="Size" value={t.size} mixed={mixed((x) => x.size)} min={0.02} max={0.2} step={0.002} format={(v) => `${Math.round(v * 1000) / 10}%`} onChange={(v) => set((x) => void (x.size = r3(v)))} />
        <ClipSlider label="Letter spacing" value={t.letterSpacing} mixed={mixed((x) => x.letterSpacing)} min={-0.05} max={0.6} step={0.01} defaultValue={0} onChange={(v) => set((x) => void (x.letterSpacing = r3(v)))} />
        <Field label="Align">
          <Segmented size="sm" value={mixed((x) => x.align) ? ("" as "left") : t.align} onChange={(v) => set((x) => void (x.align = v))} options={[{ value: "left", label: "L" }, { value: "center", label: "C" }, { value: "right", label: "R" }]} />
        </Field>
      </Section>
  );
}

export function TextStyleSection({ clips }: ForClips) {
  const t = clips[0].text!;
  const set = (fn: Parameters<typeof setText>[1]) => setText(clips, fn);
  const all = (get: (x: TextSpec) => unknown) => clips.every((c) => !!get(c.text!));
  return (
      <Section title="Text style">
          <Field label="Colour" hint={differ(clips, (c) => c.text!.color) ? "different" : undefined}>
            <input type="color" value={t.color} onChange={(e) => set((x) => void (x.color = e.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
          </Field>
        <Toggle label="UPPERCASE" checked={all((x) => x.uppercase)} onChange={(v) => set((x) => void (x.uppercase = v))} />
        <Toggle label="Shadow" checked={all((x) => x.shadow)} onChange={(v) => set((x) => void (x.shadow = v))} />
        <Toggle label="Neon glow" checked={all((x) => x.glow)} onChange={(v) => set((x) => void (x.glow = v ? "#39ff88" : null))} />
        {t.glow && <ColorField label="Glow colour" value={t.glow} onChange={(v) => set((x) => void (x.glow &&= v))} />}
        <Toggle label="Background box" checked={all((x) => x.background)} onChange={(v) => set((x) => void (x.background = v ? "#000000aa" : null))} />
        <div data-text-behind={t.behind ? "on" : "off"}>
          <Toggle
            label="Behind the person"
            checked={all((x) => x.behind)}
            onChange={(v) => {
              if (v) cmd.personFinder();
              set((x) => {
                if (v) x.behind = true;
                else delete x.behind;
              });
            }}
          />
          {t.behind && <PersonFinderStatus />}
        </div>
      </Section>
  );
}

export function TextMotionSection({ clips }: ForClips) {
  const t = clips[0].text!;
  const set = (fn: Parameters<typeof setText>[1]) => setText(clips, fn);
  return (
      <Section title="Animation">
        <Field label="In">
          <Select<TextAnimation> aria-label="Text entry animation" mixed={differ(clips, (c) => c.text!.animation)} value={t.animation} options={(Object.keys(TEXT_ANIMATIONS) as TextAnimation[]).map((a) => ({ value: a, label: TEXT_ANIMATIONS[a] }))} onChange={(v) => set((x) => void (x.animation = v))} />
        </Field>
        <Field label="Out">
          <Select<TextOutAnimation>
            aria-label="Text exit animation"
            mixed={differ(clips, (c) => c.text!.animationOut ?? "fade")}
            value={t.animationOut ?? "fade"}
            options={(Object.keys(TEXT_OUT_ANIMATIONS) as TextOutAnimation[]).map((a) => ({ value: a, label: TEXT_OUT_ANIMATIONS[a] }))}
            onChange={(v) => set((x) => void (x.animationOut = v))}
          />
        </Field>
      </Section>
  );
}

export function FxPanel({ clips }: ForClips) {
  const clip = clips[0];
  const fx = clip.fx!;
  const mixed = (get: (x: FxSpec) => unknown) => differ(clips, (c) => get(c.fx!));
  const set = (fn: (x: NonNullable<Draft<Clip>["fx"]>) => void) => patch(clips, (c) => c.fx && fn(c.fx));
  if (fx.kind === "light") return <LightPanel clips={clips} />;
  if (fx.kind === "beatSteps")
    return (
      <>
        <Section title="Falling ball">
          <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
          {fx.steps && (
            <StepsLookControls
              look={fx.steps}
              onShow={(m) => {
                const end = clip.start + clip.duration;
                const { song } = fx.steps!;
                const { clips: all, settings } = S().project!;
                const { w, h } = ASPECT_RATIOS[settings.aspectRatio];
                // Two balls meet also in a song without a big moment of its own.
                const meet = pairOf(fx.steps!) ? stepsScene(clip, all, w / h).layout.drop : null;
                const drop = meet ?? (song.drop == null ? null : songToReel(S().project!, song.drop));
                S().setTime(Math.max(0, m === "end" ? end - endingTime(clip.duration) - 1.8 : m === "drop" && drop != null ? drop - (fx.steps!.almost ? 2.6 : 1.6) : clip.start));
                S().setPlaying(true);
              }}
            />
          )}
          <Button
            size="sm"
            onClick={() => {
              S().setPlaying(false);
              S().update((d) => void (d.wizardStep = 1), { history: false });
              S().set({ wizardOpen: true });
            }}
          >
            Another song, part or length
          </Button>
        </Section>
        <Section title="Timing">
          <TimingFields clips={clips} />
        </Section>
      </>
    );
  if (fx.kind === "water")
    return (
      <>
        <Section title="Water drops">
          <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
          {fx.water && <WaterControls look={fx.water} />}
          <div className="flex flex-wrap gap-2">
            {([[3, "Change the photos"], [1, "Another song, part or length"]] as const).map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                onClick={() => {
                  S().setPlaying(false);
                  S().update((d) => void (d.wizardStep = id), { history: false });
                  S().set({ wizardOpen: true });
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </Section>
        <Section title="Timing">
          <TimingFields clips={clips} />
        </Section>
      </>
    );
  if (fx.kind === "beatGlow" && fx.glow) {
    const change = (fn: (l: NonNullable<FxSpec["glow"]>) => void) => set((x) => x.glow && fn(x.glow as NonNullable<FxSpec["glow"]>));
    return (
      <>
        <Section help={fx.glow.back ? "backlight" : "beat-glow"} title={fx.glow.back ? "Backlight" : "Beat Glow"}>
          <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
          {!fx.glow.song.hits.length && <p className="rounded-md bg-panel-2 p-2 text-[11px] text-muted">No beats yet: the light breathes slowly. Add a song and it follows its beats.</p>}
          {fx.glow.back ? (
            <>
              <BackLooks look={fx.glow} onPick={(look) => change((l) => void Object.assign(l, structuredClone(look)))} />
              <BackControls look={fx.glow} change={change} />
            </>
          ) : (
            <>
              <GlowLooks look={fx.glow} onPick={(id) => change((l) => void Object.assign(l, withGlowLook(l, id)))} />
              <GlowControls look={fx.glow} change={change} />
            </>
          )}
          <PersonFinderStatus />
        </Section>
        <Section title="Timing">
          <TimingFields clips={clips} />
        </Section>
      </>
    );
  }
  if (fx.kind === "aiTalk")
    return (
      <>
        <Section title="Talking ball">
          <p className="-mt-1 text-[11px] text-faint">{FX_KINDS.aiTalk.description}</p>
          <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
          <ClipSlider label="Lightning and sparks" value={fx.intensity} mixed={mixed((x) => x.intensity)} min={0} max={1.5} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.intensity = r3(v)))} />
          {fx.talk && <TalkLookControls look={fx.talk} />}
          <TalkMatch />
        </Section>
        <Section title="Timing">
          <TimingFields clips={clips} />
        </Section>
      </>
    );
  return (
    <>
      <Section title={mixed((x) => x.kind) ? "Different effects" : FX_KINDS[fx.kind].label}>
        {!mixed((x) => x.kind) && <p className="-mt-1 text-[11px] text-faint">{FX_KINDS[fx.kind].description}</p>}
        <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
        {fx.kind !== "adjust" && fx.kind !== "blur" && (
          <Field label="Type">
            <Select mixed={mixed((x) => x.kind)} value={fx.kind} options={BEAT_FX_KINDS.map((k) => ({ value: k, label: FX_KINDS[k].label }))} onChange={(v) => set((x) => void (x.kind = v))} />
          </Field>
        )}
        <ClipSlider label={fx.kind === "blur" ? "Strength" : "Intensity"} value={fx.intensity} mixed={mixed((x) => x.intensity)} min={0} max={1.5} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.intensity = r3(v)))} />
        {fx.kind === "blur" && (
          <ClipSlider
            label="Clears over"
            value={clip.fadeOut}
            mixed={differ(clips, (c) => c.fadeOut)}
            min={0}
            max={Math.max(0.1, Math.min(3, clip.duration))}
            step={0.05}
            defaultValue={0.8}
            format={(v) => (v < 0.05 ? "Stops at once" : `${v.toFixed(1)} s`)}
            onChange={(v) => patch(clips, (c) => void (c.fadeOut = r3(v)))}
          />
        )}
        {fx.kind === "buildUp" && (
          <Field label="What grows">
            <Segmented
              size="sm"
              className="w-full"
              value={fx.build ?? "both"}
              onChange={(v) => set((x) => void (x.build = v))}
              options={[
                { value: "both", label: "Shake + zoom" },
                { value: "shake", label: "Shake" },
                { value: "zoom", label: "Zoom in" },
              ]}
            />
          </Field>
        )}
        {(fx.kind === "flash" || fx.kind === "strobe" || fx.kind === "impact") && (
          <Field label="Colour">
            <input type="color" value={fx.color ?? "#ffffff"} onChange={(e) => set((x) => void (x.color = e.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
          </Field>
        )}
        {(fx.kind === "letterbox" || fx.kind === "adjust") && (
          <ClipSlider label="Letterbox bars" value={fx.letterbox ?? 0} min={0} max={1} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set((x) => void (x.letterbox = r3(v)))} />
        )}
      </Section>
      {fx.kind === "adjust" && (
        <Section title="Look (whole reel below this layer)">
          <LookGrid value={fx.look ?? "none"} onPick={(l) => set((x) => void (x.look = l))} />
        </Section>
      )}
      <Section title="Timing">
        <TimingFields clips={clips} />
      </Section>
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Steady a shaky video: Auto (only when it is shaky), On, or Off; the video is checked for shake once. */
export function SteadySection({ clips }: ForClips) {
  const clip = clips[0];
  const many = clips.length > 1;
  const assets = useEditor((s) => s.assets);
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  const job = useEditor((s) => s.steadyJob);
  if (!asset) return null;
  const mode = clip.stabilize ?? "auto";
  const st = asset.stab;
  /** The videos under these clips not checked for shake yet. */
  const unchecked = [...new Set(clips.map((c) => c.assetId!))].filter((id) => assets[id] && !assets[id].stab);
  const checking = !!job && (many || job.name === asset.name);
  const steadied = clips.filter((c) => assets[c.assetId!]?.stab && steadyOn(c.stabilize ?? "auto", assets[c.assetId!].stab!)).length;
  return (
    <Section help="steady" title="Steady shaky video">
      <Segmented
        value={differ(clips, (c) => c.stabilize ?? "auto") ? ("" as typeof mode) : mode}
        className="w-full"
        onChange={(v) => {
          patch(clips, (c) => void (c.stabilize = v));
          if (v !== "off" && unchecked.length) void cmd.steadyVideos(unchecked);
        }}
        options={[
          { value: "auto", label: "Auto" },
          { value: "on", label: "On" },
          { value: "off", label: "Off" },
        ]}
      />
      <div data-steady-state={unchecked.length ? "unchecked" : steadied ? "on" : "off"}>
        {many && !unchecked.length ? (
          <p className="text-[11px] text-faint">
            {steadied} of {clips.length} clips are steadied.
          </p>
        ) : st && !many ? (
          <p className="text-[11px] text-faint">
            {shakeLabel(st.shake)}. {steadyOn(mode, st) ? "It is steadied: a little of the edges is cropped." : mode === "off" ? "Steadying is off." : "Left as it is: Auto steadies only shaky videos. Pick On to steady it anyway."}
            {asset.duration && st.upTo < asset.duration - 0.5 ? ` Only the first ${Math.round(st.upTo)} s were checked.` : ""}
          </p>
        ) : checking ? (
          <div className="space-y-1">
            <Progress value={job.progress} />
            <p className="text-[11px] text-faint">Checking the video for shake… {Math.round(job.progress * 100)}%</p>
          </div>
        ) : (
          <Button size="sm" onClick={() => void cmd.steadyVideos(unchecked)} data-steady-check>
            {unchecked.length > 1 ? `Check these ${unchecked.length} videos for shake` : "Check this video for shake"}
          </Button>
        )}
      </div>
    </Section>
  );
}

/** One-tap slow motion, speed ramps and freezes for video clips (built on their beats). */
export function SpeedEdits({ clips }: ForClips) {
  const project = useEditor((s) => s.project);
  const assets = useEditor((s) => s.assets);
  const [ask, setAsk] = useState(false);
  const edits = clips.map(speedEditOf);
  const current = edits.every((e) => e === edits[0]) ? edits[0] : null;
  const main = clips.filter((c) => c.trackId === TRACK_IDS.main);
  const drop = project ? refitContext(project, assets).drop : null;
  const beforeDrop = drop != null && main.every((c) => c.start < drop - 0.25);
  const smooth = clips.every(smoothOn);
  const many = clips.length > 1;

  const pick = (s: SpeedEdit) => {
    // Slow motion on the main row can also make the clip longer: ask which.
    if (s === "slowmo" && main.length) return setAsk(true);
    setAsk(false);
    cmd.applySpeedEdit(s);
  };
  const lengths = [
    { id: "longer", label: "Make it longer", note: "Same video, shown slower. Later clips move along on the beats.", off: false },
    { id: "keepDrop", label: "Longer, keep the drop", note: beforeDrop ? "The clips before the drop get shorter, so the drop stays put." : "Needs a drop in the song after this clip.", off: !beforeDrop },
    { id: "keep", label: "Keep the length", note: "Shows half as much of the video.", off: false },
  ] as const;

  return (
    <Section help="speed-edits" title={many ? "Speed edits (all selected videos)" : "Speed edits"}>
      <p className="-mt-1 text-[11px] text-faint">Built on the clip’s beats. Tap again to try another; Normal speed removes it.</p>
      <div className="grid grid-cols-2 gap-1.5" data-speed-edits>
        {SPEED_EDIT_IDS.map((s) => (
          <Tip key={s} label={SPEED_EDITS[s].description}>
            <button
              type="button"
              data-speed-edit={s}
              aria-pressed={current === s}
              onClick={() => pick(s)}
              className={cn("rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors", current === s ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}
            >
              {SPEED_EDITS[s].label}
            </button>
          </Tip>
        ))}
      </div>
      {ask && (
        <div className="space-y-1.5 rounded-md border border-accent p-2" data-slow-lengths>
          <p className="text-[11px] text-fg">Slow motion: how should the clip change?</p>
          {lengths.map((l) => (
            <button
              key={l.id}
              type="button"
              data-slow-length={l.id}
              disabled={l.off}
              onClick={() => {
                setAsk(false);
                cmd.applySpeedEdit("slowmo", l.id);
              }}
              className="block w-full rounded-md border border-line bg-panel-2 px-2 py-1.5 text-left hover:border-accent disabled:opacity-40"
            >
              <span className="block text-[11px] font-medium text-fg">{l.label}</span>
              <span className="block text-[10px] text-faint">{l.note}</span>
            </button>
          ))}
        </div>
      )}
      {current === null && !many && <p className="text-[10px] text-faint">This clip has your own speed keyframes.</p>}
      <div data-smooth-slow={smooth ? "on" : "off"}>
        <Toggle label="Smooth slow motion" checked={smooth} onChange={(v) => patch(clips, (c) => void (c.smoothSlow = v))} />
        <p className="text-[10px] text-faint">Makes the in-between frames so slow parts play smoothly instead of stuttering. You see it in the exported video.</p>
      </div>
    </Section>
  );
}

/** Green screen: remove a screen colour so what's below shows through. */
export function ChromaSection({ clips }: ForClips) {
  const keyed = clips.filter((c) => c.chroma);
  // The buttons show what all the clips have; the sliders below change the ones with a green screen.
  const k = keyed[0]?.chroma ?? null;
  const every = keyed.length === clips.length;
  const onMain = keyed.some((c) => c.trackId === "v1");
  const setK = (fn: (s: Draft<ChromaSpec>) => void) => patch(keyed, (x) => x.chroma && fn(x.chroma));
  const pick = (color: string | null) => patch(clips, (x) => void (x.chroma = color ? { ...(x.chroma ?? makeChroma()), color } : null));
  const btn = (on: boolean) => cn("rounded-md border px-2 py-1.5 text-[11px]", on ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg");
  return (
    <Section help="green-screen" title="Green screen">
      <p className="-mt-1 text-[11px] text-faint">Removes the screen colour so the photo or video below shows through.</p>
      <div className="grid grid-cols-4 gap-1.5" data-chroma>
        <button type="button" data-chroma-pick="off" aria-pressed={!k} onClick={() => pick(null)} className={btn(!k)}>
          Off
        </button>
        {CHROMA_PRESETS.map((p) => (
          <button key={p.id} type="button" data-chroma-pick={p.id} aria-pressed={every && keyed.every((c) => c.chroma!.color === p.color)} onClick={() => pick(p.color)} className={btn(every && keyed.every((c) => c.chroma!.color === p.color))}>
            {p.label}
          </button>
        ))}
        <button type="button" data-chroma-pick="custom" aria-pressed={!!k && !CHROMA_PRESETS.some((p) => p.color === k.color)} onClick={() => pick(k?.color && !CHROMA_PRESETS.some((p) => p.color === k.color) ? k.color : "#ff00ff")} className={btn(!!k && !CHROMA_PRESETS.some((p) => p.color === k.color))}>
          Other
        </button>
      </div>
      {k && (
        <>
          <Only n={keyed.length} of={clips.length} what="green screen is on" />
          {!CHROMA_PRESETS.some((p) => p.color === k.color) && <ColorField label="Screen colour" value={k.color} onChange={(v) => setK((s) => void (s.color = v))} />}
          <ClipSlider label="Remove" value={k.amount} mixed={differ(keyed, (c) => c.chroma!.amount)} min={0} max={1} step={0.01} format={pct} defaultValue={0.4} onChange={(v) => setK((s) => void (s.amount = r3(v)))} />
          <ClipSlider label="Soft edge" value={k.soft} mixed={differ(keyed, (c) => c.chroma!.soft)} min={0} max={1} step={0.01} format={pct} defaultValue={0.3} onChange={(v) => setK((s) => void (s.soft = r3(v)))} />
          {onMain && <p className="text-[11px] text-amber-400">Tip: drag this clip to the Overlay row, over another photo or video, so something shows through.</p>}
        </>
      )}
    </Section>
  );
}

/** Motion tracking for a text or sticker: follow something in the video (or move with the photo). */
export function FollowSection({ clips }: ForClips) {
  const clip = clips[0];
  const picking = useEditor((s) => s.picking?.clipId === clip.id);
  const tracking = useEditor((s) => s.tracking !== null);
  if (clips.length > 1)
    return (
      <Section help="follow" title="Follow (motion tracking)">
        <p className="-mt-1 text-[11px] text-faint">Each text follows its own thing, so set this on one text at a time.</p>
      </Section>
    );
  return (
    <Section help="follow" title="Follow (motion tracking)">
      <p className="-mt-1 text-[11px] text-faint">Sticks this to a person or thing in the video, so it moves with it.</p>
      <div className="flex flex-wrap items-center gap-2" data-follow={clip.follow ? "on" : "off"}>
        <Button size="sm" variant={picking ? "secondary" : "primary"} disabled={tracking} onClick={() => (picking ? cmd.cancelPick() : cmd.startFollow(clip.id))} data-follow-start>
          {picking ? "Cancel" : clip.follow ? "Pick again" : "Follow something"}
        </Button>
        {clip.follow && (
          <Button size="sm" variant="ghost" onClick={() => cmd.stopFollow(clip.id)} data-follow-stop>
            Stop following
          </Button>
        )}
        {clip.follow && <span className="text-[11px] text-emerald-400">Following ✓</span>}
      </div>
      {picking && <p className="text-[11px] text-accent">Now tap the thing in the preview.</p>}
    </Section>
  );
}

function useSegmenter() {
  return useSyncExternalStore(subscribeSegmenter, segmenterState, segmenterState);
}

/** Download / ready line for the person finder, with a retry. */
export function PersonFinderStatus() {
  const st = useSegmenter();
  if (st.status === "ready") return <p className="text-[10px] text-emerald-400" data-person-finder="ready">Person finder ready ✓ works offline</p>;
  if (st.status === "loading")
    return (
      <p className="text-[10px] text-muted" data-person-finder="loading">
        Downloading the person finder… {Math.round(st.progress * 100)}% (one time)
      </p>
    );
  if (st.status === "error")
    return (
      <div className="flex items-center justify-between gap-2 text-[10px] text-amber-400" data-person-finder="error">
        <span>Couldn’t download the person finder. Check the internet.</span>
        <Button size="sm" onClick={() => cmd.personFinder()}>
          Try again
        </Button>
      </div>
    );
  return (
    <p className="text-[10px] text-faint" data-person-finder="idle">
      Uses a free person finder: a one-time download of about 10 MB, then it works offline. Your photos never leave the phone.
    </p>
  );
}

/** Person cut-out: background blur/dark/B&W/colour/remove and a glow around the person. */
export function CutoutSection({ clips }: ForClips) {
  const cut = clips.filter((x) => cutoutActive(x.cutout ?? null));
  const c = cut[0]?.cutout ?? clips[0].cutout ?? null;
  const on = cut.length > 0;
  const outlined = cut.filter((x) => x.cutout!.outline);
  const pick = (bg: CutoutBg | null) => {
    if (bg) cmd.personFinder();
    patch(clips, (x) => {
      if (!bg) x.cutout = null;
      else if (x.cutout) x.cutout.bg = bg;
      else x.cutout = makeCutout(bg);
    });
  };
  const setC = (fn: (s: Draft<CutoutSpec>) => void, list = cut) => patch(list, (x) => fn((x.cutout ??= makeCutout("keep"))));
  return (
    <Section help="cutout" title="Person cut-out">
      <p className="-mt-1 text-[11px] text-faint">Finds the person and changes what’s behind them.</p>
      <div className="grid grid-cols-4 gap-1.5" data-cutout-bgs>
        <button
          type="button"
          data-cutout-bg="off"
          aria-pressed={!on}
          onClick={() => pick(null)}
          className={cn("rounded-md border px-1.5 py-1.5 text-[11px]", !on ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}
        >
          Off
        </button>
        {CUTOUT_BG_IDS.map((b) => (
          <Tip key={b} label={CUTOUT_BGS[b].description}>
            <button
              type="button"
              data-cutout-bg={b}
              aria-pressed={cut.length === clips.length && cut.every((x) => x.cutout!.bg === b)}
              onClick={() => pick(b)}
              className={cn("rounded-md border px-1.5 py-1.5 text-[11px]", cut.length === clips.length && cut.every((x) => x.cutout!.bg === b) ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}
            >
              {CUTOUT_BGS[b].label}
            </button>
          </Tip>
        ))}
      </div>
      {on && <Only n={cut.length} of={clips.length} what="cut-out is on" />}
      {c && ["blur", "dark", "bw", "color"].includes(c.bg) && (
        <ClipSlider label="Strength" value={c.amount} mixed={differ(cut, (x) => x.cutout!.amount)} min={0} max={1} step={0.01} format={pct} defaultValue={0.7} onChange={(v) => setC((s) => void (s.amount = r3(v)))} />
      )}
      {c?.bg === "color" && <ColorField label="Background colour" value={c.color} onChange={(v) => setC((s) => void (s.color = v))} />}
      <div className="flex items-end gap-2" data-cutout-outline={outlined.length ? "on" : "off"}>
        <Toggle
          label="Glow around the person"
          checked={outlined.length === clips.length}
          onChange={(v) => {
            if (v) cmd.personFinder();
            setC((s) => void (s.outline = v ? (s.outline ?? "#39d0ff") : null), clips);
          }}
        />
        {outlined.length > 0 && <ColorField label="Glow colour" value={outlined[0].cutout!.outline!} onChange={(v) => setC((s) => void (s.outline = v), outlined)} />}
      </div>
      <PersonFinderStatus />
    </Section>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} className="flex-1">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
    </Field>
  );
}

/** Every setting of a light layer: the light, its atmosphere, fades and timing. */
function LightPanel({ clips }: ForClips) {
  const clip = clips[0];
  const shortest = Math.min(...clips.map((c) => c.duration));
  const fx = clip.fx!;
  const L = fx.light ?? makeLight("none");
  const info = LIGHT_KINDS[L.kind];
  const u = info.uses;
  const A = L.atmos ?? null;
  const mixed = (get: (l: LightSpec) => unknown) => differ(clips, (c) => c.fx?.light && get(c.fx.light));
  const set = (fn: (x: NonNullable<Draft<Clip>["fx"]>) => void) => patch(clips, (c) => c.fx && fn(c.fx));
  const setL = (fn: (l: Draft<LightSpec>) => void) => set((x) => x.light && fn(x.light));
  const setA = (fn: (a: Draft<AtmosSpec>) => void) => setL((l) => l.atmos && fn(l.atmos));
  const aim = () => {
    const p = S().project;
    if (!p) return;
    // Kinds with their own rule (backlight behind the head, rim from the side…), else right on it.
    const spots = new Map<string, { x: number; y: number }>();
    for (const c of clips) {
      const l = c.fx?.light;
      const pt = l && subjectPoint(p, S().assets, c.start + c.duration / 2);
      if (!l || !pt) continue;
      const placed = placeLight(l, pt);
      spots.set(c.id, placed !== l ? { x: placed.x, y: placed.y } : { x: r3(pt.x), y: r3(pt.y) });
    }
    if (!spots.size) return S().notify("No photo under this light to aim at.");
    patch(clips, (c) => {
      const to = spots.get(c.id);
      if (to && c.fx?.light) Object.assign(c.fx.light, to);
    });
  };
  return (
    <div data-light-panel>
      <Section title={clips.length > 1 ? `${clips.length} lights` : (clip.label ?? "Light")}>
        <p className="-mt-1 text-[11px] text-faint">{info.description || "Light and atmosphere over everything below."}</p>
        <Toggle label="On" checked={clips.every((c) => !c.fx!.off)} onChange={(v) => set((x) => void (x.off = !v))} />
        <Field label="Light">
          <Select<LightKind>
            aria-label="Light type"
            mixed={mixed((l) => l.kind)}
            value={L.kind}
            options={LIGHT_KIND_IDS.map((k) => ({ value: k, label: LIGHT_KINDS[k].label }))}
            onChange={(v) =>
              setL((l) => {
                const d = LIGHT_KINDS[v].defaults;
                // A new kind starts from its own look, keeping the place you chose.
                Object.assign(l, { ...d, x: l.x, y: l.y, kind: v });
              })
            }
          />
        </Field>
        {L.kind !== "none" && (
          <>
            <ClipSlider label="Strength" value={fx.intensity} mixed={differ(clips, (c) => c.fx!.intensity)} min={0} max={1.5} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.intensity = r3(v)))} />
            <ClipSlider label="Opacity" value={fx.opacity ?? 1} mixed={differ(clips, (c) => c.fx!.opacity ?? 1)} min={0} max={1} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.opacity = r3(v)))} />
            {(u.color || u.color2) && (
              <div className="flex gap-3">
                {u.color && <ColorField label="Colour" value={L.color} onChange={(v) => setL((l) => void (l.color = v))} />}
                {u.color2 && <ColorField label="Second colour" value={L.color2} onChange={(v) => setL((l) => void (l.color2 = v))} />}
              </div>
            )}
            {u.place && (
              <>
                <ClipSlider label="Light from: left ↔ right" value={L.x} mixed={mixed((l) => l.x)} min={-0.2} max={1.2} step={0.01} format={pct} onChange={(v) => setL((l) => void (l.x = r3(v)))} />
                <ClipSlider label="Light from: top ↕ bottom" value={L.y} mixed={mixed((l) => l.y)} min={-0.2} max={1.2} step={0.01} format={pct} onChange={(v) => setL((l) => void (l.y = r3(v)))} />
                <Button size="sm" onClick={aim}>
                  Aim at the photo’s subject
                </Button>
              </>
            )}
            {u.angle && <ClipSlider label="Direction" value={L.angle} mixed={mixed((l) => l.angle)} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setL((l) => void (l.angle = Math.round(v)))} />}
            {u.size && <ClipSlider label="Size" value={L.size} mixed={mixed((l) => l.size)} min={0.1} max={1.5} step={0.01} defaultValue={LIGHT_KINDS[L.kind].defaults.size} format={pct} onChange={(v) => setL((l) => void (l.size = r3(v)))} />}
            {u.dim && <ClipSlider label="Shadows (darker around)" value={L.dim} mixed={mixed((l) => l.dim)} min={0} max={1} step={0.01} defaultValue={LIGHT_KINDS[L.kind].defaults.dim} format={pct} onChange={(v) => setL((l) => void (l.dim = r3(v)))} />}
            {u.speed && <ClipSlider label="Animation speed" value={L.speed} mixed={mixed((l) => l.speed)} min={0} max={3} step={0.05} defaultValue={LIGHT_KINDS[L.kind].defaults.speed} format={(v) => (v === 0 ? "still" : `${v.toFixed(2)}×`)} onChange={(v) => setL((l) => void (l.speed = r3(v)))} />}
            {u.blend && (
              <Field label="Blend">
                <Select<LightBlend> aria-label="Blend mode" mixed={mixed((l) => l.blend)} value={L.blend} options={(Object.keys(LIGHT_BLENDS) as LightBlend[]).map((b) => ({ value: b, label: LIGHT_BLENDS[b] }))} onChange={(v) => setL((l) => void (l.blend = v))} />
              </Field>
            )}
          </>
        )}
      </Section>
      <Section title="Atmosphere">
        <Field label="Type">
          <Select<AtmosKind>
            aria-label="Atmosphere type"
            mixed={mixed((l) => l.atmos?.kind ?? "none")}
            value={A?.kind ?? "none"}
            options={(["none", ...ATMOS_KIND_IDS] as AtmosKind[]).map((k) => ({ value: k, label: ATMOS_KINDS[k].label }))}
            onChange={(v) => setL((l) => void (l.atmos = v === "none" ? null : makeAtmos(v, l.atmos ? { color: l.atmos.kind === v ? l.atmos.color : ATMOS_KINDS[v].defaults.color } : {})))}
          />
        </Field>
        {A && A.kind !== "none" && (
          <>
            <ClipSlider label="Amount" value={A.amount} mixed={mixed((l) => l.atmos?.amount)} min={0} max={1} step={0.01} defaultValue={ATMOS_KINDS[A.kind].defaults.amount} format={pct} onChange={(v) => setA((a) => void (a.amount = r3(v)))} />
            <ClipSlider label="Speed" value={A.speed} mixed={mixed((l) => l.atmos?.speed)} min={0} max={3} step={0.05} defaultValue={ATMOS_KINDS[A.kind].defaults.speed} format={(v) => (v === 0 ? "still" : `${v.toFixed(2)}×`)} onChange={(v) => setA((a) => void (a.speed = r3(v)))} />
            <ClipSlider label="Direction" value={A.angle} mixed={mixed((l) => l.atmos?.angle)} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setA((a) => void (a.angle = Math.round(v)))} />
            <ClipSlider label="Size" value={A.scale} mixed={mixed((l) => l.atmos?.scale)} min={0.3} max={3} step={0.05} defaultValue={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setA((a) => void (a.scale = r3(v)))} />
            <ColorField label="Colour" value={A.color} onChange={(v) => setA((a) => void (a.color = v))} />
          </>
        )}
      </Section>
      <Section title="Fade">
        <ClipSlider label="Fade in" value={clip.fadeIn} mixed={differ(clips, (c) => c.fadeIn)} min={0} max={Math.max(0.1, Math.min(5, shortest / 2))} step={0.05} defaultValue={0.3} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patch(clips, (c) => void (c.fadeIn = r3(v)))} />
        <ClipSlider label="Fade out" value={clip.fadeOut} mixed={differ(clips, (c) => c.fadeOut)} min={0} max={Math.max(0.1, Math.min(5, shortest / 2))} step={0.05} defaultValue={0.3} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patch(clips, (c) => void (c.fadeOut = r3(v)))} />
      </Section>
      <Section title="Timing">
        <TimingFields clips={clips} />
      </Section>
    </div>
  );
}

export function FadeSection({ clips }: ForClips) {
  const max = Math.max(0.1, Math.min(10, Math.min(...clips.map((c) => c.duration)) / 2));
  return (
    <>
      <ClipSlider label="Fade in" value={clips[0].fadeIn} mixed={differ(clips, (c) => c.fadeIn)} min={0} max={max} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patch(clips, (c) => void (c.fadeIn = r3(v)))} />
      <ClipSlider label="Fade out" value={clips[0].fadeOut} mixed={differ(clips, (c) => c.fadeOut)} min={0} max={max} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patch(clips, (c) => void (c.fadeOut = r3(v)))} />
    </>
  );
}

function AudioPanel({ clips }: ForClips) {
  const clip = clips[0];
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  return (
    <>
      <Section title="Audio">
        {clips.length === 1 && <p className="-mt-1 truncate text-[11px] text-faint">{asset?.name ?? "Missing audio"}</p>}
        <VolumeSection clips={clips} />
        <FollowToggle clips={clips} />
        <FadeSection clips={clips} />
      </Section>
      <Section title="Crop the sound" help="crop-sound">
        <CropSoundSection clips={clips} />
      </Section>
      <Section title="Timing">
        <TimingFields clips={clips} />
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Project                                                             */
/* ------------------------------------------------------------------ */

function ProjectPanel({ project }: { project: Project }) {
  const gen = project.generation;
  const up = (fn: (d: Draft<Project>) => void) => S().update(fn);
  return (
    <>
      <Section title="Project">
        <Field label="Name">
          <TextInput value={project.name} onChange={(e) => up((d) => void (d.name = e.target.value))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Frame rate">
            <Select value={project.settings.fps} options={[30, 60].map((f) => ({ value: f as 30 | 60, label: `${f} fps` }))} onChange={(v) => up((d) => void ((d.settings.fps = v), (d.exportSettings.fps = v)))} />
          </Field>
          <Field label="Background">
            <input type="color" value={project.settings.background} onChange={(e) => up((d) => void (d.settings.background = e.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
          </Field>
        </div>
      </Section>
      <Section help="watermark" title="Your name (watermark)">
        <WatermarkFields />
      </Section>
      <Section help="reel-look" title="Whole-reel look">
        <LookGrid value={project.clips.find((c) => c.trackId === "grade" && c.fx?.kind === "adjust")?.fx?.look ?? "none"} onPick={(l) => cmd.applyGlobalLook(l)} />
      </Section>
      {gen && (
        <Section title="Generation">
          <div className="space-y-1.5 text-xs">
            <Row k="Style" v={styleOf(gen.styleId, project.style.custom).name} />
            <Row k="Seed" v={<span className="font-mono">{gen.seed}</span>} />
            <Row k="Song window" v={`${formatTime(gen.songStart)} – ${formatTime(gen.songEnd)}`} />
            <Row k="Cuts" v={String(gen.cuts)} />
            <Row k="Signature" v={gen.signature.transitions.map((t) => TRANSITIONS[t]?.label).join(", ")} />
          </div>
          <p className="text-[11px] text-faint">The same seed, media and music always produce the same edit — share the seed to reproduce it.</p>
        </Section>
      )}
      <Section title="Tips">
        <ul className="list-disc space-y-1 pl-4 text-[11px] text-muted">
          <li>Select a clip to edit timing, motion, look and transition.</li>
          <li>Lock clips you like (L), then regenerate the rest.</li>
          <li>Click a coloured section above the beats to regenerate just that part.</li>
          <li>Press ? for all keyboard shortcuts.</li>
        </ul>
      </Section>
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="w-24 shrink-0 text-muted">{k}</span>
      <span className="min-w-0 break-words text-fg/90">{v}</span>
    </div>
  );
}
