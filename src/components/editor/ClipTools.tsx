"use client";
/**
 * Phone: the tool bar at the bottom while clips are selected, and the small panel each tool opens
 * under the clip's row. Every tool works on all the selected clips it fits, one or many, with the same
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
  Film,
  Focus,
  Gauge,
  Layers,
  ListChecks,
  Lock,
  MoreHorizontal,
  Move,
  Palette,
  RefreshCw,
  Replace,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  AudioLines,
  Trash2,
  Type,
  Unlock,
  UserRound,
  Volume2,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { Button, cn, Field, Section } from "@/components/ui";
import { CropSoundSection, FollowToggle } from "./TalkSound";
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

/** The panels, and the clips each one changes (none: the panel isn't offered). */
const PANELS: Record<ClipTool, { label: string; on: (f: Fits) => Clip[] }> = {
  text: { label: "Text", on: (f) => f.text },
  textStyle: { label: "Text style", on: (f) => f.text },
  textMotion: { label: "Text animation", on: (f) => f.text },
  follow: { label: "Follow", on: (f) => f.text },
  effect: { label: "Effect", on: (f) => f.effects },
  sound: { label: "Crop sound", on: (f) => f.all.filter((c) => c.type === "audio") },
  trim: { label: "Trim", on: (f) => f.all },
  speed: { label: "Speed", on: (f) => f.videos },
  volume: { label: "Volume", on: (f) => f.sound },
  filter: { label: "Filter", on: (f) => f.media },
  adjust: { label: "Adjust", on: (f) => f.media },
  fx: { label: "Effects", on: (f) => f.media },
  blur: { label: "Blur", on: (f) => f.visual },
  opacity: { label: "Opacity", on: (f) => f.visual },
  crop: { label: "Crop", on: (f) => f.media },
  rotate: { label: "Rotate", on: (f) => f.visual },
  position: { label: "Position", on: (f) => f.visual },
  bg: { label: "Background", on: (f) => f.media },
  motion: { label: "Motion", on: (f) => f.media },
  steady: { label: "Steady", on: (f) => f.videos },
  transition: { label: "Transition", on: (f) => f.media },
  cutout: { label: "Cut-out", on: (f) => f.media },
  chroma: { label: "Green screen", on: (f) => f.media },
  more: { label: "More", on: (f) => f.all },
};

interface ToolInfo {
  id: string;
  label: string;
  /** Name and icon when only texts are selected, where the first panel doesn't fit. */
  textLabel?: string;
  textIcon?: LucideIcon;
  icon: LucideIcon;
  /** The panels behind this button, as tabs… */
  tabs?: ClipTool[];
  /** …or what it does at once. */
  run?: () => void;
}

/** The bar, most used first. Tools that belong together share a button. */
const TOOLS: ToolInfo[] = [
  { id: "text", label: "Text", icon: Type, tabs: ["text"] },
  { id: "textStyle", label: "Style", icon: Palette, tabs: ["textStyle"] },
  { id: "textMotion", label: "Animate", icon: Waves, tabs: ["textMotion"] },
  { id: "effect", label: "Effect", icon: Sparkles, tabs: ["effect"] },
  { id: "split", label: "Split", icon: Scissors, run: () => cmd.splitAtPlayhead() },
  { id: "sound", label: "Crop", icon: AudioLines, tabs: ["sound"] },
  { id: "trim", label: "Trim", icon: Film, tabs: ["trim"] },
  { id: "delete", label: "Delete", icon: Trash2, run: () => cmd.deleteSelected() },
  { id: "speed", label: "Speed", icon: Gauge, tabs: ["speed"] },
  { id: "volume", label: "Volume", icon: Volume2, tabs: ["volume"] },
  { id: "filter", label: "Filter", icon: Palette, tabs: ["filter", "adjust"] },
  { id: "fx", label: "FX", textLabel: "Opacity", textIcon: Layers, icon: Sparkles, tabs: ["fx", "opacity", "blur"] },
  { id: "crop", label: "Crop", textLabel: "Position", textIcon: Move, icon: Crop, tabs: ["crop", "position", "rotate", "bg"] },
  { id: "motion", label: "Motion", icon: Waves, tabs: ["motion", "steady"] },
  { id: "transition", label: "Transition", icon: Blend, tabs: ["transition"] },
  { id: "cutout", label: "Cut-out", icon: UserRound, tabs: ["cutout", "chroma"] },
  { id: "follow", label: "Follow", icon: Focus, tabs: ["follow"] },
];

/** The tabs of the button a panel belongs to, only those that fit the selected clips. */
const tabsWith = (tool: ClipTool, fits: Fits): ClipTool[] => (TOOLS.find((t) => t.tabs?.includes(tool))?.tabs ?? [tool]).filter((t) => PANELS[t].on(fits).length > 0);

