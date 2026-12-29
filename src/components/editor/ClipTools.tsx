"use client";
/**
 * Phone: the tool bar at the bottom while clips are selected, and the small panel each tool opens
 * over the timeline. Every tool works on all the selected clips it fits, one or many, with the same
 * settings as the Edit panel (Inspector.tsx).
 */
import {
  ArrowRightToLine,
  ArrowLeftToLine,
  Blend,
  Check,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crop,
  Droplets,
  Film,
  Focus,
  Gauge,
  Layers,
  Lock,
  Move,
  Palette,
  Pipette,
  Replace,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  SunMedium,
  Trash2,
  Type,
  Unlock,
  UserRound,
  Volume2,
  Waves,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { Button, cn, Field, Section } from "@/components/ui";
import { cmd } from "@/lib/editor/commands";
import { useEditor, type ClipTool } from "@/lib/editor/store";
import { familyOf, restValue, setProp } from "@/lib/engine/clip-settings";
import { TRACK_IDS } from "@/lib/engine/project";
import type { Asset, Clip } from "@/lib/engine/types";
import {
  change,
  ChromaSection,
  ClipEffectsPanel,
  ColourSection,
  CropSection,
  CutoutSection,
  FadeSection,
  families,
  FilterSection,
  FollowSection,
  FramingSection,
  FxPanel,
  MotionPanel,
  SpeedEdits,
  SpeedSection,
  SteadySection,
  TextMotionSection,
  TextStyleSection,
  TextWordsSection,
  TimingFields,
  TransformFields,
  TransitionPanel,
  useEditPreview,
  VolumeSection,
} from "./Inspector";

const S = () => useEditor.getState();

/** The selected clips each kind of tool works on. */
interface Fits {
  all: Clip[];
  media: Clip[];
  videos: Clip[];
  text: Clip[];
  /** Photos, videos and texts: what has a place on the picture. */
  visual: Clip[];
  effects: Clip[];
  sound: Clip[];
}

function fitsOf(clips: Clip[], assets: Record<string, Asset>): Fits {
  const asset = (c: Clip) => (c.assetId ? assets[c.assetId] : undefined);
  const media = clips.filter((c) => c.type === "media");
  const text = clips.filter((c) => c.type === "text");
  return {
    all: clips,
    media,
    videos: media.filter((c) => asset(c)?.kind === "video"),
    text,
    visual: clips.filter((c) => c.type === "media" || c.type === "text"),
    effects: clips.filter((c) => c.type === "fx"),
    sound: clips.filter((c) => c.type === "audio" || (asset(c)?.kind === "video" && asset(c)?.hasAudio)),
  };
}

interface ToolInfo {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The clips it changes; the button hides when there are none. */
  on: (f: Fits) => Clip[];
  /** Opens this panel… */
  open?: ClipTool;
  /** …or does it at once. */
  run?: () => void;
}

const TOOLS: ToolInfo[] = [
  { id: "text", label: "Text", icon: Type, on: (f) => f.text, open: "text" },
  { id: "textStyle", label: "Style", icon: Palette, on: (f) => f.text, open: "textStyle" },
  { id: "textMotion", label: "Animate", icon: Waves, on: (f) => f.text, open: "textMotion" },
  { id: "follow", label: "Follow", icon: Focus, on: (f) => f.text, open: "follow" },
  { id: "effect", label: "Effect", icon: Sparkles, on: (f) => f.effects, open: "effect" },
  { id: "split", label: "Split", icon: Scissors, on: (f) => f.all, run: () => cmd.splitAtPlayhead() },
  { id: "trim", label: "Trim", icon: Film, on: (f) => f.all, open: "trim" },
  { id: "delete", label: "Delete", icon: Trash2, on: (f) => f.all, run: () => cmd.deleteSelected() },
  { id: "duplicate", label: "Duplicate", icon: CopyPlus, on: (f) => f.all, run: () => cmd.duplicateSelected() },
  { id: "speed", label: "Speed", icon: Gauge, on: (f) => f.videos, open: "speed" },
  { id: "volume", label: "Volume", icon: Volume2, on: (f) => f.sound, open: "volume" },
  { id: "filter", label: "Filter", icon: Palette, on: (f) => f.media, open: "filter" },
  { id: "adjust", label: "Adjust", icon: SunMedium, on: (f) => f.media, open: "adjust" },
  { id: "fx", label: "FX", icon: Sparkles, on: (f) => f.media, open: "fx" },
  { id: "motion", label: "Motion", icon: Waves, on: (f) => f.media, open: "motion" },
  { id: "transition", label: "Transition", icon: Blend, on: (f) => f.media, open: "transition" },
  { id: "crop", label: "Crop", icon: Crop, on: (f) => f.media, open: "crop" },
  { id: "rotate", label: "Rotate", icon: RotateCw, on: (f) => f.visual, open: "rotate" },
  { id: "position", label: "Position", icon: Move, on: (f) => f.visual, open: "position" },
  { id: "bg", label: "BG", icon: Square, on: (f) => f.media, open: "bg" },
  { id: "blur", label: "Blur", icon: Droplets, on: (f) => f.visual, open: "blur" },
  { id: "opacity", label: "Opacity", icon: Layers, on: (f) => f.visual, open: "opacity" },
  { id: "cutout", label: "Cut-out", icon: UserRound, on: (f) => f.media, open: "cutout" },
  { id: "chroma", label: "Green screen", icon: Pipette, on: (f) => f.media, open: "chroma" },
  { id: "steady", label: "Steady", icon: Wand2, on: (f) => f.videos, open: "steady" },
  {
    id: "replace",
    label: "Replace",
    icon: Replace,
    on: (f) => f.media,
    run: () => {
      S().set({ mobilePanel: "media", leftTab: "media", tool: null });
      S().notify("Tap ⇄ on the photo or video to put in the selected clips");
    },
  },
  { id: "overlay", label: "To overlay", icon: Layers, on: (f) => f.media.filter((c) => c.trackId === TRACK_IDS.main), run: () => cmd.toOverlay() },
];

const TITLES: Record<ClipTool, string> = {
  ...(Object.fromEntries(TOOLS.flatMap((t) => (t.open ? [[t.open, t.label]] : []))) as Record<ClipTool, string>),
  bg: "Background",
  fx: "Effects",
  textStyle: "Text style",
  textMotion: "Text animation",
};

function useSelected() {
  const project = useEditor((s) => s.project)!;
  const selection = useEditor((s) => s.selection);
  const assets = useEditor((s) => s.assets);
  return fitsOf(project.clips.filter((c) => selection.includes(c.id)), assets);
}

const cell = "flex min-w-[58px] shrink-0 flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium whitespace-nowrap";

/** The bar itself: back on the left, all settings on the right, the tools scroll in between. */
export function ClipToolBar() {
  const fits = useSelected();
  const tool = useEditor((s) => s.tool);
  const copied = useEditor((s) => s.copied);
  const locked = fits.all.length > 0 && fits.all.every((c) => c.locked);
  const canPaste = !!copied && fits.all.some((c) => c.id !== copied.id && familyOf(c) === familyOf(copied));
  const button = (id: string, label: string, Icon: LucideIcon, onClick: () => void, on = false) => (
    <button key={id} type="button" data-tool={id} aria-pressed={on} onClick={onClick} className={cn(cell, on ? "text-accent-2" : id === "delete" ? "text-bad" : "text-fg")}>
      <Icon size={18} />
      {label}
    </button>
  );
  return (
    <div data-clip-tools className="flex w-full">
      <button type="button" data-tool="back" aria-label="Back: nothing selected" onClick={() => S().set({ selection: [], tool: null })} className="grid w-10 shrink-0 place-items-center border-r border-line text-muted">
        <ChevronLeft size={20} />
      </button>
      <div data-tool-strip className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
        {TOOLS.filter((t) => t.on(fits).length > 0).map((t) => button(t.id, t.label, t.icon, t.run ?? (() => S().set({ tool: tool === t.open ? null : t.open! })), !!t.open && tool === t.open))}
        {button("copyStyle", "Copy style", Copy, () => cmd.copySettings())}
        {canPaste && button("pasteStyle", "Paste style", ClipboardPaste, () => cmd.pasteSettings())}
        {button("lock", locked ? "Unlock" : "Lock", locked ? Unlock : Lock, () => cmd.toggleLock())}
      </div>
      <button type="button" data-tool="edit" onClick={() => S().set({ mobilePanel: "edit", tool: null })} className={cn(cell, "min-w-[48px] border-l border-line text-muted")}>
        <SlidersHorizontal size={18} />
        Edit
      </button>
    </div>
  );
}

/** Trim without dragging: at the white line, step by step, or to a length. */
function TrimPanel({ clips }: { clips: Clip[] }) {
  const snapping = useEditor((s) => s.snapping);
  const bpm = useEditor((s) => s.project?.analysis?.bpm);
  const step = snapping && bpm ? 60 / bpm : 0.1;
  const by = (edge: "start" | "end", dir: 1 | -1) => cmd.trimTo(S().project!.clips, clips.map((c) => c.id), edge, dir * step);
  const name = snapping && bpm ? "1 beat" : "0.1 s";
  return (
    <Section>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" icon={<ArrowRightToLine size={13} />} data-cut-line="start" onClick={() => cmd.trimMainAtPlayhead("start")}>
          Cut before the line
        </Button>
        <Button size="sm" icon={<ArrowLeftToLine size={13} />} data-cut-line="end" onClick={() => cmd.trimMainAtPlayhead("end")}>
          Cut after the line
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {(["start", "end"] as const).map((edge) => (
          <Field key={edge} label={edge === "start" ? "Start" : "End"} hint={name}>
            <span className="grid grid-cols-2 gap-1">
              <Button size="sm" data-nudge={`${edge}-back`} aria-label={`${edge === "start" ? "Start" : "End"} earlier by ${name}`} onClick={() => by(edge, -1)}>
                −
              </Button>
              <Button size="sm" data-nudge={`${edge}-on`} aria-label={`${edge === "start" ? "Start" : "End"} later by ${name}`} onClick={() => by(edge, 1)}>
                +
              </Button>
            </span>
          </Field>
        ))}
      </div>
      <TimingFields clips={clips} />
      <p className="text-[11px] text-faint">{snapping ? "Beat snap is on: cuts land on the beats. Turn it off above the timeline for exact times." : "Beat snap is off: times are exact."}</p>
    </Section>
  );
}

function RotatePanel({ clips }: { clips: Clip[] }) {
  const turn = (deg: number) =>
    change(clips, (c) => {
      const to = restValue(c, "rotation") + deg;
      return setProp(c, "rotation", to > 180 ? to - 360 : to <= -180 ? to + 360 : to);
    });
  return (
    <>
      <Section>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" data-turn="left" onClick={() => turn(-90)}>
            ↺ Turn left 90°
          </Button>
          <Button size="sm" data-turn="right" onClick={() => turn(90)}>
            ↻ Turn right 90°
          </Button>
        </div>
      </Section>
      <TransformFields clips={clips} only={["rotation", "rotateY"]} title="Angle" />
    </>
  );
}

function BackgroundPanel({ clips }: { clips: Clip[] }) {
  const bg = useEditor((s) => s.project!.settings.background);
  return (
    <>
      <FramingSection clips={clips} />
      <Section title="Colour behind (whole reel)">
        <p className="-mt-1 text-[11px] text-faint">Seen with Fit, and around a smaller or turned picture.</p>
        <input type="color" aria-label="Background colour" value={bg} onChange={(e) => S().update((d) => void (d.settings.background = e.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-line bg-panel-2" />
      </Section>
    </>
  );
}

function ToolBody({ tool, fits }: { tool: ClipTool; fits: Fits }) {
  switch (tool) {
    case "trim":
      return <TrimPanel clips={fits.all} />;
    case "speed":
      return (
        <>
          <Section>
            <SpeedSection clips={fits.videos} />
          </Section>
          <SpeedEdits clips={fits.videos} />
        </>
      );
    case "volume": {
      const rows = fits.sound.filter((c) => c.type === "audio");
      return (
        <Section>
          <VolumeSection clips={fits.sound} />
          {rows.length > 0 && <FadeSection clips={rows} />}
        </Section>
      );
    }
    case "filter":
      return <FilterSection clips={fits.media} />;
    case "adjust":
      return <ColourSection clips={fits.media} />;
    case "fx":
      return <ClipEffectsPanel clips={fits.media} />;
    case "motion":
      return <MotionPanel clips={fits.media} />;
    case "transition":
      return <TransitionPanel clips={fits.media} />;
    case "crop":
      return <CropSection clips={fits.media} />;
    case "rotate":
      return <RotatePanel clips={fits.visual} />;
    case "position":
      return <TransformFields clips={fits.visual} only={["x", "y", "scaleX"]} title="Place and size" />;
    case "bg":
      return <BackgroundPanel clips={fits.media} />;
    case "blur":
      return <TransformFields clips={fits.visual} only={["blur"]} title="Blur" />;
    case "opacity":
      return <TransformFields clips={fits.visual} only={["opacity"]} title="Opacity" />;
    case "cutout":
      return <CutoutSection clips={fits.media} />;
    case "chroma":
      return <ChromaSection clips={fits.media} />;
    case "steady":
      return <SteadySection clips={fits.videos} />;
    case "text":
      return <TextWordsSection clips={fits.text} />;
    case "textStyle":
      return <TextStyleSection clips={fits.text} />;
    case "textMotion":
      return <TextMotionSection clips={fits.text} />;
    case "follow":
      return <FollowSection clips={fits.text} />;
    case "effect":
      return families(fits.effects).map(([f, list]) => <FxPanel key={f} clips={list} />);
  }
}

/** The open tool's settings, sliding up over the timeline while the preview stays in view. */
export function ClipToolSheet() {
  const fits = useSelected();
  const tool = useEditor((s) => s.tool);
  const info = TOOLS.find((t) => t.open === tool);
  const clips = info ? info.on(fits) : [];
  useEditPreview(clips[0] ?? null);
  // Nothing selected any more, or only clips this tool doesn't fit: the panel closes.
  const gone = !!tool && !clips.length;
  useEffect(() => {
    if (gone) S().set({ tool: null });
  }, [gone]);
  if (!tool || !clips.length) return null;
  return (
    <div data-tool-sheet={tool} className="absolute inset-x-0 bottom-0 z-[60] flex max-h-full flex-col rounded-t-xl border-t border-line-2 bg-panel shadow-[0_-8px_24px_rgba(0,0,0,0.5)]">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-1.5">
        <h2 className="text-sm font-semibold">{TITLES[tool]}</h2>
        <span data-sheet-count={clips.length} className="min-w-0 flex-1 truncate text-[11px] text-faint">
          {clips.length > 1 ? `on ${clips.length} clips` : ""}
        </span>
        <button type="button" data-sheet-done aria-label="Done" onClick={() => S().set({ tool: null })} className="grid h-8 w-10 place-items-center rounded-md bg-accent text-white">
          <Check size={17} />
        </button>
      </div>
      <div key={tool} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ToolBody tool={tool} fits={fits} />
      </div>
    </div>
  );
}
