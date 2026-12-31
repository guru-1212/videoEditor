"use client";
import { ArrowRight, Search, Wand2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { useIsMobile } from "@/lib/client/media-query";
import { usePrefs } from "@/lib/client/prefs";
import { cmd } from "@/lib/editor/commands";
import { HELP, POPULAR, searchHelp, type HelpAction, type HelpEntry } from "@/lib/editor/help";
import { useEditor } from "@/lib/editor/store";
import { TRY_KEY } from "@/lib/releases";
import { projectBuildUps } from "@/lib/engine/beat-fill";
import { ACCEPT } from "@/lib/engine/formats";
import { TRACK_IDS, hasPicture } from "@/lib/engine/project";
import type { ClipEffectType, MotionPreset } from "@/lib/engine/types";
import { Button, cn, IconButton, Modal } from "@/components/ui";
import { askUsesFor, fillWithUses } from "./MediaUses";

const S = useEditor.getState;

/** Open the phone's file picker straight away (must run inside the tap), then add what was picked. */
function uploadPicked() {
  const el = document.createElement("input");
  el.type = "file";
  el.multiple = true;
  el.accept = ACCEPT.media;
  el.onchange = () => {
    const files = el.files ? [...el.files] : [];
    if (files.length) void S().upload(files).then(askUsesFor);
  };
  el.click();
}

export const useAsk = create<{ open: boolean }>(() => ({ open: false }));

/** The photo/video clips to work on: the selected ones, else the one under the white line (selected for you). */
function targetClips(): string[] {
  const st = S();
  const p = st.project;
  if (!p) return [];
  const sel = p.clips.filter((c) => st.selection.includes(c.id) && c.type === "media").map((c) => c.id);
  if (sel.length) return sel;
  const under = p.clips.find((c) => c.trackId === TRACK_IDS.main && c.type === "media" && st.time >= c.start - 1e-3 && st.time < c.start + c.duration);
  if (!under) return [];
  st.select([under.id]);
  return [under.id];
}

/** Make the thing the search points at glow (the first visible match). */
function glow(selector: string, tries = 8) {
  const el = [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.offsetParent !== null || e.getClientRects().length > 0);
  if (!el) {
    if (tries > 0) setTimeout(() => glow(selector, tries - 1), 150);
    return;
  }
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("help-glow");
  void el.offsetWidth;
  el.classList.add("help-glow");
  setTimeout(() => el.classList.remove("help-glow"), 3800);
}

function clipEffect(type: ClipEffectType, label: string): string {
  const ids = targetClips();
  if (!ids.length) return "Tap a photo on the timeline first (or move the white line onto one).";
  S().update((d) => {
    for (const c of d.clips) {
      if (!ids.includes(c.id)) continue;
      const e = c.effects.find((x) => x.type === type);
      if (e) {
        e.enabled = true;
        if (e.amount <= 0) e.amount = 0.6;
      } else c.effects.push({ id: `fx_${Date.now().toString(36)}_${c.id.slice(-4)}`, type, enabled: true, amount: 0.6 });
    }
  });
  S().set({ inspectorTab: "fx" });
  return `${label} is on for ${ids.length === 1 ? "this photo" : `${ids.length} clips`}, from start to end. Change the amount in FX.`;
}

function motion(preset: MotionPreset): string {
  const ids = targetClips();
  if (!ids.length) return "Tap a photo on the timeline first.";
  cmd.applyMotion(preset, 1, ids);
  return "Done. Try other moves in Motion.";
}

/** "Do it": runs the action; returns a message for the user (or nothing). */
export function runHelpAction(id: HelpAction): string | void {
  const st = S();
  switch (id) {
    case "pickMedia":
      uploadPicked();
      return;
    case "fillUses":
      return fillWithUses() ?? undefined;
    case "fillBeats":
      cmd.fillBeats("match");
      return;
    case "allBuildUps": {
      const p = st.project;
      if (!p?.analysis) return "Add a song first.";
      const list = projectBuildUps(p).filter((b) => b.end > 0);
      if (!list.length) return "No drum rolls or build-ups found in this part of the song.";
      for (const b of list) cmd.addBuildUp(Math.max(0, b.start), b.end);
      return `Shake + zoom added on ${list.length} build-up${list.length === 1 ? "" : "s"}, each with a punch on the drop.`;
    }
    case "beatFlash":
      return void cmd.addBeatFx("flash");
    case "beatZoom":
      return void cmd.addBeatFx("zoomPunch");
    case "beatShake":
      return void cmd.addBeatFx("shake");
    case "beatRgb":
      return void cmd.addBeatFx("rgbSplit");
    case "beatStrobe":
      return void cmd.addBeatFx("strobe");
    case "blurStart":
      return void cmd.blurStart(4);
    case "beatBlur":
      return void cmd.addBeatFx("blurPulse");
    case "beatLetterbox":
      return void cmd.addBeatFx("letterbox");
    case "clipShake":
      return clipEffect("shake", "Shake");
    case "clipGlow":
      return clipEffect("glow", "Glow");
    case "clipRgb":
      return clipEffect("rgbSplit", "RGB split");
    case "clipBlur":
      return clipEffect("motionBlur", "Motion blur");
    case "clipPixelate":
      return clipEffect("pixelate", "Pixelate");
    case "motionKenBurns":
      return motion("kenBurns");
    case "motionZoomIn":
      return motion("zoomIn");
    case "copyLeft":
    case "copyRight": {
      const ids = targetClips();
      if (!ids.length) return "Tap a photo on the timeline first.";
      cmd.copyFromNeighbor(id === "copyLeft" ? -1 : 1, ids);
      return;
    }
    case "addText":
      cmd.addText({ content: "YOUR TITLE", font: "Anton", size: 0.09, weight: 400, uppercase: true, animation: "pop", letterSpacing: 0.02 }, 2.5);
      return "Title added at the white line. Tap it to type your words.";
    case "regenerate":
    case "variation": {
      if (!st.project?.analysis) return "Add a song and photos first.";
      if (hasPicture(st.project.clips)) st.saveVersion(`Before regenerate · ${new Date().toLocaleTimeString()}`);
      st.generate(id === "variation" ? { mode: "full", seed: Math.random().toString(36).slice(2, 8) } : { mode: "full" });
      return;
    }
    case "compare":
      if (st.project?.water) return "For water drops, use New variation, or change the strength.";
      if (st.project?.steps) return "For a falling ball, use New variation, or pick another look.";
      st.makeAlternatives(3);
      return;
    case "undo":
      st.undo();
      return;
    case "redo":
      st.redo();
      return;
    case "export":
      st.set({ exportOpen: true });
      return;
    case "wizard":
      st.set({ wizardOpen: true });
      return;
    case "beatFxStep":
      // 13 = the guided setup's Beat FX step.
      st.update((d) => void (d.wizardStep = 13), { history: false });
      st.set({ wizardOpen: true });
      return;
    case "randomTransitions":
      cmd.randomizeTransitions(true);
      return;
    case "split":
      cmd.splitAtPlayhead();
      return;
    case "duplicate":
      if (!st.selection.length) return "Tap a clip first.";
      cmd.duplicateSelected();
      return;
    case "delete":
      if (!st.selection.length) return "Tap a clip first.";
      cmd.deleteSelected();
      return;
    case "trimStart":
    case "trimEnd":
      cmd.trimMainAtPlayhead(id === "trimStart" ? "start" : "end");
      return;
    case "lock":
      if (!targetClips().length) return "Tap a clip first.";
      cmd.toggleLock();
      return;
    case "watermark": {
      const name = usePrefs.getState().watermarkText.trim();
      if (!name) return "Type your name in the box (it is remembered for the next reels).";
      st.update((d) => void (d.settings.watermark = { text: name, corner: true, endCard: true, position: d.settings.watermark?.position ?? "tl" }));
      return `“${name}” is on: small in a corner, and an end card in the last 1.5 s.`;
    }
    case "everyBeat":
      if (!st.project?.analysis) return "Add a song first.";
      st.saveVersion(`Before new cut speed · ${new Date().toLocaleTimeString()}`);
      st.update((d) => void (d.style.cutEvery = 1));
      st.generate({ mode: "full" });
      return "Re-cutting with a new shot on every beat…";
    case "addBeat":
      cmd.addBeatAtPlayhead();
      return "Beat added at the white line.";
    case "preview":
      st.setTime(0);
      st.setPlaying(true);
      return;
    case "resetRows":
      usePrefs.getState().set({ trackOrder: [], rowSize: {} });
      return "Rows are back in the usual order.";
  }
}

/** Search button for the top bar. */
export function AskButton() {
  return (
    <IconButton label="Ask: find any feature" data-ask-open onClick={() => useAsk.setState({ open: true })}>
      <Search size={16} />
    </IconButton>
  );
}

export function AskSearch() {
  const open = useAsk((s) => s.open);
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const mobile = useIsMobile();
  const router = useRouter();
  const results = useMemo(() => (q.trim() ? searchHelp(q) : POPULAR), [q]);
  const close = () => {
    useAsk.setState({ open: false });
    setQ("");
  };
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 50);
  }, [open]);

  const showMe = (e: HelpEntry) => {
    close();
    const st = S();
    if (e.go.page) {
      void st.saveNow();
      router.push(e.go.page);
      return;
    }
    if (e.go.clear) st.select([]);
    if (e.go.clip && !targetClips().length) {
      st.set({ mobilePanel: "timeline" });
      st.notify("Tap a photo on the timeline first, then ask again.");
      glow('[data-row="v1"]');
      return;
    }
    const patch: Parameters<typeof st.set>[0] = {};
    if (e.go.left) patch.leftTab = e.go.left;
    if (e.go.inspector && e.go.inspector !== "project") patch.inspectorTab = e.go.inspector;
    if (mobile && e.go.tool) {
      st.set({ mobilePanel: "timeline" });
      cmd.openTool(e.go.tool);
    } else if (mobile) patch.mobilePanel = e.go.panel ?? (e.go.left ? "media" : e.go.inspector ? "edit" : st.mobilePanel);
    st.set(patch);
    st.notify(e.say);
    if (e.go.target) setTimeout(() => glow(e.go.target!), 200);
  };

  // Opened from What's new › Show me: point at that feature once the reel is open.
  const projectId = useEditor((s) => s.project?.id);
  const showRef = useRef(showMe);
  useEffect(() => {
    showRef.current = showMe;
  });
  useEffect(() => {
    if (!projectId || !sessionStorage.getItem(TRY_KEY)) return;
    const t = setTimeout(() => {
      const id = sessionStorage.getItem(TRY_KEY);
      sessionStorage.removeItem(TRY_KEY);
      if (id === "ask") useAsk.setState({ open: true });
      else {
        const e = HELP.find((h) => h.id === id);
        if (e) showRef.current(e);
      }
    }, 700);
    return () => clearTimeout(t);
  }, [projectId]);

  const doIt = (e: HelpEntry) => {
    close();
    const msg = runHelpAction(e.act!.id);
    if (msg) S().notify(msg);
    // Show where it lives too, so next time it can be found without asking.
    if (e.go.target && !e.go.page) {
      const st = S();
      const patch: Parameters<typeof st.set>[0] = {};
      if (e.go.left) patch.leftTab = e.go.left;
      if (e.go.inspector && e.go.inspector !== "project") patch.inspectorTab = e.go.inspector;
      st.set(patch);
      if (mobile && e.go.tool && st.selection.length) {
        st.set({ mobilePanel: "timeline" });
        cmd.openTool(e.go.tool);
      }
      setTimeout(() => glow(e.go.target!), 250);
    }
  };

  return (
    <Modal open={open} onOpenChange={(o) => !o && close()} title="Ask Reel Studio" description="Type what you want to do, in your own words." className="w-[min(560px,96vw)]">
      <div data-ask className="space-y-2 p-3 sm:p-4">
        <div className="flex items-center gap-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 focus-within:border-accent">
          <Search size={15} className="shrink-0 text-faint" />
          <input
            ref={input}
            data-ask-input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && results[0]) (results[0].act ? doIt : showMe)(results[0]);
            }}
            placeholder="e.g. shake whole photo, add my name, save video"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
          {q && (
            <button type="button" aria-label="Clear" onClick={() => setQ("")} className="text-faint hover:text-fg">
              <X size={14} />
            </button>
          )}
        </div>
        {!q.trim() && <p className="px-1 text-[11px] text-faint">Popular:</p>}
        {q.trim() && !results.length && (
          <p data-ask-empty className="px-1 py-3 text-center text-xs text-muted">
            Nothing found. Try simple words like “shake”, “text”, “song”, “save”, “name”, “beats”.
          </p>
        )}
        <ul className="max-h-[56dvh] space-y-1.5 overflow-y-auto">
          {results.map((e) => (
            <li key={e.id} data-ask-result={e.id} className="rounded-lg border border-line bg-panel-2 p-2.5">
              <p className="text-[13px] font-medium text-fg">{e.title}</p>
              <p className="mt-0.5 text-[11px] text-accent-2">{e.where}</p>
              <p className="mt-1 text-[11px] text-muted">{e.say}</p>
              <div className={cn("mt-2 grid gap-1.5", e.act ? "grid-cols-2" : "grid-cols-1")}>
                <Button size="sm" variant="outline" icon={<ArrowRight size={13} />} data-ask-show onClick={() => showMe(e)}>
                  Show me
                </Button>
                {e.act && (
                  <Button size="sm" variant="primary" icon={<Wand2 size={13} />} data-ask-do onClick={() => doIt(e)}>
                    {e.act.label}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="px-1 text-[10px] text-faint">Works offline. {HELP.length} features. Nothing you type leaves your phone.</p>
      </div>
    </Modal>
  );
}
