"use client";
/** What a "Beat Steps" reel takes over from the last one: the whole look and the length. The song and the title are new every time. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newSteps } from "@/lib/engine/beat-steps";
import type { BeatStepsSetup, Project, StyleSettings } from "@/lib/engine/types";

interface StepsPrefs {
  setup: Partial<BeatStepsSetup> | null;
  style: Partial<Pick<StyleSettings, "reelLength" | "songPart">>;
}

const useStepsPrefs = create<StepsPrefs>()(persist((): StepsPrefs => ({ setup: null, style: {} }), { name: "reel-steps", version: 1 }));

export function nextSteps(): BeatStepsSetup {
  const { setup } = useStepsPrefs.getState();
  const fresh = newSteps();
  if (!setup) return fresh;
  const look = { ...fresh.look, ...setup.look };
  // The next reel has no video of its own yet; the correction of the beats belongs to one song.
  if (look.wall === "video") look.wall = "plain";
  delete look.shift;
  // Before 1.0.64 there was only the flat look: the next reel is in 3D, with a 3D look.
  if (!setup.look?.style) return { ...fresh, ...setup, look: { ...fresh.look, ...(({ words, name, nameGrid, logoGrid, photo, loop, burst, way, ending }) => ({ words, name, nameGrid, logoGrid, photo, loop, burst, way, ending }))(look) }, preset: fresh.preset, title: "" };
  return { ...fresh, ...setup, look, title: "" };
}

/** The song part the last reel used; the best part of the song the first time. */
export const nextStepsStyle = (): StepsPrefs["style"] => ({ songPart: "best", ...useStepsPrefs.getState().style });

/** Called when a reel is made. */
export function rememberSteps(p: Project): void {
  if (!p.steps) return;
  const { title: _title, ...setup } = p.steps;
  useStepsPrefs.setState({ setup, style: { reelLength: p.style.reelLength, songPart: p.style.songPart ?? "best" } });
}
