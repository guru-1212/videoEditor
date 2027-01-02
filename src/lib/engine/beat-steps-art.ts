/**
 * Pictures on the wall behind the ball of a "Beat Steps" reel, like stickers: ready sets, and the user's
 * own photos. This file decides what hangs where, so the steps hide as little of them as possible; they
 * are drawn by client/steps-3d/art.ts. Pure.
 */
import { rnd, type StepsLayout } from "./beat-steps-path";
import { signNear } from "./beat-steps-signs";
import { hashString } from "./random";
import type { BeatStepsLook, StepsArt, StepsArtSet } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** What is drawn for each set: large ones where there is room, small ones in between. */
export const ART_SETS: Record<StepsArtSet, { name: string; large: string[]; small: string[] }> = {
  pets: { name: "Cute pets", large: ["cat", "panda"], small: ["paw", "heart", "star"] },
  love: { name: "Love", large: ["bear", "letter"], small: ["heart", "flower"] },
  music: { name: "Music", large: ["radio", "cat"], small: ["note", "disc", "star"] },
  space: { name: "Space", large: ["rocket", "planet"], small: ["star", "moon"] },
  objects: { name: "3D objects", large: [], small: [] },
  mine: { name: "My photos", large: [], small: [] },
};
/** The sets that are drawn. */
export const DRAWN_SETS = (Object.keys(ART_SETS) as StepsArtSet[]).filter((id) => id !== "mine" && id !== "objects");
/** Real 3D things (client/steps-3d/names/objects.ts), in the order they are offered. */
export const ART_OBJECTS = [
  { id: "headphones", name: "Headset" },
  { id: "microphone", name: "Microphone" },
  { id: "note", name: "Note" },
  { id: "boombox", name: "Boombox" },
  { id: "vinyl", name: "Record" },
  { id: "camera", name: "Camera" },
  { id: "heart", name: "Heart" },
  { id: "star", name: "Star" },
  { id: "bolt", name: "Lightning" },
  { id: "crown", name: "Crown" },
  { id: "cricket", name: "Cricket" },
  { id: "rocket", name: "Rocket" },
] as const;
export const SOME_OBJECTS = ["headphones", "heart", "star", "microphone", "crown", "vinyl"];
/** The ones that hang there: a mixed few until the user has chosen. */
export const objectsOf = (art: StepsArt): string[] => {
  const mine = ART_OBJECTS.map((o) => o.id as string).filter((id) => (art.objects ?? SOME_OBJECTS).includes(id));
  return mine.length ? mine : SOME_OBJECTS;
};
/** How the key of a thing starts, so it is told from a drawing. */
const THING = "object:";
export const thingOf = (key: string): string | null => (key.startsWith(THING) ? key.slice(THING.length) : null);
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

/** How much free wall there is round a circle; less than 0 = something stands in front of it. */
function roomOn(l: StepsLayout): (x: number, y: number, rad: number) => number {
  // What is in front of the wall, as points with a size. A tube reaches outwards, as it is seen from the middle.
  const things: { x: number; y: number; r: number }[] = [];
  for (const s of l.steps) {
    if (s.on != null || s.toy != null) continue;
    if (s.round) {
      for (const k of [1, 1.3, 1.6]) things.push({ x: s.x * k, y: s.y, r: s.len * 0.56 });
      // What is written under it.
      if (s.word) for (const k of [-0.5, 0, 0.5]) things.push({ x: s.x * 1.1 + k, y: s.y - 0.75, r: 0.25 });
    }
    else for (const k of [-0.35, 0, 0.35]) things.push({ x: s.x + k * s.len * Math.cos(s.tilt), y: s.y + k * s.len * Math.sin(s.tilt), r: 0.25 });
  }
  // A figure from its stand to its hat, and its bat on both sides.
  for (const { body: b, swing: w } of l.toys?.list ?? []) {
    for (const k of [0.1, 0.36, 0.63, 0.88]) things.push({ x: (b.left + b.right) / 2, y: b.low + k * (b.high - b.low), r: (b.right - b.left) * 0.56 });
    for (const k of [0.3, 0.7]) for (const x of [w.left + 0.1, w.right - 0.1]) things.push({ x, y: w.low + k * (w.high - w.low), r: 0.1 });
  }
  for (const r of l.rails) for (let k = 0; k <= 1; k += 0.35 / Math.max(1, r.length)) things.push({ ...r.at(k), r: l.r + 0.2 });
  things.sort((a, b) => b.y - a.y);
  return (x, y, rad) => {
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
}

export function hangArt(l: StepsLayout, art: StepsArt, half: number, name: string): ArtSpot[] {
  const only = art.set === "mine";
  if (!l.steps.length || (only && !art.photos.length)) return [];
  const seed = hashString(`${name}-art`);
  const things3 = art.set === "objects" ? objectsOf(art).map((id, i) => ({ key: THING + id, at: rnd(seed, 6, i) })).sort((a, b) => a.at - b.at).map((x) => x.key) : null;
  const set = things3 ? { large: things3, small: things3 } : (ART_SETS[art.set] ?? ART_SETS.pets);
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
  const free = roomOn(l);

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
            if (signNear(l, mid + s * x, q, rad)) continue;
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
    // (Each thing comes once before the first comes again.)
    const key = photo ? art.photos[count.photo++ % art.photos.length] : things3 ? things3[count.large++ % things3.length] : large ? set.large[count.large++ % set.large.length] : set.small[count.small++ % set.small.length];
    out.push({ key, photo, x: b.x, y: b.y, size: b.rad * 2 * (large || photo || things3 ? 1 : 0.86), turn: (rnd(seed, 4, out.length) - 0.5) * 0.36 });
  }
  return out;
}

