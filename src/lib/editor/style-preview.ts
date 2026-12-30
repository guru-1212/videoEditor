/**
 * The "Pick a style" preview made from the user's own photos/videos and song: a short reel built
 * by the real generator for one style, cut on the song's real beats. Nothing is saved to the project.
 */
import { generateReel, mediaPool } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { timelineEnd } from "@/lib/engine/timeline-ops";
import type { Asset, Project, StyleId } from "@/lib/engine/types";

/** Longest preview: long enough to see the style, short enough to make instantly on a phone. */
export const PREVIEW_SECONDS = 10;

export interface StylePreviewReel {
  /** The project with the preview's clips (only for drawing and playing). */
  project: Project;
  length: number;
  /** True when the song plays along. */
  music: boolean;
}

/**
 * Null when there is nothing of the user's to show yet (no ready photos, song still being analysed).
 * `songFrom`: start the preview at this moment of the song (e.g. where the singing starts).
 */
export function buildStylePreview(project: Project, assets: Record<string, Asset>, styleId: StyleId | "auto", songFrom?: number | null): StylePreviewReel | null {
  if (!mediaPool(project, assets).length) return null;
  if (project.audioAssetId && (project.analysisStatus !== "done" || !project.analysis)) return null;
  const rl = project.style.reelLength;
  const reelLength = typeof rl === "number" ? Math.min(rl, PREVIEW_SECONDS) : PREVIEW_SECONDS;
  const draft: Project = {
    ...project,
    clips: [],
    generation: null,
    steps: null,
    ask: null, // the style shows on the workout, not on the talk before it
    style: { ...project.style, presetId: styleId, reelLength, ...(songFrom != null ? { songStart: songFrom } : {}) },
  };
  try {
    const res = generateReel(draft, assets, { seed: project.style.seed, styleId, mode: "full" });
    const main = res.clips.filter((c) => c.trackId === TRACK_IDS.main);
    if (!main.length) return null;
    const length = timelineEnd(main);
    if (!(length > 0.5)) return null;
    return { project: { ...draft, clips: res.clips, generation: res.generation }, length, music: res.clips.some((c) => c.type === "audio") };
  } catch {
    return null;
  }
}
