"use client";
import { AlertTriangle, ArrowLeft, Film, Images, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "@/lib/client/media-query";
import { usePrefs } from "@/lib/client/prefs";
import { installUnloadSave, useEditor, type MobilePanel } from "@/lib/editor/store";
import { Button, cn, Spinner, TipProvider } from "@/components/ui";
import { ExportDialog } from "./ExportDialog";
import { Inspector } from "./Inspector";
import { LeftPanel } from "./LeftPanel";
import { Notices, RecoveryBanner } from "./Notices";
import { Preview } from "./Preview";
import { ShortcutsDialog, useShortcuts } from "./Shortcuts";
import { Timeline } from "./Timeline";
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
        if (st.project && st.project.clips.length === 0) st.set({ wizardOpen: prefs.showWizard });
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

/** Phone layout: preview on top, one full-width panel below, panel switcher at thumb reach. */
function MobileEditor() {
  const panel = useEditor((s) => s.mobilePanel);
  const selCount = useEditor((s) => s.selection.length);
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <RecoveryBanner />
      <VariantBar />
      <div className="flex min-h-[200px] flex-1">
        <Preview />
      </div>
      <div className="flex h-[44dvh] shrink-0 flex-col border-t border-line">
        <div className="min-h-0 flex-1">
          {panel === "timeline" && <Timeline />}
          {panel === "media" && <LeftPanel />}
          {panel === "edit" && <Inspector />}
        </div>
        <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
          {MOBILE_TABS.map(({ value, label, icon: Icon }) => (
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
