"use client";
import { AlertTriangle, CheckCircle2, Info, LifeBuoy } from "lucide-react";
import { useEditor } from "@/lib/editor/store";
import { Button, cn } from "@/components/ui";

export function Notices() {
  const notices = useEditor((s) => s.notices);
  return (
    <div data-notices
      // Phone: over the video, under the top bar, and taps go through them, so no button is ever covered.
      className="pointer-events-none fixed bottom-4 left-1/2 z-[95] flex -translate-x-1/2 flex-col items-center gap-2 max-md:bottom-auto max-md:top-[calc(56px+env(safe-area-inset-top))] max-md:w-[88vw] max-md:gap-1">
      {notices.map((n) => (
        <div
          key={n.id}
          className={cn(
            "flex max-w-md items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm shadow-2xl backdrop-blur max-md:max-w-full max-md:px-2.5 max-md:py-1.5 max-md:text-xs md:pointer-events-auto",
            n.kind === "error" ? "border-bad/40 bg-[#2a1116]/95 text-[#ffb4b4]" : n.kind === "ok" ? "border-ok/40 bg-[#0f2318]/95 text-[#b6f3cb]" : "border-line-2 bg-panel-2/95 text-fg",
          )}
        >
          {n.kind === "error" ? <AlertTriangle size={15} className="mt-0.5 shrink-0" /> : n.kind === "ok" ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <Info size={15} className="mt-0.5 shrink-0" />}
          {n.text}
        </div>
      ))}
    </div>
  );
}

export function RecoveryBanner() {
  const recovery = useEditor((s) => s.recovery);
  if (!recovery) return null;
  return (
    <div className="flex items-center gap-3 border-b border-warn/40 bg-warn/10 px-4 py-2 text-sm">
      <LifeBuoy size={16} className="text-warn" />
      <span className="flex-1">
        Found unsaved changes from {new Date(recovery.at).toLocaleString()} (the page closed before they were saved).
      </span>
      <Button size="sm" variant="primary" onClick={() => useEditor.getState().acceptRecovery()}>
        Recover
      </Button>
      <Button size="sm" variant="ghost" onClick={() => useEditor.getState().dismissRecovery()}>
        Discard
      </Button>
    </div>
  );
}
