import { loopMarkers, songRepeats } from "./song-loop";
import { chooseSongWindow, mediaPool, mediaUses } from "./generator";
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
  /** Shots they fill with their 1×/2×/3×/★ counts (= media when all are 1×). */
  uses: number;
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
  // A song repeated for "Continue video" counts the beats of every repeat.
  const loops = songRepeats(project.analysis.duration, win.end);
  const beats = loopMarkers(project.beats, project.analysis.duration, loops).filter((b) => b.time >= win.start - 1e-3 && b.time < win.end - 0.2).length;
  const pool = mediaPool(project, assets);
  const media = pool.length;
  const counts = mediaUses(project, pool).uses;
  const uses = counts ? [...counts.values()].reduce((s, v) => s + v, 0) : media;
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
  return { beats, seconds, shots, fromEdit, media, uses, forNoRepeats: Math.max(0, shots - uses), forEveryBeat: Math.max(0, beats - uses) };
}

/**
 * 1×/2×/3× for each photo/video so together they fill `shots` (as far as 3× each allows): every
 * item the same count, the best ones (by score, then library order) one more. Stars stay stars.
 */
export function autoUses(project: Project, assets: Record<string, Asset>, shots: number): Map<string, number> {
  const pool = mediaPool(project, assets);
  const out = new Map<string, number>();
  if (!pool.length) return out;
  const starred = new Set(project.media.filter((m) => m.star).map((m) => m.assetId));
  const free = pool.filter((a) => !starred.has(a.id));
  const left = Math.max(0, shots - starred.size * 3);
  const base = free.length ? Math.min(3, Math.max(1, Math.floor(left / free.length))) : 1;
  let extra = free.length && base < 3 ? Math.max(0, left - base * free.length) : 0;
  const ranked = [...free].sort((x, y) => (y.score?.overall ?? 0.5) - (x.score?.overall ?? 0.5));
  for (const a of free) out.set(a.id, base);
  for (const a of ranked) {
    if (extra <= 0) break;
    out.set(a.id, base + 1);
    extra--;
  }
  return out;
}
