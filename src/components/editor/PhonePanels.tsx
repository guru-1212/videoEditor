"use client";
/** Phone: the bar while nothing is selected, and the ⋯ panel with everything that isn't needed all the time. */
import { ArrowLeftToLine, ArrowRightToLine, Bot, ChevronLeft, Clapperboard, History, Images, Music2, Plus, Repeat, Rows3, Scan, Scissors, Search, Shrink, SkipBack, SkipForward, SlidersHorizontal, Sparkles, StepBack, StepForward, Type, Volume2, VolumeX, Wand2, Zap, type LucideIcon } from "lucide-react";
import { cn, Section, type MenuItem } from "@/components/ui";
import { usePrefs } from "@/lib/client/prefs";
import { cmd } from "@/lib/editor/commands";
import { useEditor, type LeftTab } from "@/lib/editor/store";
import { useView } from "@/lib/editor/view";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import { useAiPanel } from "./AiPanel";
import { useAsk } from "./AskSearch";
import { BeforeButton, PreviewQuality, ShapePicker } from "./Preview";
import { useRegenerateItems } from "./TopBar";

const S = () => useEditor.getState();

const PANELS: { tab: LeftTab; label: string; icon: LucideIcon }[] = [
  { tab: "media", label: "Media", icon: Images },
  { tab: "music", label: "Music", icon: Music2 },
  { tab: "text", label: "Text", icon: Type },
  { tab: "effects", label: "Effects", icon: Sparkles },
  { tab: "styles", label: "Style", icon: Wand2 },
  { tab: "transitions", label: "Transitions", icon: Clapperboard },
];

const cell = "flex min-w-[58px] shrink-0 flex-1 flex-col items-center gap-1 px-1 py-2 text-[10px] font-medium whitespace-nowrap";

/** Nothing selected: what can be added to the reel, by name. An open panel has a way back on the left. */
export function ReelBar() {
  const panel = useEditor((s) => s.mobilePanel);
  const tab = useEditor((s) => s.leftTab);
  const button = (id: string, label: string, Icon: LucideIcon, on: boolean, run: () => void) => (
    <button key={id} type="button" data-reel-tool={id} aria-pressed={on} onClick={run} className={cn(cell, on ? "text-accent-2" : "text-fg")}>
      <Icon size={20} />
      {label}
    </button>
  );
  const open = (leftTab: LeftTab) => S().set({ mobilePanel: "media", leftTab });
  return (
    <div data-reel-bar className="flex w-full">
      {panel !== "timeline" && (
        <button type="button" data-reel-tool="back" aria-label="Back to the timeline" onClick={() => S().set({ mobilePanel: "timeline" })} className="grid w-11 shrink-0 place-items-center border-r border-line text-muted">
          <ChevronLeft size={22} />
        </button>
      )}
      <div className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
        {PANELS.map((p) => button(p.tab, p.label, p.icon, panel === "media" && tab === p.tab, () => open(p.tab)))}
        {button("split", "Split", Scissors, false, () => {
          S().set({ mobilePanel: "timeline" });
          cmd.splitAtPlayhead();
        })}
        {button("reel", "Whole reel", SlidersHorizontal, panel === "edit", () => S().set({ mobilePanel: "edit" }))}
        {button("versions", "Versions", History, panel === "media" && tab === "versions", () => open("versions"))}
      </div>
    </div>
  );
}

function Tile({ icon: Icon, label, on, onClick, ...rest }: { icon: LucideIcon; label: string; on?: boolean; onClick: () => void } & Record<`data-${string}`, string>) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-[11px] font-medium leading-tight", on ? "bg-accent-soft text-accent-2" : "bg-panel-2 text-fg active:bg-panel-3")} {...rest}>
      <Icon size={17} />
      {label}
    </button>
  );
}

