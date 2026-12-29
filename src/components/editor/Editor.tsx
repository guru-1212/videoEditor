"use client";
import { AlertTriangle, ArrowLeft, ChevronDown, ChevronUp, Film, Images, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "@/lib/client/media-query";
import { usePrefs } from "@/lib/client/prefs";
import { installUnloadSave, useEditor, type MobilePanel } from "@/lib/editor/store";
import { Button, cn, Spinner, TipProvider } from "@/components/ui";
import { ClipToolBar, ClipToolSheet } from "./ClipTools";
import { ExportDialog } from "./ExportDialog";
import { Inspector } from "./Inspector";
import { LeftPanel } from "./LeftPanel";
import { UsesSheet } from "./MediaUses";
import { importSharedFromUrl } from "./shared-import";
import { AskSearch } from "./AskSearch";
import { AiPanel } from "./AiPanel";
import { Notices, RecoveryBanner } from "./Notices";
import { Preview } from "./Preview";
import { ShortcutsDialog, useShortcuts } from "./Shortcuts";
import { Timeline } from "./Timeline";
import { TRY_KEY } from "@/lib/releases";
import { TopBar } from "./TopBar";
import { VariantBar } from "./VariantBar";
import { Wizard } from "./Wizard";

export function Editor({ id }: { id: string }) {
  const loaded = useEditor((s) => s.project?.id === id);
  const loadError = useEditor((s) => s.loadError);
  const [timelineH, setTimelineH] = useState(300);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const mobile = useIsMobile();

  useEffect(() => {
    const prefs = usePrefs.getState();
    void useEditor
      .getState()
      .load(id)
      .then(() => {
        const st = useEditor.getState();
        st.set({ snapping: prefs.snapping });
        // Opened from What's new › Show me: point at the feature instead of starting the guided setup.
        const trying = typeof sessionStorage !== "undefined" && !!sessionStorage.getItem(TRY_KEY);
        if (st.project && st.project.clips.length === 0 && !trying) st.set({ wizardOpen: prefs.showWizard });
        // Photos/videos shared from the gallery to the app (Share → Reel Studio).
        void importSharedFromUrl();
      });
    const off = installUnloadSave();
    return () => {
      off();
      // load() resets state itself; resetting here would race with a remount (StrictMode).
      void useEditor.getState().saveNow();
    };
  }, [id]);

  useShortcuts();

  if (loadError)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <AlertTriangle size={28} className="text-bad" />
        <p className="font-medium">Couldn’t open this project</p>
        <p className="text-sm text-muted">{loadError}</p>
        <Link href="/projects">
          <Button icon={<ArrowLeft size={15} />}>Back to projects</Button>
        </Link>
      </div>
    );
  if (!loaded)
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="h-6 w-6" />
      </div>
    );

  const dialogs = (
    <>
      <Wizard />
      <UsesSheet />
      <AskSearch />
      <AiPanel />
      <ExportDialog />
      <ShortcutsDialog />
      <Notices />
    </>
  );

  if (mobile)
    return (
      <TipProvider>
        <MobileEditor />
        {dialogs}
      </TipProvider>
    );

  return (
    <TipProvider>
      <div className="flex h-full flex-col">
        <TopBar />
        <RecoveryBanner />
        <VariantBar />
        <div className="flex min-h-0 flex-1">
          <LeftPanel />
          <Preview />
          <Inspector />
        </div>
        <div
          className="h-1.5 shrink-0 cursor-row-resize bg-line/40 transition-colors hover:bg-accent/60"
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, h: timelineH };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => drag.current && setTimelineH(Math.max(170, Math.min(window.innerHeight * 0.65, drag.current.h - (e.clientY - drag.current.y))))}
          onPointerUp={() => (drag.current = null)}
        />
        <div style={{ height: timelineH }} className="shrink-0">
          <Timeline />
        </div>
      </div>
      {dialogs}
    </TipProvider>
  );
}

const MOBILE_TABS: { value: MobilePanel; label: string; icon: typeof Film }[] = [
  { value: "timeline", label: "Timeline", icon: Film },
  { value: "media", label: "Media & style", icon: Images },
  { value: "edit", label: "Edit", icon: SlidersHorizontal },
];

/** Smallest / largest height of the phone panel, in % of the screen. */
const PANEL_MIN = 16;
const PANEL_MAX = 78;

/**
 * Bar on top of the phone panel: drag it up for more room to edit (smaller preview), down for a
 * bigger preview. A tap folds the panel small, or opens it back to its last size.
 */
function PanelHandle() {
  const drag = useRef<{ y0: number; h0: number; moved: boolean } | null>(null);
  const small = usePrefs((s) => s.mobilePanelH <= PANEL_MIN + 2);
  return (
    <div
      data-panel-handle
      role="separator"
      aria-orientation="horizontal"
      aria-label={small ? "Show more of the timeline" : "Make the timeline smaller"}
      className="flex h-4 shrink-0 cursor-row-resize touch-none items-center justify-center bg-panel"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y0: e.clientY, h0: usePrefs.getState().mobilePanelH, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (!d.moved && Math.abs(e.clientY - d.y0) < 6) return;
        d.moved = true;
        // Follow the finger: moving up by 10% of the screen makes the panel 10% taller.
        const h = d.h0 + ((d.y0 - e.clientY) / window.innerHeight) * 100;
        usePrefs.getState().set({ mobilePanelH: Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, h))) });
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const p = usePrefs.getState();
        if (d.moved) {
          if (p.mobilePanelH > PANEL_MIN + 2) p.set({ mobilePanelOpenH: p.mobilePanelH });
          return;
        }
        // Tap: fold small, or open back to the last size.
        p.set({ mobilePanelH: p.mobilePanelH <= PANEL_MIN + 2 ? Math.max(30, p.mobilePanelOpenH) : PANEL_MIN });
      }}
      onPointerCancel={() => (drag.current = null)}
    >
      <span className="flex items-center gap-1 text-faint">
        <span className="h-1 w-10 rounded-full bg-line-2" />
        {small ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </span>
    </div>
  );
}

/** Phone layout: preview on top, one full-width panel below, panel switcher at thumb reach. */
function MobileEditor() {
  const panelH = usePrefs((s) => s.mobilePanelH);
  const panel = useEditor((s) => s.mobilePanel);
  const selCount = useEditor((s) => s.selection.length);
  // Like other phone editors: tapping a clip swaps the tabs for that clip's tools.
  const tools = panel === "timeline" && selCount > 0;
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <RecoveryBanner />
      <VariantBar />
      <div className="flex min-h-[140px] flex-1">
        <Preview />
      </div>
      <div className="flex shrink-0 flex-col border-t border-line" style={{ height: `${panelH}dvh` }}>
        <PanelHandle />
        <div className="relative min-h-0 flex-1">
          {panel === "timeline" && <Timeline />}
          {tools && <ClipToolSheet />}
          {panel === "media" && <LeftPanel />}
          {panel === "edit" && <Inspector />}
        </div>
        <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
          {tools && <ClipToolBar />}
          {!tools && MOBILE_TABS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => useEditor.getState().set({ mobilePanel: value })}
              className={cn("relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium", panel === value ? "text-fg" : "text-faint")}
            >
              <Icon size={18} className={panel === value ? "text-accent-2" : undefined} />
              {label}
              {value === "edit" && selCount > 0 && (
                <span className="absolute right-[calc(50%-22px)] top-1 rounded-full bg-accent px-1 text-[9px] leading-[14px] text-white">{selCount}</span>
              )}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
