"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AspectRatio, ExportQuality, ReelLength, StyleId } from "@/lib/engine/types";

/** Personal defaults (stored in this browser). New reels start from these. */
export interface Prefs {
  styleId: StyleId | "auto";
  aspectRatio: AspectRatio;
  reelLength: ReelLength;
  resolution: 720 | 1080 | 1440;
  fps: 30 | 60;
  quality: ExportQuality;
  previewScale: number;
  safeZones: boolean;
  snapping: boolean;
  showWizard: boolean;
  /** "My templates" previews play by themselves (phones have no hover). */
  autoplayMyTemplates: boolean;
  /** Timeline rows in the order the user dragged them into (track ids); empty = default order. */
  trackOrder: string[];
  /** Rows the user made small or big; others are small only while empty. */
  rowSize: Record<string, "small" | "big">;
  /** Phone editor: height of the panel under the preview (% of the screen), and the size to go back to. */
  mobilePanelH: number;
  mobilePanelOpenH: number;
  /** After picking photos/videos, ask how many times to use each (1×/2×/3×/★). */
  askUses: boolean;
  /** Your name on reels: new reels start with it on when the text is set. */
  watermarkText: string;
  watermarkOn: boolean;
  /**
   * Main row: trimming or deleting a clip moves the later clips up onto the beats (true), or
   * leaves a black gap so the music, beats and beat effects stay exactly where they are (false).
   */
  closeMainGaps: boolean;
  set: (p: Partial<Omit<Prefs, "set">>) => void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      styleId: "auto",
      aspectRatio: "9:16",
      reelLength: 30,
      resolution: 1080,
      fps: 30,
      quality: "high",
      previewScale: 540,
      safeZones: false,
      snapping: true,
      showWizard: true,
      autoplayMyTemplates: true,
      trackOrder: [],
      rowSize: {},
      mobilePanelH: 44,
      mobilePanelOpenH: 44,
      askUses: true,
      watermarkText: "",
      watermarkOn: true,
      closeMainGaps: false,
      set: (p) => set(p),
    }),
    { name: "reel-prefs", version: 1 },
  ),
);
