"use client";
/** "Backlight": the looks the user saved, and the last one used, which the next reel starts with. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newBack, newBacklight } from "@/lib/engine/back-light";
import type { BeatGlowLook, StyleSettings } from "@/lib/engine/types";

export interface MyBackLook {
  id: string;
  look: BeatGlowLook;
}
interface BackPrefs {
  mine: MyBackLook[];
  last: BeatGlowLook | null;
  length: StyleSettings["reelLength"];
}
/** More would push the ready looks off the screen. */
const MOST = 6;

export const useBackPrefs = create<BackPrefs>()(persist((): BackPrefs => ({ mine: [], last: null, length: 15 }), { name: "reel-backlight", version: 1 }));

/** Settings that came later get their usual value. */
const whole = (look: BeatGlowLook): BeatGlowLook => ({ ...newBacklight(), ...look, back: newBack(look.back) });

export function nextBack(): Pick<StyleSettings, "glow" | "reelLength"> {
  const { last, length } = useBackPrefs.getState();
  // The place of the light belongs to one video.
  return { glow: last ? { ...whole(last), x: 0, y: 0 } : newBacklight(), reelLength: length };
}
export const rememberBack = (look: BeatGlowLook, length: StyleSettings["reelLength"]) => useBackPrefs.setState({ last: structuredClone(look), length });
export const saveBack = (look: BeatGlowLook) => useBackPrefs.setState((s) => ({ mine: [{ id: `mine-${Date.now().toString(36)}`, look: whole(structuredClone(look)) }, ...s.mine].slice(0, MOST) }));
export const forgetBack = (id: string) => useBackPrefs.setState((s) => ({ mine: s.mine.filter((m) => m.id !== id) }));
