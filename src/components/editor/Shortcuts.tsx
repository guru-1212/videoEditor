"use client";
import { usePrefs } from "@/lib/client/prefs";
import { useEffect } from "react";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { timelineBeats, timelineEnd } from "@/lib/engine/timeline-ops";
import { Kbd, Modal } from "@/components/ui";

const S = () => useEditor.getState();

export const SHORTCUTS: [string, string][] = [
  ["Space", "Play / pause"],
  ["← / →", "Previous / next frame (Shift: 1 second)"],
  ["↑ / ↓", "Previous / next beat"],
  ["Home / End", "Go to start / end"],
  ["S", "Split at playhead"],
  ["Delete", "Delete selection (Shift: close the gap)"],
  ["Ctrl+D", "Duplicate"],
  ["Ctrl+A", "Select all"],
  ["Esc", "Clear selection"],
  ["L", "Lock / unlock (locked clips survive regeneration)"],
  ["R", "Regenerate selected clips"],
  ["Alt+← / Alt+→", "Nudge selection by one frame"],
  ["[ / ]", "Swap selected clip with previous / next"],
  ["B", "Add a beat marker at the playhead"],
  ["T", "Add text at the playhead"],
  ["+ / −", "Zoom timeline"],
  ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
  ["Ctrl+S", "Save now"],
  ["Ctrl+E", "Export"],
  ["F", "Full-screen preview"],
  ["?", "This list"],
];

function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable;
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector("[role=dialog]")) return;
      const st = S();
      const p = st.project;
      if (!p) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      const fps = p.settings.fps;
      const handled = () => e.preventDefault();

      if (mod && k.toLowerCase() === "z") return handled(), e.shiftKey ? st.redo() : st.undo();
      if (mod && k.toLowerCase() === "y") return handled(), st.redo();
      if (mod && k.toLowerCase() === "s") return handled(), void st.saveNow();
      if (mod && k.toLowerCase() === "d") return handled(), cmd.duplicateSelected();
      if (mod && k.toLowerCase() === "a") return handled(), cmd.selectAll();
      if (mod && k.toLowerCase() === "e") return handled(), st.set({ exportOpen: true });
      if (mod) return;

      switch (k) {
        case " ":
          handled();
          return st.setPlaying(!st.playing);
        case "ArrowLeft":
          handled();
          if (e.altKey) return cmd.nudge(-1 / fps);
          return st.setTime(st.time - (e.shiftKey ? 1 : 1 / fps));
        case "ArrowRight":
          handled();
          if (e.altKey) return cmd.nudge(1 / fps);
          return st.setTime(st.time + (e.shiftKey ? 1 : 1 / fps));
        case "ArrowUp":
        case "ArrowDown": {
          handled();
          const beats = timelineBeats(p).map((b) => b.t);
          const t = st.time;
          const next = k === "ArrowDown" ? beats.find((b) => b > t + 1e-3) : [...beats].reverse().find((b) => b < t - 1e-3);
          if (next !== undefined) st.setTime(next);
          return;
        }
        case "Home":
          handled();
          return st.setTime(0);
        case "End":
          handled();
          return st.setTime(timelineEnd(p.clips));
        case "Delete":
        case "Backspace":
          handled();
          if (cmd.deleteSelectedBeats()) return;
          // Shift does the other of the main row's two ways (leave a gap / close it).
          return cmd.deleteSelected(e.shiftKey ? (usePrefs.getState().closeMainGaps ? "gap" : "refit") : undefined);
        case "Escape":
          return st.set({ selection: [], selectedBeats: [], range: null, selectedKeyframe: null });
        case "?":
          return st.set({ shortcutsOpen: true });
      }
      switch (k.toLowerCase()) {
        case "s":
          handled();
          return cmd.splitAtPlayhead();
        case "l":
          handled();
          return st.selectedBeats.length ? cmd.toggleBeatLock() : cmd.toggleLock();
        case "r":
          handled();
          return cmd.regenerateSelected();
        case "b":
          handled();
          return cmd.addBeatAtPlayhead();
        case "t":
          handled();
          return cmd.addText();
        case "f":
          handled();
          return document.querySelector<HTMLElement>("[data-preview-root]")?.requestFullscreen?.();
        case "[":
          return cmd.swapWith(-1);
        case "]":
          return cmd.swapWith(1);
        case "=":
        case "+":
          return st.set({ zoom: Math.min(600, st.zoom * 1.25) });
        case "-":
        case "_":
          return st.set({ zoom: Math.max(8, st.zoom / 1.25) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function ShortcutsDialog() {
  const open = useEditor((s) => s.shortcutsOpen);
  return (
    <Modal open={open} onOpenChange={(o) => S().set({ shortcutsOpen: o })} title="Keyboard shortcuts">
      <div className="grid grid-cols-1 gap-x-6 gap-y-2 p-5 sm:grid-cols-2">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted">{what}</span>
            <span className="flex shrink-0 gap-1">
              {keys.split(" / ").map((x) => (
                <Kbd key={x}>{x}</Kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