function useSelected() {
  const project = useEditor((s) => s.project)!;
  const selection = useEditor((s) => s.selection);
  const assets = useEditor((s) => s.assets);
  return fitsOf(project.clips.filter((c) => selection.includes(c.id)), assets);
}

const cell = "flex min-w-[56px] shrink-0 flex-col items-center gap-1 px-1 py-2 text-[10px] font-medium whitespace-nowrap";

/** The bar itself: back on the left, "Select" (several clips) on the right, the tools scroll in between. */
export function ClipToolBar() {
  const fits = useSelected();
  const tool = useEditor((s) => s.tool);
  const copied = useEditor((s) => s.copied);
  const multi = useEditor((s) => s.multi);
  const panel = useEditor((s) => s.mobilePanel);
  const canPaste = !!copied && fits.all.some((c) => c.id !== copied.id && familyOf(c) === familyOf(copied));
  const onlyText = !fits.media.length;
  const button = (id: string, label: string, Icon: LucideIcon, onClick: () => void, on = false) => (
    <button key={id} type="button" data-tool={id} aria-pressed={on} onClick={onClick} className={cn(cell, on ? "text-accent-2" : id === "delete" ? "text-bad" : "text-fg")}>
      <Icon size={20} />
      {label}
    </button>
  );
  return (
    <div data-clip-tools className="flex w-full">
      <button
        type="button"
        data-tool="back"
        aria-label={panel === "edit" ? "Back to the timeline" : "Back: nothing selected"}
        onClick={() => S().set(panel === "edit" ? { mobilePanel: "timeline" } : { selection: [], tool: null })}
        className="grid w-11 shrink-0 place-items-center border-r border-line text-muted"
      >
        <ChevronLeft size={22} />
      </button>
      <div data-tool-strip className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
        {TOOLS.map((t) => {
          const tabs = t.tabs?.filter((x) => PANELS[x].on(fits).length > 0);
          if (tabs && !tabs.length) return null;
          const on = !!tool && !!tabs?.includes(tool);
          return button(t.id, (onlyText && t.textLabel) || t.label, (onlyText && t.textIcon) || t.icon, t.run ?? (() => (on ? S().set({ tool: null }) : cmd.openTool(tabs![0]))), on);
        })}
        {canPaste && button("pasteStyle", "Paste style", ClipboardPaste, () => cmd.pasteSettings())}
        {button("more", "More", MoreHorizontal, () => (tool === "more" ? S().set({ tool: null }) : cmd.openTool("more")), tool === "more")}
      </div>
      <button
        type="button"
        data-select-mode={multi ? "on" : "off"}
        aria-pressed={multi}
        onClick={() => S().set({ multi: !multi, mobilePanel: "timeline", ...(multi ? {} : { tool: null }) })}
        className={cn(cell, "min-w-[52px] border-l border-line", multi ? "bg-accent text-white" : "text-muted")}
      >
        {multi ? <Check size={20} /> : <ListChecks size={20} />}
        {multi ? "Done" : "Select"}
      </button>
    </div>
  );
}

