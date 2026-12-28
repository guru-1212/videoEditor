/** The song goes quiet while a clip with `duck` plays (the last reps of a challenge), and comes back after it. Pure. */
import { TRACK_IDS } from "./project";
import type { Clip } from "./types";

export interface QuietPart {
  from: number;
  to: number;
  level: number;
}

const DOWN = 0.3;
/** Back up fast: the song's return is the big moment. */
const UP = 0.06;

export function quietParts(clips: Clip[]): QuietPart[] {
  return clips.filter((c) => c.trackId === TRACK_IDS.main && c.duck != null && c.duck < 1).map((c) => ({ from: c.start, to: c.start + c.duration, level: Math.max(0, c.duck!) }));
}

/** How loud the song is at timeline time `t` (1 = as set). */
export function songLevel(parts: QuietPart[], t: number): number {
  let g = 1;
  for (const p of parts) {
    if (t <= p.from || t >= p.to) continue;
    const k = Math.min(1, (t - p.from) / DOWN, (p.to - t) / UP);
    g = Math.min(g, 1 + (p.level - 1) * k);
  }
  return g;
}

/** The times in (from, to) where the song's loudness changes direction. */
export function levelTimes(parts: QuietPart[], from: number, to: number): number[] {
  return parts
    .flatMap((p) => [p.from, Math.min(p.to, p.from + DOWN), Math.max(p.from, p.to - UP), p.to])
    .filter((t) => t > from && t < to)
    .sort((a, b) => a - b);
}
