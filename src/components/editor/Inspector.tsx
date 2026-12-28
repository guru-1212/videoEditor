"use client";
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
import { BEAT_FX_KINDS, CLIP_EFFECTS, CLIP_EFFECT_IDS, FX_KINDS, TEXT_ANIMATIONS, TEXT_OUT_ANIMATIONS } from "@/lib/engine/labels";
import { ATMOS_KIND_IDS, ATMOS_KINDS, LIGHT_BLENDS, LIGHT_KIND_IDS, LIGHT_KINDS, makeAtmos, makeLight, placeLight, subjectPoint } from "@/lib/engine/lights";
import type { AtmosKind, AtmosSpec, ChromaSpec, CutoutBg, CutoutSpec, LightBlend, LightKind, LightSpec } from "@/lib/engine/types";
import { TRACK_IDS } from "@/lib/engine/project";
import { refitContext } from "@/lib/engine/refit";
import { shakeLabel, steadyOn } from "@/lib/engine/stabilize";
import { SPEED_EDIT_IDS, SPEED_EDITS, smoothOn, speedEditOf, type SpeedEdit } from "@/lib/engine/speed";
import { LOOKS, LOOK_IDS } from "@/lib/engine/looks";
import { MOTIONS, MOTION_PRESETS } from "@/lib/engine/motion";
import { styleOf } from "@/lib/engine/styles";
import { localBeats, timelineBeats } from "@/lib/engine/timeline-ops";
import { TRANSITIONS, TRANSITION_TYPES } from "@/lib/engine/transitions";
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, type AnimProp, type Clip, type ColorAdjust, type EasingName, type MotionPreset, type MotionSpec, type Project, type TextAnimation, type TextOutAnimation } from "@/lib/engine/types";
import { moveText, SURE } from "@/lib/engine/camera-motion";
import { WatermarkFields } from "./WatermarkFields";
import { Badge, Button, cn, Field, IconButton, NumberInput, Progress, Section, Segmented, Select, Slider, TextInput, Tip, Toggle } from "@/components/ui";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { CROP_IDS, CROPS, cropSpec } from "@/lib/engine/crops";

const S = () => useEditor.getState();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const EASINGS = (Object.keys(EASING_LABELS) as EasingName[]).filter((e) => e !== "custom").map((e) => ({ value: e, label: EASING_LABELS[e] }));

function patchClip(id: string, fn: (c: Draft<Clip>) => void) {
  S().update((d) => {
    const c = d.clips.find((x) => x.id === id);
    if (c) fn(c);
  });
}

/** Slider bound to a clip field with a single undo step per drag. */
function ClipSlider(props: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void; defaultValue?: number; disabled?: boolean }) {
  return <Slider {...props} onStart={() => S().begin()} onEnd={() => S().commit()} />;
}

/** What part of a clip an edit touched, for the edit preview. */
function editParts(c: Clip) {
  return {
    transition: JSON.stringify(c.transitionIn ?? null),
    fx: JSON.stringify(c.fx ?? null),
    text: JSON.stringify(c.text ?? null),
    look: JSON.stringify([c.look, c.color, c.effects, c.crop ?? null]),
    motion: JSON.stringify(c.motion ?? null),
  };
}

/**
 * When the selected clip's transition, effect, text, look or motion changes, replay just that
 * moment in the preview (a cut, an effect hit, or a few seconds around the text).
 */
