"use client";
/** What a "Beat Steps" reel takes over from the last one: the whole look and the length. The song and the title are new every time. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { firstSteps, looksOf, newSteps, withPreset } from "@/lib/engine/beat-steps";
import { roomForToys } from "@/lib/engine/beat-steps-figures";
import { FLOOR_MAX } from "@/lib/engine/beat-steps-story";
import type { BeatStepsLook, BeatStepsSetup, Project, StyleSettings } from "@/lib/engine/types";

interface StepsPrefs {
  setup: Partial<BeatStepsSetup> | null;
  style: Partial<Pick<StyleSettings, "reelLength" | "songPart">>;
}

/**
 * Before 1.0.71 everything started much brighter. What was remembered of it would come back with every
 * new reel: the next one starts soft, with the user's own name, logo, photos and length.
 */
export function softer(old: StepsPrefs, version: number): StepsPrefs {
  const look = old?.setup?.look;
  // (Without a style it is from before 1.0.64; nextSteps() starts that one anew.)
  if (version >= 2 || !look?.style) return old;
  const fresh = newSteps().look;
  const id = look.style === "3d" ? "tubes" : (old.setup!.preset ?? "night");
  const next = withPreset({ ...look, ballSize: fresh.ballSize }, looksOf(look.style).some((l) => l.id === id) ? id : "night");
  return { ...old, setup: { ...old.setup, look: look.ball === "photo" ? { ...next, ball: look.ball, ballColors: look.ballColors } : next, preset: id } };
}

const useStepsPrefs = create<StepsPrefs>()(persist((): StepsPrefs => ({ setup: null, style: {} }), { name: "reel-steps", version: 2, migrate: (old, version) => softer(old as StepsPrefs, version) }));

export function nextSteps(): BeatStepsSetup {
  const { setup: old } = useStepsPrefs.getState();
  const fresh = newSteps();
  if (!old) return firstSteps();
  // "Auto" was only what every reel started with: once it becomes the beats. From then on it is the user's own choice.
  const setup = { ...old, ...(old.on === "auto" && !old.mainBeats && { on: fresh.on }), mainBeats: true };
  const look = { ...fresh.look, ...setup.look };
  // The next reel has no video of its own yet; the correction of the beats belongs to one song.
  if (look.wall === "video") look.wall = "plain";
  delete look.shift;
  // Before 1.0.64 there was only the flat look: the next reel is in 3D, with a 3D look.
  const first = firstSteps();
  if (!setup.look?.style) return { ...first, ...setup, look: { ...first.look, ...(({ words, name, nameGrid, logoGrid, photo, loop, burst, way, ending }) => ({ words, name, nameGrid, logoGrid, photo, loop, burst, way, ending }))(look) }, preset: first.preset, title: "" };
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
  // (Figures have no room in the tower: nobody would see that look.)
  const list = looksOf(look.style).filter((l) => l.look.step !== "toy" || roomForToys(look));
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

/** The name on the wall was changed: the next reel starts with it. */
export function rememberSign(p: Project): void {
  const { setup } = useStepsPrefs.getState();
  const sign = p.steps?.look.sign;
  // (Before the first reel is made there is nothing to add it to: it is kept with that one.)
  if (sign && setup?.look?.style) useStepsPrefs.setState({ setup: { ...setup, look: { ...setup.look, sign } } });
}

/** Called when a reel is made. */
export function rememberSteps(p: Project): void {
  if (!p.steps) return;
  const { title: _title, ...setup } = p.steps;
  useStepsPrefs.setState({ setup, style: { reelLength: p.style.reelLength, songPart: p.style.songPart ?? "best" } });
}