/** What is done less often, as named buttons. */
function MorePanel({ fits }: { fits: Fits }) {
  const copied = useEditor((s) => s.copied);
  const project = useEditor((s) => s.project)!;
  const { all, media } = fits;
  const locked = all.every((c) => c.locked);
  const one = all.length === 1;
  const onMain = media.filter((c) => c.trackId === TRACK_IDS.main);
  const row = project.clips.filter((c) => c.trackId === all[0].trackId);
  const done = (fn: () => void) => () => {
    S().set({ tool: null });
    fn();
  };
  const items: [id: string, label: string, icon: LucideIcon, run: () => void, danger?: boolean][] = [
    ["duplicate", "Duplicate", CopyPlus, () => cmd.duplicateSelected()],
    ...(media.length
      ? ([
          [
            "replace",
            "Replace",
            Replace,
            () => {
              S().set({ mobilePanel: "media", leftTab: "media" });
              S().notify("Tap ⇄ on the new photo or video");
            },
          ],
        ] as (typeof items)[number][])
      : []),
    ["copyStyle", "Copy style", Copy, () => cmd.copySettings()],
    ...(copied && all.some((c) => c.id !== copied.id && familyOf(c) === familyOf(copied)) ? ([["pasteStyle", "Paste style", ClipboardPaste, () => cmd.pasteSettings()]] as (typeof items)[number][]) : []),
    ["lock", locked ? "Unlock" : "Lock", locked ? Unlock : Lock, () => cmd.toggleLock()],
    ...(row.length > all.length
      ? ([
          [
            "row",
            "Select row",
            ListChecks,
            () => {
              S().select(row.map((c) => c.id));
              S().set({ multi: true });
            },
          ],
        ] as (typeof items)[number][])
      : []),
    ...(onMain.length ? ([["overlay", "To overlay", Layers, () => cmd.toOverlay()]] as (typeof items)[number][]) : []),
    ...(one && media.length
      ? ([
          ["swapBack", "Swap with left", ArrowLeftToLine, () => cmd.swapWith(-1)],
          ["swapNext", "Swap with right", ArrowRightToLine, () => cmd.swapWith(1)],
        ] as (typeof items)[number][])
      : []),
    ...(media.length ? ([["again", "Regenerate", RefreshCw, () => cmd.regenerateSelected()]] as (typeof items)[number][]) : []),
    ["edit", "All settings", SlidersHorizontal, () => S().set({ mobilePanel: "edit" })],
    ...(onMain.length
      ? ([
          ["deleteGap", "Delete, leave gap", Trash2, () => cmd.deleteSelected("gap"), true],
          ["deleteFill", "Delete, fill gap", Trash2, () => cmd.deleteFill(), true],
        ] as (typeof items)[number][])
      : ([["deleteRipple", "Delete, close gap", Trash2, () => cmd.deleteSelected("ripple"), true]] as (typeof items)[number][])),
  ];
  return (
    <div className="grid grid-cols-3 gap-2 p-3">
      {items.map(([id, label, Icon, run, danger]) => (
        <button key={id} type="button" data-tool={id} onClick={done(run)} className={cn("flex h-16 flex-col items-center justify-center gap-1.5 rounded-lg bg-panel-2 px-1 text-[11px] font-medium active:bg-panel-3", danger ? "text-bad" : "text-fg")}>
          <Icon size={18} />
          {label}
        </button>
      ))}
    </div>
  );
}

/** Trim without dragging: at the white line, step by step, or to a length. */
function TrimPanel({ clips }: { clips: Clip[] }) {
  const snapping = useEditor((s) => s.snapping);
  const bpm = useEditor((s) => s.project?.analysis?.bpm);
  const step = snapping && bpm ? 60 / bpm : 0.1;
  const by = (edge: "start" | "end", dir: 1 | -1) => cmd.nudgeEdge(clips.map((c) => c.id), edge, dir * step);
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
          <Field group key={edge} label={edge === "start" ? "Start" : "End"} hint={name}>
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
      <p className="text-[11px] text-faint">{snapping ? "Beat snap is on: cuts land on the beats. Turn Snap off under the video for exact times." : "Beat snap is off: times are exact."}</p>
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
    case "sound":
      return (
        <Section>
          <CropSoundSection clips={fits.all} />
        </Section>
      );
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
          <FollowToggle clips={fits.sound} />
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
    case "more":
      return <MorePanel fits={fits} />;
    case "effect":
      return families(fits.effects).map(([f, list]) => <FxPanel key={f} clips={list} />);
  }
}

/** The open tool's settings, under the clip's row: the preview and the clip both stay in view. */
export function ClipToolSheet() {
  const fits = useSelected();
  const tool = useEditor((s) => s.tool);
  const clips = tool ? PANELS[tool].on(fits) : [];
  useEditPreview(clips[0] ?? null);
  // Nothing selected any more, or only clips this tool doesn't fit: the panel closes.
  const gone = !!tool && !clips.length;
  useEffect(() => {
    if (gone) S().set({ tool: null });
  }, [gone]);
  if (!tool || !clips.length) return null;
  const tabs = tabsWith(tool, fits);
  return (
    <div data-tool-sheet={tool} className="flex max-h-[calc(100%-82px)] shrink-0 flex-col rounded-t-xl border-t border-line-2 bg-panel">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line pl-3 pr-2">
        {tabs.length > 1 ? (
          <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                data-tool-tab={t}
                aria-selected={t === tool}
                onClick={() => cmd.openTool(t)}
                className={cn("h-11 shrink-0 border-b-2 px-2.5 text-[13px] font-medium", t === tool ? "border-accent text-fg" : "border-transparent text-muted")}
              >
                {PANELS[t].label}
              </button>
            ))}
          </div>
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{PANELS[tool].label}</h2>
        )}
        {clips.length > 1 && (
          <span data-sheet-count={clips.length} className="shrink-0 text-[11px] text-faint">
            {clips.length} clips
          </span>
        )}
        <button type="button" data-sheet-done aria-label="Done" onClick={() => S().set({ tool: null })} className="grid h-10 w-11 shrink-0 place-items-center rounded-md text-accent-2">
          <Check size={22} />
        </button>
      </div>
      <div key={tool} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ToolBody tool={tool} fits={fits} />
      </div>
    </div>
  );
}