function useEditPreview(clip: Clip | null) {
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

export function Inspector() {
  const project = useEditor((s) => s.project)!;
  const selection = useEditor((s) => s.selection);
  const tab = useEditor((s) => s.inspectorTab);
  const clips = project.clips.filter((c) => selection.includes(c.id));
  useEditPreview(clips.length === 1 ? clips[0] : null);

  let body: React.ReactNode;
  let tabs: { value: typeof tab; label: string }[] = [];
  if (!clips.length) body = <ProjectPanel project={project} />;
  else if (clips.length > 1) body = <MultiPanel clips={clips} />;
  else {
    const c = clips[0];
    if (c.type === "media") {
      tabs = [
        { value: "clip", label: "Clip" },
        { value: "transform", label: "Transform" },
        { value: "animation", label: "Motion" },
        { value: "effects", label: "Look" },
        { value: "fx", label: "Effects" },
        { value: "transition", label: "Transition" },
      ];
      const t = tabs.some((x) => x.value === tab) ? tab : "clip";
      body =
        t === "clip" ? <ClipPanel clip={c} /> : t === "transform" ? <TransformPanel clip={c} /> : t === "animation" ? <MotionPanel clip={c} /> : t === "effects" ? <LookPanel clip={c} /> : t === "fx" ? <ClipEffectsPanel clip={c} /> : <TransitionPanel clip={c} />;
    } else if (c.type === "text") {
      tabs = [
        { value: "clip", label: "Text" },
        { value: "transform", label: "Transform" },
      ];
      body = tab === "transform" ? <TransformPanel clip={c} /> : <TextPanel clip={c} />;
    } else if (c.type === "fx") body = <FxPanel clip={c} />;
    else body = <AudioPanel clip={c} />;
  }

  const title = !clips.length ? "Project" : clips.length > 1 ? `${clips.length} clips` : clips[0].type === "media" ? (clips[0].label ?? "Clip") : clips[0].type === "fx" ? "Effect" : clips[0].type === "text" ? "Text" : "Audio";

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-line bg-panel md:h-auto md:w-[320px] md:border-l">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
        {clips.length === 1 && (
          <IconButton size="sm" label={clips[0].locked ? "Unlock clip" : "Lock clip (kept when regenerating)"} onClick={cmd.toggleLock} active={clips[0].locked}>
            {clips[0].locked ? <Lock size={13} /> : <Unlock size={13} />}
          </IconButton>
        )}
        {clips.length > 0 && (
          <IconButton size="sm" label="Delete" onClick={() => cmd.deleteSelected()}>
            <Trash2 size={13} />
          </IconButton>
        )}
      </div>
      {tabs.length > 1 && (
        <div className="flex gap-0.5 border-b border-line px-2 py-1.5">
          {tabs.map((t) => (
            <button
              key={t.value}
              onClick={() => S().set({ inspectorTab: t.value })}
              className={cn(
                "flex-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors",
                (tabs.some((x) => x.value === tab) ? tab : tabs[0].value) === t.value ? "bg-panel-3 text-fg" : "text-muted hover:text-fg",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Clip timing                                                         */
/* ------------------------------------------------------------------ */

function TimingFields({ clip }: { clip: Clip }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Start">
        <NumberInput value={clip.start} step={0.05} min={0} suffix="s" onChange={(v) => patchClip(clip.id, (c) => void (c.start = r3(v)))} />
      </Field>
      <Field label="Duration">
        <NumberInput
          value={clip.duration}
          step={0.05}
          min={0.1}
          suffix="s"
          onChange={(v) =>
            patchClip(clip.id, (c) => {
              const old = c.duration;
              c.duration = r3(v);
              if (c.motion) c.keyframes = withSpeedOf(buildMotionKeyframes(c.motion, { duration: c.duration, seed: c.id }), c.keyframes as Clip["keyframes"], old > 0 ? c.duration / old : 1);
              else if (old > 0) for (const list of Object.values(c.keyframes)) for (const k of list ?? []) k.t = r3((k.t * c.duration) / old);
            })
          }
        />
      </Field>
    </div>
  );
}

function ClipPanel({ clip }: { clip: Clip }) {
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  const isVideo = asset?.kind === "video";
  return (
    <>
      <Section help="timing" title="Timing">
        <TimingFields clip={clip} />
        {clip.gen && (
          <p className="text-[11px] text-faint">
            Generated · slot {clip.gen.slot + 1}
            {clip.gen.section ? ` · ${clip.gen.section}` : ""}
            {clip.gen.reason ? ` · ${clip.gen.reason}` : ""}
          </p>
        )}
      </Section>
      <Section help="framing" title="Framing">
        <Segmented
          value={clip.fit}
          onChange={(v) => patchClip(clip.id, (c) => void (c.fit = v))}
          className="w-full"
          options={[
            { value: "cover", label: "Fill", title: "Crop to fill the frame" },
            { value: "contain", label: "Fit", title: "Show the whole picture with bars" },
            { value: "blur", label: "Blur fill", title: "Whole picture over a blurred copy" },
          ]}
        />
      </Section>
      {clip.type === "media" && (
        <Section help="crop" title="Part of the picture">
          <p className="-mt-1 text-[11px] text-faint">A photo used again gets a different part, so it looks like a new shot.</p>
          <div data-crop-choice className="grid grid-cols-3 gap-1.5">
            {[null, ...CROP_IDS].map((id) => {
              const on = (clip.crop?.id ?? null) === id;
              return (
                <button
                  key={id ?? "whole"}
                  type="button"
                  data-crop={id ?? "whole"}
                  onClick={() =>
                    patchClip(clip.id, (c) => {
                      c.crop = id ? cropSpec(id) : null;
                      const name = asset?.name ?? c.label?.split(" · ")[0];
                      if (name) c.label = id ? `${name} · ${CROPS[id].label}` : name;
                    })
                  }
                  className={cn(
                    "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                    on ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
                  )}
                >
                  <span className="truncate">{id ? CROPS[id].label : "Whole"}</span>
                  {on && id && <AppliedTick />}
                </button>
              );
            })}
          </div>
        </Section>
      )}
      {isVideo && (
        <Section help="speed" title="Speed & sound">
          <ClipSlider label="Speed" value={clip.speed} min={0.25} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} defaultValue={1} onChange={(v) => patchClip(clip.id, (c) => void (c.speed = r3(v)))} />
          <Field label="Source in" hint={asset?.duration ? `of ${formatTime(asset.duration)}` : undefined}>
            <NumberInput value={clip.sourceIn} min={0} max={asset?.duration} step={0.1} suffix="s" onChange={(v) => patchClip(clip.id, (c) => void (c.sourceIn = r3(v)))} />
          </Field>
          {asset?.hasAudio ? (
            <ClipSlider label="Clip volume" value={clip.volume} min={0} max={2} step={0.01} format={(v) => `${Math.round(v * 100)}%`} defaultValue={0} onChange={(v) => patchClip(clip.id, (c) => void (c.volume = r3(v)))} />
          ) : (
            <p className="text-[11px] text-faint">This video has no sound.</p>
          )}
          {asset?.files.voice && <Toggle label="Cleaned voice" checked={!!clip.voice} onChange={(v) => patchClip(clip.id, (c) => void (c.voice = v))} />}
          {clip.duck != null && <ClipSlider label="Song under this clip" value={clip.duck} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} defaultValue={0.28} onChange={(v) => patchClip(clip.id, (c) => void (c.duck = r3(v)))} />}
          <p className="text-[11px] text-faint">Fine-tune any speed edit below by keyframing “Speed” in the Transform tab.</p>
        </Section>
      )}
      {isVideo && <SpeedEdits key={clip.id} clips={[clip]} />}
      {isVideo && <SteadySection key={`s-${clip.id}`} clip={clip} />}
      {(isVideo || asset?.kind === "image") && <CutoutSection clip={clip} />}
      {(isVideo || asset?.kind === "image") && <ChromaSection clip={clip} />}
      <Section title="Label">
        <TextInput value={clip.label ?? ""} placeholder={asset?.name} onChange={(e) => patchClip(clip.id, (c) => void (c.label = e.target.value || undefined))} />
      </Section>
      <Section title="Regenerate">
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => S().generate({ mode: "clips", clipIds: [clip.id], reroll: { media: true, motion: false, transition: false } })}>
            New shot
          </Button>
          <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => S().generate({ mode: "clips", clipIds: [clip.id], reroll: { media: false, motion: true, transition: false } })}>
            New motion
          </Button>
          <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => S().generate({ mode: "clips", clipIds: [clip.id], reroll: { media: false, motion: false, transition: true } })}>
            New transition
          </Button>
          <Button size="sm" icon={<Dices size={13} />} onClick={() => S().generate({ mode: "clips", clipIds: [clip.id], reroll: { media: true, motion: true, transition: true } })}>
            All
          </Button>
        </div>
      </Section>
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

function TransformPanel({ clip }: { clip: Clip }) {
  const time = useEditor((s) => s.time);
  const selKf = useEditor((s) => s.selectedKeyframe);
  const [uniform, setUniform] = useState(true);
  const lt = r3(time - clip.start);
  const inside = lt >= 0 && lt <= clip.duration;
  const isVideo = useEditor((s) => (clip.assetId ? s.assets[clip.assetId]?.kind === "video" : false));
  const props = [...PROPS];
  if (!uniform) props.splice(3, 0, { ...PROPS[2], prop: "scaleY", label: "Scale Y" });
  if (isVideo) props.push({ prop: "speed", label: "Speed", min: 0.1, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, suffix: "×" });

  const setValue = (prop: AnimProp, v: number) =>
    patchClip(clip.id, (c) => {
      const targets: AnimProp[] = prop === "scaleX" && uniform ? ["scaleX", "scaleY"] : [prop];
      for (const p of targets) {
        if (c.keyframes[p]?.length && inside) {
          c.keyframes = upsertKeyframe(c.keyframes as Clip["keyframes"], p, { t: lt, v: r3(v), easing: c.keyframes[p]!.find((k) => Math.abs(k.t - lt) < 0.02)?.easing ?? "easeInOut" }) as typeof c.keyframes;
        } else if (p === "speed") c.speed = r3(v);
        else c.transform[p] = r3(v);
      }
      c.motion = null; // hand-edited: no longer a pure preset
    });

  const toggleKey = (prop: AnimProp) => {
    if (!inside) return S().notify("Move the playhead inside the clip to add keyframes");
    const targets: AnimProp[] = prop === "scaleX" && uniform ? ["scaleX", "scaleY"] : [prop];
    patchClip(clip.id, (c) => {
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
        title="Transform"
        actions={
          <div className="flex items-center gap-1">
            <IconButton size="sm" label={uniform ? "Uniform scale (on)" : "Uniform scale (off)"} onClick={() => setUniform(!uniform)} active={uniform}>
              {uniform ? <Link2 size={12} /> : <Link2Off size={12} />}
            </IconButton>
            <IconButton
              size="sm"
              label="Reset transform & keyframes"
              onClick={() =>
                patchClip(clip.id, (c) => {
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
          {inside ? `Playhead ${formatTime(lt, true)} into clip. ◆ adds a keyframe; once a property has keyframes, edits create keys at the playhead.` : "Move the playhead over this clip to keyframe."}
        </p>
        <div className="space-y-3">
          {props.map((m) => {
            const v = valueAt(clip, m.prop, Math.max(0, Math.min(clip.duration, lt)));
            const animated = !!clip.keyframes[m.prop]?.length;
            const at = keyAtPlayhead(m.prop);
            return (
              <div key={m.prop} className="space-y-1">
                <div className="flex items-center gap-1">
                  <span className={cn("flex-1 text-xs", animated ? "text-beat" : "text-muted")}>{m.label}</span>
                  <IconButton size="sm" label="Previous keyframe" disabled={!animated} onClick={() => jumpKey(m.prop, -1)}>
                    <ChevronLeft size={12} />
                  </IconButton>
                  <Tip label={at ? "Remove keyframe" : "Add keyframe at playhead"}>
                    <button
                      type="button"
                      onClick={() => toggleKey(m.prop)}
                      className={cn("grid h-6 w-6 place-items-center rounded hover:bg-panel-3", at ? "text-beat" : animated ? "text-beat/50" : "text-faint")}
                    >
                      <Diamond size={11} fill={at ? "currentColor" : "none"} />
                    </button>
                  </Tip>
                  <IconButton size="sm" label="Next keyframe" disabled={!animated} onClick={() => jumpKey(m.prop, 1)}>
                    <ChevronRight size={12} />
                  </IconButton>
                  <NumberInput
                    className="w-20"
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
                patchClip(clip.id, (c) => {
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
              patchClip(clip.id, (c) => void (c.keyframes = removeKeyframe(c.keyframes as Clip["keyframes"], selKf.prop as AnimProp, selKf.id) as typeof c.keyframes));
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

function MotionPanel({ clip }: { clip: Clip }) {
  const project = useEditor((s) => s.project)!;
  const intensity = clip.motion?.intensity ?? 1;
  const current = clip.motion?.preset ?? (Object.keys(clip.keyframes).length ? "custom" : "none");
  const apply = (preset: MotionPreset, inten = intensity, easing = clip.motion?.easing) =>
    patchClip(clip.id, (c) => {
      const path = preset === "copied" ? (c.motion?.preset === "copied" ? c.motion.path : refPath(project, c as Clip)) : undefined;
      c.motion = preset === "none" ? null : { preset, intensity: inten, easing, focusX: c.motion?.focusX, focusY: c.motion?.focusY, ...(path ? { path } : {}) };
      c.keyframes = withSpeedOf(preset === "none" ? {} : buildMotionKeyframes(c.motion!, { duration: c.duration, beats: localBeats(timelineBeats(project).map((b) => b.t), c as Clip), seed: c.id }), c.keyframes as Clip["keyframes"]) as typeof c.keyframes;
    });
  return (
    <>
      <RefMoveCard clip={clip} onUse={() => apply("copied", clip.motion?.preset === "copied" ? intensity : 1)} />
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={[clip.id]} />
      </Section>
      <Section help="motion" title="Motion preset">
        {current === "custom" && <Badge className="bg-beat/15 text-beat">Custom keyframes</Badge>}
        <div className="grid grid-cols-2 gap-1.5">
          {MOTION_PRESETS.map((m) => (
            <Tip key={m} label={MOTIONS[m].description}>
              <button
                type="button"
                data-motion={m}
                onClick={() => apply(m)}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                  current === m ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
                )}
              >
                <span className="truncate">{MOTIONS[m].label}</span>
                {current === m && m !== "none" && <AppliedTick />}
              </button>
            </Tip>
          ))}
        </div>
      </Section>
      {clip.motion && (
        <Section title="Settings">
          <ClipSlider label="Intensity" value={intensity} min={0.1} max={1.5} step={0.05} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => apply(clip.motion!.preset, r3(v))} />
          {clip.motion.preset !== "copied" && (
            <Field label="Easing">
              <Select value={clip.motion.easing ?? "easeInOut"} options={EASINGS} onChange={(e) => apply(clip.motion!.preset, intensity, e)} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <ClipSlider
              label="Focus X"
              value={clip.motion.focusX ?? 0.5}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.5}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) =>
                patchClip(clip.id, (c) => {
                  c.motion!.focusX = r3(v);
                  c.keyframes = withSpeedOf(buildMotionKeyframes(c.motion!, { duration: c.duration, seed: c.id }), c.keyframes as Clip["keyframes"]) as typeof c.keyframes;
                })
              }
            />
            <ClipSlider
              label="Focus Y"
              value={clip.motion.focusY ?? 0.5}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.5}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) =>
                patchClip(clip.id, (c) => {
                  c.motion!.focusY = r3(v);
                  c.keyframes = withSpeedOf(buildMotionKeyframes(c.motion!, { duration: c.duration, seed: c.id }), c.keyframes as Clip["keyframes"]) as typeof c.keyframes;
                })
              }
            />
          </div>
          <p className="text-[11px] text-faint">Presets write regular keyframes — tweak them in Transform any time.</p>
        </Section>
      )}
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

export function LookGrid({ value, onPick, marks, of = 1 }: { value: string; onPick: (l: (typeof LOOK_IDS)[number]) => void; marks?: Record<string, number>; of?: number }) {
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
            <div className="h-7" style={{ background: `linear-gradient(135deg, ${LOOKS[l].swatch[0]}, ${LOOKS[l].swatch[1]})` }} />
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

function LookPanel({ clip }: { clip: Clip }) {
  return (
    <>
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={[clip.id]} />
      </Section>
      <Section help="look" title="Look">
        <LookGrid value={clip.look} onPick={(l) => patchClip(clip.id, (c) => void (c.look = l))} />
      </Section>
      <Section
        title="Colour"
        actions={
          <IconButton size="sm" label="Reset colour" onClick={() => patchClip(clip.id, (c) => void (c.color = { ...DEFAULT_COLOR }))}>
            <RotateCcw size={12} />
          </IconButton>
        }
      >
        {COLOR_FIELDS.map((f) => (
          <ClipSlider
            key={f.key}
            label={f.label}
            value={clip.color[f.key]}
            min={f.min}
            max={f.max}
            step={f.key === "hue" ? 1 : 0.01}
            defaultValue={0}
            format={(v) => (f.key === "hue" ? `${Math.round(v)}°` : `${Math.round(v * 100)}`)}
            onChange={(v) => patchClip(clip.id, (c) => void (c.color[f.key] = r3(v)))}
          />
        ))}
      </Section>
    </>
  );
}

/** Effects that stay on for the whole clip (shake, glow…). One-beat hits live on the Beat FX row. */
function ClipEffectsPanel({ clip }: { clip: Clip }) {
  return (
    <>
      <Section title="Copy from a neighbour">
        <CopyFromNeighbors ids={[clip.id]} />
      </Section>
      <Section help="clip-effects-list" title="Effects on the whole clip">
        <p data-help="clip-effects" className="-mt-1 text-[11px] text-faint">
          On for the whole clip, from start to end. For a hit on one beat, use Media &amp; style → Effects → Beat effects, or tap an orange build-up on the Beats row.
        </p>
        {CLIP_EFFECT_IDS.map((type) => {
          const fx = clip.effects.find((e) => e.type === type);
          return (
            <div key={type} className="space-y-1.5">
              <Toggle
                label={
                  <Tip label={CLIP_EFFECTS[type].description}>
                    <span className="inline-flex items-center gap-1.5">
                      {CLIP_EFFECTS[type].label}
                      {fx?.enabled && <AppliedTick />}
                    </span>
                  </Tip>
                }
                checked={!!fx?.enabled}
                onChange={(on) =>
                  patchClip(clip.id, (c) => {
                    const e = c.effects.find((x) => x.type === type);
                    if (e) e.enabled = on;
                    else c.effects.push({ id: `fx_${Date.now().toString(36)}`, type, enabled: true, amount: 0.6 });
                  })
                }
              />
              {fx?.enabled && (
                <ClipSlider
                  label="Amount"
                  value={fx.amount}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) =>
                    patchClip(clip.id, (c) => {
                      const e = c.effects.find((x) => x.type === type);
                      if (e) e.amount = r3(v);
                    })
                  }
                />
              )}
            </div>
          );
        })}
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Transition                                                          */
/* ------------------------------------------------------------------ */

function TransitionPanel({ clip }: { clip: Clip }) {
  const tr = clip.transitionIn;
  const type = tr?.type ?? "cut";
  const project = useEditor((s) => s.project)!;
  const period = project.analysis?.bpm ? 60 / project.analysis.bpm : 0.5;
  return (
    <>
      <Section help="transition" title="Transition into this clip">
        <div className="grid grid-cols-2 gap-1.5">
          {TRANSITION_TYPES.map((t) => (
            <Tip key={t} label={TRANSITIONS[t].description}>
              <button
                type="button"
                data-transition={t}
                onClick={() => cmd.setTransition(t, [clip.id])}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                  type === t ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2 hover:text-fg",
                )}
              >
                <span className="truncate">{TRANSITIONS[t].label}</span>
                {type === t && t !== "cut" && <AppliedTick />}
              </button>
            </Tip>
          ))}
        </div>
      </Section>
      {tr && tr.type !== "cut" && (
        <Section title="Settings">
          <ClipSlider
            label="Duration"
            value={tr.duration}
            min={0.1}
            max={Math.min(3, clip.duration * 2)}
            step={0.01}
            format={(v) => `${v.toFixed(2)}s · ${(v / period).toFixed(1)} beats`}
            onChange={(v) => patchClip(clip.id, (c) => void (c.transitionIn!.duration = r3(v)))}
          />
          <div className="flex gap-1">
            {[0.5, 1, 2].map((b) => (
              <Button key={b} size="sm" variant="outline" className="flex-1" onClick={() => patchClip(clip.id, (c) => void (c.transitionIn!.duration = r3(b * period)))}>
                {b} beat{b === 1 ? "" : "s"}
              </Button>
            ))}
          </div>
          <Field label="Easing">
            <Select value={tr.easing} options={EASINGS} onChange={(e) => patchClip(clip.id, (c) => void (c.transitionIn!.easing = e))} />
          </Field>
          <ClipSlider label="Intensity" value={tr.intensity ?? 1} min={0.2} max={1.5} step={0.05} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patchClip(clip.id, (c) => void (c.transitionIn!.intensity = r3(v)))} />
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
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Text, FX, audio                                                     */
/* ------------------------------------------------------------------ */

function TextPanel({ clip }: { clip: Clip }) {
  const t = clip.text!;
  const set = (fn: (x: NonNullable<Draft<Clip>["text"]>) => void) => patchClip(clip.id, (c) => c.text && fn(c.text));
  return (
    <>
      <Section title="Text">
        <textarea
          value={t.content}
          rows={3}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => set((x) => void (x.content = e.target.value))}
          className="w-full resize-none rounded-md border border-line bg-panel-2 p-2 text-sm outline-none focus:border-accent"
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Font">
            <Select value={t.font} options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))} onChange={(v) => set((x) => void (x.font = v))} />
          </Field>
          <Field label="Weight">
            <Select value={t.weight} options={[400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))} onChange={(v) => set((x) => void (x.weight = v))} />
          </Field>
        </div>
        <ClipSlider label="Size" value={t.size} min={0.02} max={0.2} step={0.002} format={(v) => `${Math.round(v * 1000) / 10}%`} onChange={(v) => set((x) => void (x.size = r3(v)))} />
        <ClipSlider label="Letter spacing" value={t.letterSpacing} min={-0.05} max={0.6} step={0.01} defaultValue={0} onChange={(v) => set((x) => void (x.letterSpacing = r3(v)))} />
        <div className="flex items-center gap-3">
          <Field label="Colour" className="flex-1">
            <input type="color" value={t.color} onChange={(e) => set((x) => void (x.color = e.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
          </Field>
          <Field label="Align" className="flex-1">
            <Segmented size="sm" value={t.align} onChange={(v) => set((x) => void (x.align = v))} options={[{ value: "left", label: "L" }, { value: "center", label: "C" }, { value: "right", label: "R" }]} />
          </Field>
        </div>
        <Toggle label="UPPERCASE" checked={t.uppercase} onChange={(v) => set((x) => void (x.uppercase = v))} />
        <Toggle label="Shadow" checked={t.shadow} onChange={(v) => set((x) => void (x.shadow = v))} />
        <Toggle label="Neon glow" checked={!!t.glow} onChange={(v) => set((x) => void (x.glow = v ? "#39ff88" : null))} />
        {t.glow && <ColorField label="Glow colour" value={t.glow} onChange={(v) => set((x) => void (x.glow = v))} />}
        <Toggle label="Background box" checked={!!t.background} onChange={(v) => set((x) => void (x.background = v ? "#000000aa" : null))} />
        <div data-text-behind={t.behind ? "on" : "off"}>
          <Toggle
            label="Behind the person"
            checked={!!t.behind}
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
      <FollowSection clip={clip} />
      <Section title="Animation">
        <Field label="In">
          <Select<TextAnimation> aria-label="Text entry animation" value={t.animation} options={(Object.keys(TEXT_ANIMATIONS) as TextAnimation[]).map((a) => ({ value: a, label: TEXT_ANIMATIONS[a] }))} onChange={(v) => set((x) => void (x.animation = v))} />
        </Field>
        <Field label="Out">
          <Select<TextOutAnimation>
            aria-label="Text exit animation"
            value={t.animationOut ?? "fade"}
            options={(Object.keys(TEXT_OUT_ANIMATIONS) as TextOutAnimation[]).map((a) => ({ value: a, label: TEXT_OUT_ANIMATIONS[a] }))}
            onChange={(v) => set((x) => void (x.animationOut = v))}
          />
        </Field>
      </Section>
      <Section title="Timing">
        <TimingFields clip={clip} />
      </Section>
    </>
  );
}

function FxPanel({ clip }: { clip: Clip }) {
  const fx = clip.fx!;
  const set = (fn: (x: NonNullable<Draft<Clip>["fx"]>) => void) => patchClip(clip.id, (c) => c.fx && fn(c.fx));
  if (fx.kind === "light") return <LightPanel clip={clip} />;
  return (
    <>
      <Section title={FX_KINDS[fx.kind].label}>
        <p className="-mt-1 text-[11px] text-faint">{FX_KINDS[fx.kind].description}</p>
        <Toggle label="On" checked={!fx.off} onChange={(v) => set((x) => void (x.off = !v))} />
        {fx.kind !== "adjust" && fx.kind !== "blur" && (
          <Field label="Type">
            <Select value={fx.kind} options={BEAT_FX_KINDS.map((k) => ({ value: k, label: FX_KINDS[k].label }))} onChange={(v) => set((x) => void (x.kind = v))} />
          </Field>
        )}
        <ClipSlider label={fx.kind === "blur" ? "Strength" : "Intensity"} value={fx.intensity} min={0} max={1.5} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set((x) => void (x.intensity = r3(v)))} />
        {fx.kind === "blur" && (
          <ClipSlider
            label="Clears over"
            value={clip.fadeOut}
            min={0}
            max={Math.max(0.1, Math.min(3, clip.duration))}
            step={0.05}
            defaultValue={0.8}
            format={(v) => (v < 0.05 ? "Stops at once" : `${v.toFixed(1)} s`)}
            onChange={(v) => patchClip(clip.id, (c) => void (c.fadeOut = r3(v)))}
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
        <TimingFields clip={clip} />
      </Section>
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Steady a shaky video: Auto (only when it is shaky), On, or Off; the video is checked for shake once. */
function SteadySection({ clip }: { clip: Clip }) {
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  const job = useEditor((s) => s.steadyJob);
  if (!asset) return null;
  const mode = clip.stabilize ?? "auto";
  const st = asset.stab;
  const checking = !!job && job.name === asset.name;
  return (
    <Section help="steady" title="Steady shaky video">
      <Segmented
        value={mode}
        className="w-full"
        onChange={(v) => {
          patchClip(clip.id, (c) => void (c.stabilize = v));
          if (v !== "off" && !st) void cmd.steadyVideos([asset.id]);
        }}
        options={[
          { value: "auto", label: "Auto" },
          { value: "on", label: "On" },
          { value: "off", label: "Off" },
        ]}
      />
      <div data-steady-state={st ? (steadyOn(mode, st) ? "on" : "off") : "unchecked"}>
        {st ? (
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
          <Button size="sm" onClick={() => void cmd.steadyVideos([asset.id])} data-steady-check>
            Check this video for shake
          </Button>
        )}
      </div>
    </Section>
  );
}

/** One-tap slow motion, speed ramps and freezes for video clips (built on their beats). */
function SpeedEdits({ clips }: { clips: Clip[] }) {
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
        <Toggle label="Smooth slow motion" checked={smooth} onChange={(v) => clips.forEach((c) => patchClip(c.id, (x) => void (x.smoothSlow = v)))} />
        <p className="text-[10px] text-faint">Makes the in-between frames so slow parts play smoothly instead of stuttering. You see it in the exported video.</p>
      </div>
    </Section>
  );
}

/** Green screen: remove a screen colour so what's below shows through. */
function ChromaSection({ clip }: { clip: Clip }) {
  const k = clip.chroma ?? null;
  const onMain = clip.trackId === "v1";
  const setK = (fn: (s: Draft<ChromaSpec>) => void) => patchClip(clip.id, (x) => fn((x.chroma ??= makeChroma())));
  const pick = (color: string | null) => patchClip(clip.id, (x) => void (x.chroma = color ? { ...(x.chroma ?? makeChroma()), color } : null));
  const btn = (on: boolean) => cn("rounded-md border px-2 py-1.5 text-[11px]", on ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg");
  return (
    <Section help="green-screen" title="Green screen">
      <p className="-mt-1 text-[11px] text-faint">Removes the screen colour so the photo or video below shows through.</p>
      <div className="grid grid-cols-4 gap-1.5" data-chroma>
        <button type="button" data-chroma-pick="off" aria-pressed={!k} onClick={() => pick(null)} className={btn(!k)}>
          Off
        </button>
        {CHROMA_PRESETS.map((p) => (
          <button key={p.id} type="button" data-chroma-pick={p.id} aria-pressed={k?.color === p.color} onClick={() => pick(p.color)} className={btn(k?.color === p.color)}>
            {p.label}
          </button>
        ))}
        <button type="button" data-chroma-pick="custom" aria-pressed={!!k && !CHROMA_PRESETS.some((p) => p.color === k.color)} onClick={() => pick(k?.color && !CHROMA_PRESETS.some((p) => p.color === k.color) ? k.color : "#ff00ff")} className={btn(!!k && !CHROMA_PRESETS.some((p) => p.color === k.color))}>
          Other
        </button>
      </div>
      {k && (
        <>
          {!CHROMA_PRESETS.some((p) => p.color === k.color) && <ColorField label="Screen colour" value={k.color} onChange={(v) => setK((s) => void (s.color = v))} />}
          <ClipSlider label="Remove" value={k.amount} min={0} max={1} step={0.01} format={pct} defaultValue={0.4} onChange={(v) => setK((s) => void (s.amount = r3(v)))} />
          <ClipSlider label="Soft edge" value={k.soft} min={0} max={1} step={0.01} format={pct} defaultValue={0.3} onChange={(v) => setK((s) => void (s.soft = r3(v)))} />
          {onMain && <p className="text-[11px] text-amber-400">Tip: drag this clip to the Overlay row, over another photo or video, so something shows through.</p>}
        </>
      )}
    </Section>
  );
}

/** Motion tracking for a text or sticker: follow something in the video (or move with the photo). */
function FollowSection({ clip }: { clip: Clip }) {
  const picking = useEditor((s) => s.picking?.clipId === clip.id);
  const tracking = useEditor((s) => s.tracking !== null);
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
function PersonFinderStatus() {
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
function CutoutSection({ clip }: { clip: Clip }) {
  const c = clip.cutout ?? null;
  const on = cutoutActive(c);
  const pick = (bg: CutoutBg | null) => {
    if (bg) cmd.personFinder();
    patchClip(clip.id, (x) => {
      if (!bg) x.cutout = null;
      else if (x.cutout) x.cutout.bg = bg;
      else x.cutout = makeCutout(bg);
    });
  };
  const setC = (fn: (s: Draft<CutoutSpec>) => void) => patchClip(clip.id, (x) => fn((x.cutout ??= makeCutout("keep"))));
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
              aria-pressed={!!c && c.bg === b && on}
              onClick={() => pick(b)}
              className={cn("rounded-md border px-1.5 py-1.5 text-[11px]", c && c.bg === b && on ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:text-fg")}
            >
              {CUTOUT_BGS[b].label}
            </button>
          </Tip>
        ))}
      </div>
      {c && ["blur", "dark", "bw", "color"].includes(c.bg) && (
        <ClipSlider label="Strength" value={c.amount} min={0} max={1} step={0.01} format={pct} defaultValue={0.7} onChange={(v) => setC((s) => void (s.amount = r3(v)))} />
      )}
      {c?.bg === "color" && <ColorField label="Background colour" value={c.color} onChange={(v) => setC((s) => void (s.color = v))} />}
      <div className="flex items-end gap-2" data-cutout-outline={c?.outline ? "on" : "off"}>
        <Toggle
          label="Glow around the person"
          checked={!!c?.outline}
          onChange={(v) => {
            if (v) cmd.personFinder();
            setC((s) => void (s.outline = v ? "#39d0ff" : null));
          }}
        />
        {c?.outline && <ColorField label="Glow colour" value={c.outline} onChange={(v) => setC((s) => void (s.outline = v))} />}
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
function LightPanel({ clip }: { clip: Clip }) {
  const fx = clip.fx!;
  const L = fx.light ?? makeLight("none");
  const info = LIGHT_KINDS[L.kind];
  const u = info.uses;
  const A = L.atmos ?? null;
  const set = (fn: (x: NonNullable<Draft<Clip>["fx"]>) => void) => patchClip(clip.id, (c) => c.fx && fn(c.fx));
  const setL = (fn: (l: Draft<LightSpec>) => void) => set((x) => x.light && fn(x.light));
  const setA = (fn: (a: Draft<AtmosSpec>) => void) => setL((l) => l.atmos && fn(l.atmos));
  const aim = () => {
    const p = S().project;
    if (!p) return;
    const pt = subjectPoint(p, S().assets, clip.start + clip.duration / 2);
    if (!pt) return S().notify("No photo under this light to aim at.");
    // Kinds with their own rule (backlight behind the head, rim from the side…), else right on it.
    const placed = placeLight(L, pt);
    const to = placed !== L ? placed : { x: r3(pt.x), y: r3(pt.y) };
    setL((l) => {
      l.x = to.x;
      l.y = to.y;
    });
  };
  return (
    <div data-light-panel>
      <Section title={clip.label ?? "Light"}>
        <p className="-mt-1 text-[11px] text-faint">{info.description || "Light and atmosphere over everything below."}</p>
        <Toggle label="On" checked={!fx.off} onChange={(v) => set((x) => void (x.off = !v))} />
        <Field label="Light">
          <Select<LightKind>
            aria-label="Light type"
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
            <ClipSlider label="Strength" value={fx.intensity} min={0} max={1.5} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.intensity = r3(v)))} />
            <ClipSlider label="Opacity" value={fx.opacity ?? 1} min={0} max={1} step={0.01} defaultValue={1} format={pct} onChange={(v) => set((x) => void (x.opacity = r3(v)))} />
            {(u.color || u.color2) && (
              <div className="flex gap-3">
                {u.color && <ColorField label="Colour" value={L.color} onChange={(v) => setL((l) => void (l.color = v))} />}
                {u.color2 && <ColorField label="Second colour" value={L.color2} onChange={(v) => setL((l) => void (l.color2 = v))} />}
              </div>
            )}
            {u.place && (
              <>
                <ClipSlider label="Light from: left ↔ right" value={L.x} min={-0.2} max={1.2} step={0.01} format={pct} onChange={(v) => setL((l) => void (l.x = r3(v)))} />
                <ClipSlider label="Light from: top ↕ bottom" value={L.y} min={-0.2} max={1.2} step={0.01} format={pct} onChange={(v) => setL((l) => void (l.y = r3(v)))} />
                <Button size="sm" onClick={aim}>
                  Aim at the photo’s subject
                </Button>
              </>
            )}
            {u.angle && <ClipSlider label="Direction" value={L.angle} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setL((l) => void (l.angle = Math.round(v)))} />}
            {u.size && <ClipSlider label="Size" value={L.size} min={0.1} max={1.5} step={0.01} defaultValue={LIGHT_KINDS[L.kind].defaults.size} format={pct} onChange={(v) => setL((l) => void (l.size = r3(v)))} />}
            {u.dim && <ClipSlider label="Shadows (darker around)" value={L.dim} min={0} max={1} step={0.01} defaultValue={LIGHT_KINDS[L.kind].defaults.dim} format={pct} onChange={(v) => setL((l) => void (l.dim = r3(v)))} />}
            {u.speed && <ClipSlider label="Animation speed" value={L.speed} min={0} max={3} step={0.05} defaultValue={LIGHT_KINDS[L.kind].defaults.speed} format={(v) => (v === 0 ? "still" : `${v.toFixed(2)}×`)} onChange={(v) => setL((l) => void (l.speed = r3(v)))} />}
            {u.blend && (
              <Field label="Blend">
                <Select<LightBlend> aria-label="Blend mode" value={L.blend} options={(Object.keys(LIGHT_BLENDS) as LightBlend[]).map((b) => ({ value: b, label: LIGHT_BLENDS[b] }))} onChange={(v) => setL((l) => void (l.blend = v))} />
              </Field>
            )}
          </>
        )}
      </Section>
      <Section title="Atmosphere">
        <Field label="Type">
          <Select<AtmosKind>
            aria-label="Atmosphere type"
            value={A?.kind ?? "none"}
            options={(["none", ...ATMOS_KIND_IDS] as AtmosKind[]).map((k) => ({ value: k, label: ATMOS_KINDS[k].label }))}
            onChange={(v) => setL((l) => void (l.atmos = v === "none" ? null : makeAtmos(v, l.atmos ? { color: l.atmos.kind === v ? l.atmos.color : ATMOS_KINDS[v].defaults.color } : {})))}
          />
        </Field>
        {A && A.kind !== "none" && (
          <>
            <ClipSlider label="Amount" value={A.amount} min={0} max={1} step={0.01} defaultValue={ATMOS_KINDS[A.kind].defaults.amount} format={pct} onChange={(v) => setA((a) => void (a.amount = r3(v)))} />
            <ClipSlider label="Speed" value={A.speed} min={0} max={3} step={0.05} defaultValue={ATMOS_KINDS[A.kind].defaults.speed} format={(v) => (v === 0 ? "still" : `${v.toFixed(2)}×`)} onChange={(v) => setA((a) => void (a.speed = r3(v)))} />
            <ClipSlider label="Direction" value={A.angle} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setA((a) => void (a.angle = Math.round(v)))} />
            <ClipSlider label="Size" value={A.scale} min={0.3} max={3} step={0.05} defaultValue={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setA((a) => void (a.scale = r3(v)))} />
            <ColorField label="Colour" value={A.color} onChange={(v) => setA((a) => void (a.color = v))} />
          </>
        )}
      </Section>
      <Section title="Fade">
        <ClipSlider label="Fade in" value={clip.fadeIn} min={0} max={Math.max(0.1, Math.min(5, clip.duration / 2))} step={0.05} defaultValue={0.3} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patchClip(clip.id, (c) => void (c.fadeIn = r3(v)))} />
        <ClipSlider label="Fade out" value={clip.fadeOut} min={0} max={Math.max(0.1, Math.min(5, clip.duration / 2))} step={0.05} defaultValue={0.3} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patchClip(clip.id, (c) => void (c.fadeOut = r3(v)))} />
      </Section>
      <Section title="Timing">
        <TimingFields clip={clip} />
      </Section>
    </div>
  );
}

function AudioPanel({ clip }: { clip: Clip }) {
  const asset = useEditor((s) => (clip.assetId ? s.assets[clip.assetId] : undefined));
  return (
    <>
      <Section title="Audio">
        <p className="-mt-1 truncate text-[11px] text-faint">{asset?.name ?? "Missing audio"}</p>
        <ClipSlider label="Volume" value={clip.volume} min={0} max={2} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patchClip(clip.id, (c) => void (c.volume = r3(v)))} />
        <ClipSlider label="Fade in" value={clip.fadeIn} min={0} max={Math.min(10, clip.duration / 2)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patchClip(clip.id, (c) => void (c.fadeIn = r3(v)))} />
        <ClipSlider label="Fade out" value={clip.fadeOut} min={0} max={Math.min(10, clip.duration / 2)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)}s`} onChange={(v) => patchClip(clip.id, (c) => void (c.fadeOut = r3(v)))} />
        <Field label="Song starts at" hint="which part of the song plays">
          <NumberInput value={clip.sourceIn} min={0} max={asset?.duration} step={0.1} suffix="s" onChange={(v) => patchClip(clip.id, (c) => void (c.sourceIn = r3(v)))} />
        </Field>
      </Section>
      <Section title="Timing">
        <TimingFields clip={clip} />
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Multi-selection & project                                           */
/* ------------------------------------------------------------------ */

function MultiPanel({ clips }: { clips: Clip[] }) {
  const media = clips.filter((c) => c.type === "media");
  const ids = media.map((c) => c.id);
  const assets = useEditor((s) => s.assets);
  const videos = media.filter((c) => c.assetId && assets[c.assetId]?.kind === "video");
  return (
    <>
      <Section title="Selection">
        <p className="text-xs text-muted">
          {clips.length} clips · {media.length} media · {formatTime(Math.max(...clips.map((c) => c.start + c.duration)) - Math.min(...clips.map((c) => c.start)))}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" icon={<RefreshCw size={13} />} onClick={cmd.regenerateSelected} disabled={!media.length}>
            Regenerate
          </Button>
          <Button size="sm" icon={<Lock size={13} />} onClick={cmd.toggleLock}>
            Lock / unlock
          </Button>
          <Button size="sm" icon={<Dices size={13} />} onClick={() => cmd.randomizeTransitions(false)} disabled={!media.length}>
            Random transitions
          </Button>
          <Button size="sm" variant="danger" icon={<Trash2 size={13} />} onClick={() => cmd.deleteSelected()}>
            Delete
          </Button>
        </div>
      </Section>
      {videos.length > 0 && <SpeedEdits key={videos.map((c) => c.id).join()} clips={videos} />}
      {media.length > 0 && (
        <>
          <Section title="Transition (all selected)">
            <Select value="" options={[{ value: "", label: "Choose…" }, ...TRANSITION_TYPES.map((t) => ({ value: t, label: TRANSITIONS[t].label }))]} onChange={(v) => v && cmd.setTransition(v as (typeof TRANSITION_TYPES)[number], ids)} />
            <NowLine counts={countBy(media, (c) => (c.transitionIn && c.transitionIn.type !== "cut" ? c.transitionIn.type : null))} of={media.length} label={(k) => TRANSITIONS[k as keyof typeof TRANSITIONS]?.label ?? k} />
          </Section>
          <Section title="Motion (all selected)">
            <Select value="" options={[{ value: "", label: "Choose…" }, ...MOTION_PRESETS.map((m) => ({ value: m, label: MOTIONS[m].label }))]} onChange={(v) => v && cmd.applyMotion(v as (typeof MOTION_PRESETS)[number], 1, ids)} />
            <NowLine counts={countBy(media, (c) => c.motion?.preset)} of={media.length} label={(k) => MOTIONS[k as keyof typeof MOTIONS]?.label ?? k} />
          </Section>
          <Section title="Look (all selected)">
            <LookGrid value="" onPick={(l) => cmd.applyLook(l, ids)} marks={countBy(media, (c) => c.look)} of={media.length} />
          </Section>
          <Section title="Effects on these clips">
            <NowLine
              counts={Object.fromEntries(
                CLIP_EFFECT_IDS.map((t) => [t, media.filter((c) => c.effects.some((e) => e.type === t && e.enabled)).length] as const).filter(([, n]) => n > 0),
              )}
              of={media.length}
              label={(k) => CLIP_EFFECTS[k as keyof typeof CLIP_EFFECTS]?.label ?? k}
              empty="No effects yet. Open one clip's Look tab to add them."
            />
          </Section>
          <Section title="Copy from a neighbour">
            <CopyFromNeighbors ids={ids} />
          </Section>
          <Section title="Framing (all selected)">
            <Segmented
              value={media.every((c) => c.fit === media[0].fit) ? media[0].fit : ("" as "cover")}
              onChange={(v) => S().update((d) => d.clips.forEach((c) => ids.includes(c.id) && (c.fit = v)))}
              className="w-full"
              options={[
                { value: "cover", label: "Fill" },
                { value: "contain", label: "Fit" },
                { value: "blur", label: "Blur fill" },
              ]}
            />
          </Section>
        </>
      )}
    </>
  );
}

/** "Now:" line listing what the selected clips already use, each with a green tick (or "2/5"). */
function NowLine({ counts, of, label, empty = "Nothing applied yet." }: { counts: Record<string, number>; of: number; label: (k: string) => string; empty?: string }) {
  const keys = Object.keys(counts);
  return (
    <div data-now className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
      <span>Now:</span>
      {keys.length ? (
        keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-fg">
            {label(k)}
            <AppliedTick n={counts[k]} of={of} />
          </span>
        ))
      ) : (
        <span className="text-faint">{empty}</span>
      )}
    </div>
  );
}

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
