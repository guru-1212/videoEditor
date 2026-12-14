/**
 * The song-words choices the user made last time (language, speech model, writing), kept on the
 * phone so the next song starts with them, and the part of the song the words are found for.
 */
import type { CaptionModel } from "@/lib/client/captions";
import { chooseSongWindow } from "@/lib/engine/generator";
import type { Project } from "@/lib/engine/types";

const KEY = "reel-studio:lyrics";

export interface LyricsPrefs {
  language: string;
  model?: CaptionModel;
  script?: "roman" | "native";
  /** False: the big model runs on the processor (slower, smooth screen). Default true. */
  gpu?: boolean;
}

export function lyricsPrefs(): LyricsPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<LyricsPrefs> | null;
    return { language: typeof v?.language === "string" ? v.language : "auto", model: v?.model, script: v?.script, gpu: v?.gpu };
  } catch {
    return { language: "auto" };
  }
}

export function saveLyricsPrefs(change: Partial<LyricsPrefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...lyricsPrefs(), ...change }));
  } catch {
    /* private mode: not remembered */
  }
}

/**
 * The part of the song to listen to: the reel's part (with a second either side so a word at the
 * edge is heard whole). Null = the whole song (not analysed yet).
 */
export function lyricsWindow(p: Project): { from: number; to: number } | null {
  const a = p.analysis;
  if (!a || !(a.duration > 0)) return null;
  const w = p.generation ? { start: p.generation.songStart, end: p.generation.songEnd } : chooseSongWindow(p);
  if (!(w.end > w.start)) return null;
  return { from: Math.max(0, Math.round((w.start - 1) * 1000) / 1000), to: Math.min(a.duration, Math.round((w.end + 1) * 1000) / 1000) };
}

/** True when the reel now uses song the words weren't found for (the part or the length changed). */
export function lyricsMissPart(p: Project): boolean {
  const ly = p.lyrics;
  if (!ly || ly.from == null || ly.to == null) return false;
  const w = lyricsWindow(p);
  return !!w && (w.from < ly.from - 0.5 || w.to > ly.to + 0.5);
}
