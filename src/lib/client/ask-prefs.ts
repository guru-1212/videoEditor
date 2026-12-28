"use client";
/** What an "Ask ChatGPT" reel takes over from the last one, so a daily reel needs only new videos. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newAsk } from "@/lib/engine/ask";
import type { AskSetup, Project, StyleSettings } from "@/lib/engine/types";

interface AskPrefs {
  /** Day of the last reel that was made (0 = none yet). */
  lastDay: number;
  setup: Partial<Pick<AskSetup, "showDay" | "hook" | "listTitle" | "endText">>;
  style: Partial<Pick<StyleSettings, "look" | "beatRecipe" | "songPart" | "songStart" | "intensity" | "feel" | "beatFx">>;
  /** The last song, by library id. */
  songId: string | null;
}

export const useAskPrefs = create<AskPrefs>()(persist((): AskPrefs => ({ lastDay: 0, setup: {}, style: {}, songId: null }), { name: "reel-ask", version: 1 }));

/** The setup a new reel starts with: the next day, and the words and choices of the last one. */
export function nextAsk(): AskSetup {
  const p = useAskPrefs.getState();
  return { ...newAsk(p.lastDay + 1), ...p.setup };
}

/** Called when a reel is made: remember it for tomorrow. */
export function rememberAsk(p: Project): void {
  const a = p.ask;
  if (!a) return;
  const { look, beatRecipe, songPart, songStart, intensity, feel, beatFx } = p.style;
  useAskPrefs.setState({
    lastDay: a.day,
    setup: { showDay: a.showDay, hook: a.hook, listTitle: a.listTitle, endText: a.endText },
    style: { look, beatRecipe, songPart, songStart, intensity, feel, beatFx },
    songId: p.audioAssetId,
  });
}
