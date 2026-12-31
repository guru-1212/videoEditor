"use client";
/** What a "Water drops" reel takes over from the last one: how the water looks and the length. Photos and song are new every time. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newWater } from "@/lib/engine/water";
import type { Project, StyleSettings, WaterSetup } from "@/lib/engine/types";

interface WaterPrefs {
  setup: Partial<WaterSetup> | null;
  style: Partial<Pick<StyleSettings, "reelLength" | "songPart">>;
}

const useWaterPrefs = create<WaterPrefs>()(persist((): WaterPrefs => ({ setup: null, style: {} }), { name: "reel-water", version: 1 }));

export function nextWater(): WaterSetup {
  const { setup } = useWaterPrefs.getState();
  const fresh = newWater();
  return { ...fresh, ...setup, look: { ...fresh.look, ...setup?.look, spots: {} } };
}

/** The song part the last reel used; the best part of the song the first time. */
export const nextWaterStyle = (): WaterPrefs["style"] => ({ songPart: "best", ...useWaterPrefs.getState().style });

/** Called when a reel is made. */
export function rememberWater(p: Project): void {
  if (p.water) useWaterPrefs.setState({ setup: p.water, style: { reelLength: p.style.reelLength, songPart: p.style.songPart ?? "best" } });
}
