"use client";
import { AiButton } from "./AiPanel";
import { AskButton } from "./AskSearch";
import { AlertCircle, ArrowLeft, Check, ChevronDown, CloudOff, Dices, Download, History, Keyboard, Loader2, MoreHorizontal, Play, Redo2, RefreshCw, Shuffle, Sparkles, Undo2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { newSeed } from "@/lib/engine/random";
import { applyStyleChoice, STYLES, STYLE_IDS } from "@/lib/engine/styles";
import { TRACK_IDS, hasPicture } from "@/lib/engine/project";
import { Logo } from "@/components/shell/Sidebar";
import { WorkerStatus } from "@/components/shell/WorkerStatus";
import { Button, cn, IconButton, Menu, Tip } from "@/components/ui";

const S = () => useEditor.getState();

function SaveStatus() {
  const state = useEditor((s) => s.saveState);
  const err = useEditor((s) => s.saveError);
  const last = useEditor((s) => s.lastSavedAt);
  const [ago, setAgo] = useState<number | null>(null);
  useEffect(() => {
    const upd = () => setAgo(last ? Math.round((Date.now() - last) / 60000) : null);
    const first = setTimeout(upd, 0);
    const t = setInterval(upd, 20000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [last]);
  const content =
    state === "saving" ? (
      <>
        <Loader2 size={12} className="animate-spin" /> Saving…
      </>
    ) : state === "dirty" ? (
      <>
        <span className="h-1.5 w-1.5 rounded-full bg-warn" /> Unsaved
      </>
    ) : state === "error" ? (
      <>
        <CloudOff size={12} className="text-bad" /> Save failed — retrying
      </>
    ) : (
      <>
        <Check size={12} className="text-ok" /> {ago === null ? "Saved" : ago < 1 ? "Saved just now" : `Saved ${ago} min ago`}
      </>
    );
  return (
    <Tip label={state === "error" ? err : "Projects autosave as you edit. Ctrl+S saves now."}>
      <button type="button" onClick={() => void S().saveNow()} className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-muted hover:bg-panel-3", state === "error" && "text-bad")}>
        {content}
      </button>
    </Tip>
  );
}

/** "Regenerate" and its variations, for the menu on wide screens and the phone's ⋯ panel. */
export function useRegenerateItems() {
  const project = useEditor((s) => s.project)!;
  const hasSel = useEditor((s) => s.selection.length > 0);
  const range = useEditor((s) => s.range);
  const hasClips = hasPicture(project.clips);

  const regenerate = (seed?: string) => {
    if (hasClips) S().saveVersion(`Before regenerate · ${new Date().toLocaleTimeString()}`);
    S().generate({ mode: "full", seed });
  };

  const rerollAll = (what: "motion" | "transition") => {
    const ids = project.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media" && !c.locked).map((c) => c.id);
    if (!ids.length) return;
    S().generate({ mode: "clips", clipIds: ids, reroll: { media: false, motion: what === "motion", transition: what === "transition" } });
  };

  if (project.steps)
    return [
      { label: hasClips ? "Make the reel again" : "Make my reel", hint: "Same way down", icon: <RefreshCw size={14} />, onSelect: () => regenerate() },
      { label: "New variation", hint: "Another way down, same look", icon: <Dices size={14} />, onSelect: () => regenerate(newSeed()), disabled: !hasClips },
    ];
  if (project.water)
    return [
      { label: hasClips ? "Make the reel again" : "Make my reel", hint: "With the photos and beats as they are now", icon: <RefreshCw size={14} />, onSelect: () => regenerate() },
      { label: "New variation", hint: "The drops fall in other places", icon: <Dices size={14} />, onSelect: () => regenerate(newSeed()), disabled: !hasClips },
    ];
  return [
            { label: hasClips ? "Regenerate entire edit" : "Generate my reel", hint: "Same seed — reproducible", icon: <RefreshCw size={14} />, onSelect: () => regenerate() },
            { label: "New variation", hint: "Fresh seed, same style", icon: <Dices size={14} />, onSelect: () => regenerate(newSeed()), disabled: !hasClips },
            { label: "Compare 3 styles", icon: <History size={14} />, onSelect: () => S().makeAlternatives(3) },
            { separator: true, label: "" },
            { label: "Regenerate selected clips", shortcut: "R", icon: <RefreshCw size={14} />, onSelect: cmd.regenerateSelected, disabled: !hasSel },
            { label: range ? "Regenerate selected section" : "Regenerate section at playhead", icon: <Shuffle size={14} />, onSelect: cmd.regenerateRange, disabled: !hasClips },
            { label: "Randomize all transitions", icon: <Dices size={14} />, onSelect: () => rerollAll("transition"), disabled: !hasClips },
            { label: "Randomize all motion", icon: <Dices size={14} />, onSelect: () => rerollAll("motion"), disabled: !hasClips },
            { separator: true, label: "" },
            ...(["auto", ...STYLE_IDS] as const).map((id) => ({
              label: `Restyle: ${id === "auto" ? "Auto" : STYLES[id].name}`,
              icon: <span className="block h-2 w-2 rounded-full" style={{ background: id === "auto" ? "#7c5cff" : STYLES[id].accent }} />,
              onSelect: () => {
                S().update((d) => applyStyleChoice(d.style, id));
                regenerate();
              },
            })),
  ];
}

const useExporting = () => useEditor((s) => Object.values(s.jobs).some((j) => j.type === "render" && j.projectId === s.project?.id && (j.status === "queued" || j.status === "running")));

/** Phone: back, undo, redo, everything else (⋯) and Export, each big enough for a finger. */
export function PhoneTopBar() {
  const project = useEditor((s) => s.project)!;
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const generating = useEditor((s) => s.generating);
  const more = useEditor((s) => s.mobilePanel === "more");
  const exporting = useExporting();
  return (
    <header data-phone-topbar className="flex h-[calc(48px+env(safe-area-inset-top))] shrink-0 items-center gap-0.5 border-b border-line bg-panel px-1.5 pt-[env(safe-area-inset-top)]">
      <Link href="/" aria-label="Back to the start screen" className="grid h-10 w-10 place-items-center rounded-md text-fg">
        <ArrowLeft size={20} />
      </Link>
      <IconButton size="lg" label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => S().undo()}>
        <Undo2 size={19} />
      </IconButton>
      <IconButton size="lg" label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => S().redo()}>
        <Redo2 size={19} />
      </IconButton>
      <span className="min-w-0 flex-1 truncate px-1 text-center text-xs text-faint">{project.name}</span>
      <IconButton size="lg" data-more-open label="More: screen shape, regenerate, AI editor, search" active={more} onClick={() => S().set({ mobilePanel: more ? "timeline" : "more", tool: null })}>
        {generating ? <Loader2 size={19} className="animate-spin" /> : <MoreHorizontal size={21} />}
      </IconButton>
      <Button variant="primary" className="ml-1 h-10 px-3" icon={exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} disabled={!hasPicture(project.clips)} onClick={() => S().set({ exportOpen: true })}>
        {exporting ? "Exporting…" : "Export"}
      </Button>
    </header>
  );
}

export function TopBar() {
  const project = useEditor((s) => s.project)!;
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const generating = useEditor((s) => s.generating);
  const exporting = useExporting();
  const pending = project.analysisStatus === "pending";
  const hasClips = hasPicture(project.clips);
  const regenerateItems = useRegenerateItems();

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-2 sm:gap-2 sm:px-3">
      <Tip label="Back to dashboard" side="bottom">
        <span>
          <Logo small />
        </span>
      </Tip>
      <input
        value={project.name}
        onChange={(e) => S().update((d) => void (d.name = e.target.value), { history: false })}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label="Project name"
        className="ml-1 w-24 min-w-0 truncate rounded-md sm:w-56 border border-transparent bg-transparent px-2 py-1 text-sm font-semibold outline-none hover:border-line focus:border-accent focus:bg-panel-2"
      />
      <div className="hidden sm:block">
        <SaveStatus />
      </div>
      <div className="flex items-center sm:ml-2">
        <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => S().undo()}>
          <Undo2 size={16} />
        </IconButton>
        <IconButton label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => S().redo()}>
          <Redo2 size={16} />
        </IconButton>
      </div>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <AskButton />
        <AiButton />
        <div className="hidden items-center gap-2 md:flex">
          <WorkerStatus compact />
          <IconButton label="Keyboard shortcuts (?)" onClick={() => S().set({ shortcutsOpen: true })}>
            <Keyboard size={16} />
          </IconButton>
        </div>
        <Button variant="ghost" size="sm" icon={<Sparkles size={14} />} onClick={() => S().set({ wizardOpen: true })} aria-label="Guided setup">
          <span className="hidden lg:inline">Guided setup</span>
        </Button>
        <Menu
          align="end"
          trigger={
            <Button variant="secondary" size="sm" disabled={generating || pending} icon={generating ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}>
              <span className="hidden sm:inline">{hasClips ? "Regenerate" : "Generate"}</span>
              <ChevronDown size={13} />
            </Button>
          }
          items={regenerateItems}
        />
        <div className="hidden md:block">
        <Tip label="Play from the start in full screen">
          <Button
            variant="secondary"
            size="sm"
            icon={<Play size={14} />}
            disabled={!hasClips}
            onClick={() => {
              S().setTime(0);
              S().setPlaying(true);
              document.querySelector<HTMLElement>("[data-preview-root]")?.requestFullscreen?.().catch(() => {});
            }}
          >
            Preview
          </Button>
        </Tip>
        </div>
        <Button variant="primary" size="sm" icon={exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} disabled={!hasClips} onClick={() => S().set({ exportOpen: true })}>
          {exporting ? "Exporting…" : "Export"}
        </Button>
      </div>
      {project.analysisStatus === "error" && (
        <Tip label={project.analysisError}>
          <AlertCircle size={16} className="text-bad" />
        </Tip>
      )}
    </header>
  );
}
