/**
 * Pictures on the wall behind the ball of a "Beat Steps" reel, like stickers: ready sets, and the user's
 * own photos. This file decides what hangs where, so the steps hide as little of them as possible; they
 * are drawn by client/steps-3d/art.ts. Pure.
 */
import { rnd, type StepsLayout } from "./beat-steps-path";
import { hashString } from "./random";
import type { BeatStepsLook, StepsArt, StepsArtSet } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** What is drawn for each set: large ones where there is room, small ones in between. */
export const ART_SETS: Record<StepsArtSet, { name: string; large: string[]; small: string[] }> = {
  pets: { name: "Cute pets", large: ["cat", "panda"], small: ["paw", "heart", "star"] },
  love: { name: "Love", large: ["bear", "letter"], small: ["heart", "flower"] },
  music: { name: "Music", large: ["radio", "cat"], small: ["note", "disc", "star"] },
  space: { name: "Space", large: ["rocket", "planet"], small: ["star", "moon"] },
  mine: { name: "My photos", large: [], small: [] },
};
/** The sets that are drawn. */
export const DRAWN_SETS = (Object.keys(ART_SETS) as StepsArtSet[]).filter((id) => id !== "mine");
export const ART_PHOTOS_MAX = 6;

export const newArt = (set: StepsArtSet = "pets"): StepsArt => ({ on: true, set, photos: [] });

/** Nothing hangs over a hidden picture, in the user's own place, in the sky or on their own video. */
export const artOf = (look: BeatStepsLook): StepsArt | null =>
  look.style === "3d" && look.art?.on && look.wall !== "sky" && look.wall !== "video" && !(look.place?.on && look.place.photo) && !(!look.pair?.on && look.hidden?.on && look.hidden.photo) ? look.art : null;

export interface ArtSpot {
  /** The drawing, or the asset of a photo. */
  key: string;
  photo: boolean;
  x: number;
  y: number;
  /** Across. */
  size: number;
  /** Radians. */
  turn: number;
}

/** Half the width of each size, largest first. */
const SIZES = [1.3, 1.05, 0.82, 0.62];

export function hangArt(l: StepsLayout, art: StepsArt, half: number, name: string): ArtSpot[] {
  const only = art.set === "mine";
  if (!l.steps.length || (only && !art.photos.length)) return [];
  const seed = hashString(`${name}-art`);
  const set = ART_SETS[art.set] ?? ART_SETS.pets;
  const wide = half * 1.12;
  const top = l.steps[0].y + 2.6;
  const low = l.ending ? l.ending.y + l.view * 0.62 : Math.min(...l.steps.map((s) => s.y)) - 2;

  /** Where the camera is when this height is in the middle. */
  let at = 0;
  const camX = (y: number) => {
    while (at > 0 && l.cam[at] < y) at--;
    while (at < l.cam.length - 1 && l.cam[at] > y) at++;
    return l.camX[at] ?? 0;
  };
  // What is in front of the wall, as points with a size. A tube reaches outwards, as it is seen from the middle.
  const things: { x: number; y: number; r: number }[] = [];
  for (const s of l.steps) {
    if (s.on != null) continue;
    if (s.round) {
      for (const k of [1, 1.3, 1.6]) things.push({ x: s.x * k, y: s.y, r: s.len * 0.56 });
      // What is written under it.
      if (s.word) for (const k of [-0.5, 0, 0.5]) things.push({ x: s.x * 1.1 + k, y: s.y - 0.75, r: 0.25 });
    }
    else for (const k of [-0.35, 0, 0.35]) things.push({ x: s.x + k * s.len * Math.cos(s.tilt), y: s.y + k * s.len * Math.sin(s.tilt), r: 0.25 });
  }
  for (const r of l.rails) for (let k = 0; k <= 1; k += 0.35 / Math.max(1, r.length)) things.push({ ...r.at(k), r: l.r + 0.2 });
  things.sort((a, b) => b.y - a.y);
  const free = (x: number, y: number, rad: number) => {
    let least = 9;
    // (From the top down: start at the first one near, or a long song would take seconds.)
    let lo = 0;
    for (let hi = things.length; lo < hi; ) {
      const m = (lo + hi) >> 1;
      if (things[m].y > y + 2.4) lo = m + 1;
      else hi = m;
    }
    for (let i = lo; i < things.length && things[i].y >= y - 2.4; i++) {
      const t = things[i];
      least = Math.min(least, Math.hypot(t.x - x, t.y - y) - t.r - rad);
    }
    return least;
  };

  const out: ArtSpot[] = [];
  const count = { large: Math.floor(rnd(seed, 1) * set.large.length), small: Math.floor(rnd(seed, 2) * set.small.length), photo: 0 };
  // One photo alone would be seen twice at once: drawings hang between.
  const apart = only ? (art.photos.length > 1 ? 1 : 2) : 4 - Math.min(3, art.photos.length);
  let last = -9;
  let side = rnd(seed, 3) < 0.5 ? -1 : 1;
  let y = top;
  while (y > low) {
    // The best place in the next stretch of the wall: large, and hidden as little as possible.
    let best: { x: number; y: number; rad: number; worth: number; side: number } | null = null;
    for (let q = y; q > Math.max(low, y - 2.1); q -= 0.3) {
      const mid = camX(q);
      for (const s of [side, -side])
        SIZES.forEach((rad, n) => {
          // Against the edge, or further in where nothing is in the way.
          for (let x = wide - rad - 0.05; x >= rad * 0.6; x -= 0.4) {
            const room = free(mid + s * x, q, rad);
            if (room < (n === SIZES.length - 1 ? -0.3 : -0.08)) continue;
            const worth = rad * 2 + Math.min(0.3, room) + (s === side ? 0.35 : 0) - (y - q) * 0.12;
            if (!best || worth > best.worth) best = { x: mid + s * x, y: q, rad, worth, side: s };
          }
        });
    }
    if (!best) {
      y -= 2.1;
      continue;
    }
    const b: { x: number; y: number; rad: number; side: number } = best;
    const large = b.rad > 0.9;
    const photo = art.photos.length > 0 && out.length - last >= apart && (only || large || b.rad > 0.7 || count.photo === 0);
    if (photo) last = out.length;
    side = -b.side;
    y = b.y - b.rad - clamp(1.5 + rnd(seed, 5, out.length) * 0.9, 1.5, 2.4);
    if (only && !photo) {
      // (Its place stays empty.)
      last--;
      continue;
    }
    const key = photo ? art.photos[count.photo++ % art.photos.length] : large ? set.large[count.large++ % set.large.length] : set.small[count.small++ % set.small.length];
    out.push({ key, photo, x: b.x, y: b.y, size: b.rad * 2 * (large || photo ? 1 : 0.86), turn: (rnd(seed, 4, out.length) - 0.5) * 0.36 });
  }
  return out;
}

/** The ones that can be seen now. */
export const artAt = (l: StepsLayout, t: number, cam: { y: number; view: number }): ArtSpot[] => {
  if (!l.art?.length || l.cam.length < 2) return [];
  const gone = l.ending ? clamp((t - l.ending.from) / 0.5, 0, 1) : 0;
  return gone >= 1 ? [] : l.art.filter((a) => Math.abs(a.y - cam.y) < cam.view * 0.75 + a.size).map((a) => ({ ...a, size: a.size * (1 - gone) }));
};
