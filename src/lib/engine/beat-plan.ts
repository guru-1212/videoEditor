import { chooseSongWindow, mediaPool } from "./generator";
import { TRACK_IDS } from "./project";
import { styleOf } from "./styles";
import type { Asset, Project } from "./types";

export interface BeatPlan {
  /** Beats in the part of the song the reel uses, and its length in seconds. */
  beats: number;
  seconds: number;
  /** Shots (cuts) in the reel: counted from the current edit, or estimated before generating. */
  shots: number;
  fromEdit: boolean;
  /** Photos and videos the reel can use. */
  media: number;
  /** More photos/videos needed for no repeats, and for a new one on every beat. */
  forNoRepeats: number;
  forEveryBeat: number;
}

/** How many beats the reel has, how many shots it gets, and how many photos/videos that needs. */
export function beatPlan(project: Project, assets: Record<string, Asset>): BeatPlan | null {
  if (!project.analysis || !project.beats.length) return null;
  const gen = project.generation;
  const win = gen ? { start: gen.songStart, end: gen.songEnd } : chooseSongWindow(project);
  const seconds = Math.max(0, win.end - win.start);
  const beats = project.beats.filter((b) => b.time >= win.start - 1e-3 && b.time < win.end - 0.2).length;
  const media = mediaPool(project, assets).length;
  const every = project.style.cutEvery ?? "auto";
  const mainShots = project.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").length;
  let shots: number;
  let fromEdit = false;
  if (gen && mainShots && every === (gen.cutEvery ?? "auto")) {
    shots = mainShots;
    fromEdit = true;
  } else if (typeof every === "number") {
    shots = Math.max(1, Math.floor(beats / every));
  } else {
    const id = project.style.presetId === "auto" ? gen?.styleId ?? "trending" : project.style.presetId;
    shots = Math.max(1, Math.round(seconds / Math.max(0.25, styleOf(id, project.style.custom).pace.target / (project.style.intensity || 1))));
  }
  return { beats, seconds, shots, fromEdit, media, forNoRepeats: Math.max(0, shots - media), forEveryBeat: Math.max(0, beats - media) };
}
