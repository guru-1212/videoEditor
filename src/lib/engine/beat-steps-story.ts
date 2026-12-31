/**
 * What makes people watch a "Beat Steps" reel to its end: a picture that the landings uncover piece by
 * piece, and a tower where every reel is one floor and the ball falls into the next one. Pure.
 */
import { hashString } from "./random";
import type { BeatStepsLook, Clip, StepsFloor, StepsHidden } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** The picture to uncover, when there is one. */
export const hiddenOf = (look: BeatStepsLook): (StepsHidden & { photo: string }) | null => (look.hidden?.on && look.hidden.photo ? (look.hidden as StepsHidden & { photo: string }) : null);
export const floorOf = (look: BeatStepsLook): StepsFloor | null => (look.floor?.on ? look.floor : null);

/** Every picture a look shows: the ball's own and the hidden one. */
export const lookPhotos = (look: BeatStepsLook): string[] => [look.photo, look.hidden?.photo].filter((x): x is string => !!x);

/** The same for a clip on the timeline (its own picture, `assetId`, included). */
export const clipPhotos = (c: Pick<Clip, "assetId" | "fx">): string[] => [...new Set([...(c.assetId ? [c.assetId] : []), ...(c.fx?.steps ? lookPhotos(c.fx.steps) : [])])];

export const FLOOR_WORD = "FLOOR";
export const FLOOR_MAX = 999;

export const newHidden = (photo: string | null = null, ratio = 0.75): StepsHidden => ({ on: true, photo, ratio, x: 0.5, y: 0.4, text: "" });
export const newFloor = (): StepsFloor => ({ on: true, n: 1, word: FLOOR_WORD, fresh: true });

/**
 * Where the hole in the ground of a floor is, -1..1 across the picture. It only depends on the number, so
 * the ball always enters the next reel where it left the last one. It changes sides from floor to floor.
 */
export function holeOf(floor: number): number {
  const q = (hashString(`floor ${floor}`) % 1000) / 1000;
  return (floor % 2 ? 1 : -1) * (0.42 + 0.5 * q);
}

/* ------------------------------------------------------------------ */
/* The hidden picture                                                  */
/* ------------------------------------------------------------------ */

/** A part of the photo, 0..1 of it, and the shape (width / height) it is shown in. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
  ratio: number;
}

/** Very wide or very high photos are cut to a shape that fills the reel; what matters stays in. */
export function cropOf(hidden: StepsHidden, frame: number): Crop {
  const own = clamp(hidden.ratio || 0.75, 0.2, 5);
  const ratio = clamp(own, 0.56, Math.max(0.9, Math.min(frame, 1.78)));
  return cropTo(ratio, own, hidden.x, hidden.y);
}

/** The largest part of a photo (`own`: its width / height) with another shape, around a spot. */
export function cropTo(ratio: number, own: number, x: number, y: number): Crop {
  const w = Math.min(1, ratio / own);
  const h = Math.min(1, own / ratio);
  return { x: clamp(x - w / 2, 0, 1 - w), y: clamp(y - h / 2, 0, 1 - h), w, h, ratio };
}

export interface Mosaic {
  cols: number;
  rows: number;
  crop: Crop;
  /** When each piece is lit, row by row (the reel's seconds). */
  at: Float64Array;
  /** For each landing the piece that flashes with it. */
  hit: Int32Array;
  /** When the last pieces come: the whole picture is there. */
  shown: number;
  /** Size while the ball falls (on the wall), and at the end. */
  big: { w: number; h: number };
  small: { w: number; h: number };
}

/**
 * Which piece each landing lights. The ones around the most important spot stay dark until the very end;
 * the others light up near the place of the landing. `spots`: where the landings are, from the middle of the
 * picture, as parts of its width and height.
 */
export function mosaicOf(hidden: StepsHidden, crop: Crop, spots: { at: number; x: number; y: number }[], shown: number): Pick<Mosaic, "cols" | "rows" | "at" | "hit"> {
  const n = clamp(spots.length * 1.5, 40, 96);
  const cols = Math.max(4, Math.round(Math.sqrt(n * crop.ratio)));
  const rows = Math.max(4, Math.round(cols / crop.ratio));
  const count = cols * rows;
  const at = new Float64Array(count).fill(shown);
  const hit = new Int32Array(spots.length).fill(-1);
  const place = (i: number) => ({ x: ((i % cols) + 0.5) / cols, y: (Math.floor(i / cols) + 0.5) / rows });
  const [fx, fy] = [(hidden.x - crop.x) / crop.w, (hidden.y - crop.y) / crop.h];
  const far = (i: number, x: number, y: number) => Math.hypot((place(i).x - x) * crop.ratio, place(i).y - y);
  const all = Array.from({ length: count }, (_, i) => i);
  const last = new Set([...all].sort((a, b) => far(a, fx, fy) - far(b, fx, fy) || a - b).slice(0, Math.max(3, Math.round(count * 0.16))));
  const dark = all.filter((i) => !last.has(i));
  const M = dark.length;
  const lit: number[] = [];
  spots.forEach((s, k) => {
    const more = Math.round(((k + 1) * M) / spots.length) - Math.round((k * M) / spots.length);
    const [x, y] = [clamp(0.5 + s.x, 0.04, 0.96), clamp(0.5 - s.y, 0.04, 0.96)];
    // Not always the nearest: the pieces would only grow out of the middle.
    const worth = (i: number) => far(i, x, y) + ((hashString(`${hidden.photo}${i}`) % 1000) / 1000) * 0.42;
    for (let j = 0; j < more; j++) {
      const best = dark.reduce((a, b) => (worth(b) < worth(a) ? b : a), dark[0]);
      dark.splice(dark.indexOf(best), 1);
      lit.push(best);
      at[best] = s.at;
      if (!j) hit[k] = best;
    }
    // More landings than pieces: one that is lit already flashes.
    if (hit[k] < 0 && lit.length) hit[k] = lit.reduce((a, b) => (far(b, x, y) < far(a, x, y) ? b : a), lit[0]);
  });
  return { cols, rows, at, hit };
}

/** How much of each piece is seen (0..1) and how much brighter than normal it is, at a moment. */
export function piecesAt(m: Mosaic, hits: readonly { at: number; p: number }[], t: number, power: number, out: Float32Array): Float32Array {
  const n = m.at.length;
  for (let i = 0; i < n; i++) {
    const since = t - m.at[i];
    out[i * 2] = since < 0 ? 0 : Math.min(1, since / 0.09);
    out[i * 2 + 1] = since < 0 ? 0 : 0.75 * Math.exp(-since * 3.2);
  }
  for (let k = hits.length - 1; k >= 0; k--) {
    const since = t - hits[k].at;
    if (since < 0) continue;
    if (since > 1.4) break;
    const i = m.hit[k];
    if (i >= 0) out[i * 2 + 1] = Math.max(out[i * 2 + 1], (0.35 + 0.6 * hits[k].p) * power * Math.exp(-since * 4));
  }
  return out;
}