/** The ones that can be seen now. */
export const artAt = (l: StepsLayout, t: number, cam: { y: number; view: number }, band?: { low: number; high: number; left: number; right: number }, zoom = 1): ArtSpot[] => {
  if (!l.art?.length || l.cam.length < 2) return [];
  const gone = l.ending ? clamp((t - l.ending.from) / 0.5, 0, 1) : 0;
  if (gone >= 1) return [];
  const all = zoom < 1 ? [...l.art, ...moreArt(l, l.art).filter((a) => !signNear(l, a.x, a.y, a.size / 2))] : l.art;
  return all.filter((a) => (band ? a.y > band.low - a.size && a.y < band.high + a.size && (zoom === 1 || (a.x > band.left - a.size && a.x < band.right + a.size)) : Math.abs(a.y - cam.y) < cam.view * 0.75 + a.size)).map((a) => ({ ...a, size: a.size * (1 - gone) }));
};

const more = new WeakMap<StepsLayout, ArtSpot[]>();
/** Seen from further away there is more wall, above and on both sides: the same pictures go on there. */
function moreArt(l: StepsLayout, art: ArtSpot[]): ArtSpot[] {
  let out = more.get(l);
  if (out) return out;
  more.set(l, (out = []));
  const keys = [...new Map(art.map((a) => [a.key, a])).values()];
  // Drawings that had no room so far.
  const drawn = keys.find((a) => !a.photo);
  const set = drawn && Object.values(ART_SETS).find((x) => [...x.large, ...x.small].includes(drawn.key) && keys.every((a) => a.photo || [...x.large, ...x.small].includes(a.key)));
  for (const key of set ? [...set.large, ...set.small] : []) if (!keys.some((a) => a.key === key)) keys.push({ ...drawn!, key, size: set!.large.includes(key) ? 1.8 : 1.3 });
  // (One photo alone would hang there again and again.)
  if (keys.length < 3) return out;
  const seed = hashString(`${art[0].key}${art.length}-more`);
  const wide = Math.max(...art.map((a) => Math.abs(a.x) + a.size / 2));
  const [top, low] = [Math.max(...art.map((a) => a.y)), Math.min(...art.map((a) => a.y))];
  // Each one comes once before the first comes again, in another order every time.
  let bag: ArtSpot[] = [];
  let was = "";
  const put = (x: number, y: number, n: number) => {
    if (!bag.length) bag = keys.map((a, i) => ({ a, at: rnd(seed, 5, n * 31 + i) })).sort((a, b) => a.at - b.at).map((q) => q.a);
    if (bag[0].key === was && bag.length > 1) bag.push(bag.shift()!);
    const from = bag.shift()!;
    was = from.key;
    out!.push({ ...from, x: x + (rnd(seed, 2, n) - 0.5) * 0.6, y: y + (rnd(seed, 3, n) - 0.5) * 0.9, size: clamp(from.size, 1.1, 1.9), turn: (rnd(seed, 4, n) - 0.5) * 0.36 });
  };
  let n = 0;
  for (let y = top + l.view * 1.3; y > low - l.view * 1.5; y -= 4.2)
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) put(s * (wide + 1.5 + i * 3), y + (i % 2 ? 2.1 : 0) + (s > 0 ? 2.1 : 0), n++);
  for (let y = top + 4, row = 0; y < top + l.view * 1.3; y += 3.6, row++) put((row % 2 ? 1 : -1) * wide * 0.45, y, n++);
  if (l.toys) {
    // (Figures stand there, too.)
    const free = roomOn(l);
    more.set(l, (out = out.filter((a) => free(a.x, a.y, a.size / 2) > -0.12)));
  }
  return out;
}
