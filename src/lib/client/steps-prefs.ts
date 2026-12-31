"use client";
/** What a "Beat Steps" reel takes over from the last one: the whole look and the length. The song and the title are new every time. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { looksOf, newSteps, withPreset } from "@/lib/engine/beat-steps";
import { FLOOR_MAX } from "@/lib/engine/beat-steps-story";
import type { BeatStepsLook, BeatStepsSetup, Project, StyleSettings } from "@/lib/engine/types";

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
  // Another photo every time; the tower goes on, with another look when that is wanted.
  if (look.hidden) look.hidden = { ...look.hidden, photo: null, text: "" };
  if (look.floor?.on) {
    look.floor = { ...look.floor, n: Math.min(FLOOR_MAX, look.floor.n + 1) };
    if (look.floor.fresh) return { ...fresh, ...setup, ...nextLook(look, setup.preset ?? null), title: "" };
  }
  return { ...fresh, ...setup, look, title: "" };
}

/** The ready look after this one. A ball with the user's own photo stays that. */
function nextLook(look: BeatStepsLook, preset: string | null): Pick<BeatStepsSetup, "look" | "preset"> {
  const list = looksOf(look.style);
  const { id } = list[(list.findIndex((l) => l.id === preset) + 1) % list.length];
  const next = withPreset(look, id);
  return { look: look.ball === "photo" ? { ...next, ball: look.ball, ballColors: look.ballColors } : next, preset: id };
}

/** The song part the last reel used; the best part of the song the first time. */
export const nextStepsStyle = (): StepsPrefs["style"] => ({ songPart: "best", ...useStepsPrefs.getState().style });

/** The tower was changed on a reel that is already on the timeline: the next one goes on from there. */
export function rememberFloor(p: Project): void {
  const { setup } = useStepsPrefs.getState();
  const floor = p.steps?.look.floor;
  if (!setup?.look?.style) rememberSteps(p);
  else {
    // A tower has one ball and its own scene.
    const { pair, place } = setup.look;
    const off = floor?.on ? { ...(pair && { pair: { ...pair, on: false } }), ...(place && { place: { ...place, on: false } }) } : {};
    useStepsPrefs.setState({ setup: { ...setup, look: { ...setup.look, ...off, floor } } });
  }
}

/** Called when a reel is made. */
export function rememberSteps(p: Project): void {
  if (!p.steps) return;
  const { title: _title, ...setup } = p.steps;
  useStepsPrefs.setState({ setup, style: { reelLength: p.style.reelLength, songPart: p.style.songPart ?? "best" } });
}