/** The ⋯ panel. It opens under the video, so the picture is seen while the shape or quality changes. */
export function MorePanel() {
  const project = useEditor((s) => s.project)!;
  const loop = useEditor((s) => s.loop);
  const ripple = useEditor((s) => s.rippleDelete);
  const muted = useView((s) => s.muted);
  const safe = usePrefs((s) => s.safeZones);
  const emptyRows = usePrefs((s) => s.showEmptyRows);
  const again = (useRegenerateItems() as MenuItem[]).filter((x) => !x.separator && !String(x.label).startsWith("Restyle"));
  const fps = project.settings.fps;
  /** Do it and go back to the timeline, where it is seen. */
  const back = (fn: () => void) => () => {
    S().set({ mobilePanel: "timeline" });
    fn();
  };
  return (
    <div data-more-panel className="h-full overflow-y-auto overscroll-contain bg-panel">
      <div className="grid grid-cols-3 gap-2 px-4 pt-4">
        <Tile icon={Search} label="Find a feature" data-ask-open="" onClick={() => useAsk.setState({ open: true })} />
        <Tile icon={Bot} label="AI editor" data-ai-open="" onClick={() => useAiPanel.setState({ open: true })} />
        <Tile icon={Sparkles} label="Guided setup" data-setup-open="" onClick={() => S().set({ wizardOpen: true })} />
      </div>
      <Section title="Screen shape">
        <ShapePicker className="w-full [&_button]:h-10" />
      </Section>
      <Section title="Make it again" help="regenerate">
        <div className="space-y-1.5">
          {again.map((x) => (
            <button key={String(x.label)} type="button" disabled={x.disabled} onClick={back(x.onSelect!)} className="flex h-11 w-full items-center gap-3 rounded-lg bg-panel-2 px-3 text-left text-[13px] active:bg-panel-3 disabled:opacity-40">
              <span className="text-muted">{x.icon}</span>
              {x.label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Preview">
        <div className="flex items-center gap-2">
          <BeforeButton className="h-10 flex-1 bg-panel-2" />
          <PreviewQuality className="h-10 w-24 text-xs" />
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Tile icon={SkipBack} label="Start" onClick={() => S().setTime(0)} />
          <Tile icon={StepBack} label="1 frame back" onClick={() => S().setTime(S().time - 1 / fps)} />
          <Tile icon={StepForward} label="1 frame on" onClick={() => S().setTime(S().time + 1 / fps)} />
          <Tile icon={SkipForward} label="End" onClick={() => S().setTime(timelineEnd(project.clips))} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Tile icon={Scan} label="Safe zones" on={safe} onClick={() => usePrefs.getState().set({ safeZones: !safe })} />
          <Tile icon={Repeat} label="Loop" on={loop} onClick={() => S().set({ loop: !loop })} />
          <Tile icon={muted ? VolumeX : Volume2} label={muted ? "Sound off" : "Sound on"} on={!muted} onClick={() => useView.setState({ muted: !muted })} />
        </div>
      </Section>
      <Section title="Timeline">
        <div className="grid grid-cols-3 gap-2">
          <Tile icon={ArrowRightToLine} label="Cut before the line" data-trim-here="start" onClick={back(() => cmd.trimMainAtPlayhead("start"))} />
          <Tile icon={ArrowLeftToLine} label="Cut after the line" data-trim-here="end" onClick={back(() => cmd.trimMainAtPlayhead("end"))} />
          <Tile icon={Shrink} label="Zoom to fit" onClick={back(() => cmd.fitZoom(window.innerWidth - 60))} />
          <Tile icon={Zap} label="Flash at the line" onClick={back(() => cmd.addBeatFx("flash"))} />
          <Tile icon={Plus} label="Beat at the line" onClick={back(() => cmd.addBeatAtPlayhead())} />
          <Tile icon={Rows3} label="Show empty rows" on={emptyRows} onClick={() => usePrefs.getState().set({ showEmptyRows: !emptyRows })} />
          <Tile icon={Shrink} label="Close gaps (other rows)" on={ripple} onClick={() => S().set({ rippleDelete: !ripple })} />
        </div>
      </Section>
    </div>
  );
}
