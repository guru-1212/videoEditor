/**
 * The user's name in real 3D letters on the wall of a "Beat Steps" reel: where it hangs, how large it is and
 * when it is there. Above the first steps, where the camera waits for it; at the end, when the ball is
 * done; and in between where the wall is free. Everything is tried with the camera the reel is drawn with,
 * so no step, rail, shape or title is ever in front of it, and no edge of the picture cuts it. Pure.
 */
import { view3, WALL3, type View3 } from "./beat-steps-3d";
import { inPicture, onWall, seenAt, wallAt } from "./beat-steps-camera";
import { ballAt, CAM_RATE, cameraAt, goesUp, type LayoutInput, smooth, soften, type StepsLayout, viewFor, zoomOf } from "./beat-steps-path";
import type { SignRoom, SignSpot } from "./beat-steps-sign-way";
import { floorOf, hiddenOf, pairOf, placeOf } from "./beat-steps-story";
import type { BeatStepsLook, StepsSign, StepsSignStyle } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export const SIGN_MAX = 30;
export const SIGN_SIZE = { min: 0.7, max: 1.2, step: 0.1 };
export const newSign = (text = ""): StepsSign => ({ on: true, text, style: "trident", size: 1, where: "both", way: false });

/** The name of a look, where it can be shown. */
export const signOf = (look: BeatStepsLook): StepsSign | null => (look.sign?.on && look.sign.text.trim() && !signWhy(look) ? look.sign : null);
/** Why this look shows no name, in one short sentence. */
export function signWhy(look: BeatStepsLook): string | null {
  if (look.style !== "3d") return "The flat “Glow” style can't show it. Switch to 3D to see your name.";
  if (placeOf(look)) return "In your own photo there is no wall for it. It comes back with another look.";
  if (hiddenOf(look)) return "The hidden picture fills the wall, so your name waits until you switch it off.";
  if (floorOf(look)) return "The tower has its own signs, so your name waits until you switch it off.";
  return null;
}

/** Width / height of the room each style is given. One line of letters is low and wide, an emblem is high. */
const SHAPE: Partial<Record<StepsSignStyle, number>> = { trident: 0.89, tridentgold: 0.89, quest: 1.24, castle: 1.24 };
/** Narrow letters. They are written in two rows sooner. */
const NARROW: StepsSignStyle[] = ["metal", "neon", "balloon", "blocks", "bricks", "crystal"];
/** …and the longer the name, the wider. A little too much or too little only makes the letters smaller. */
const signShape = ({ style, text }: StepsSign): number => {
  const n = [...text.trim()].length;
  const narrow = NARROW.includes(style);
  const wide = narrow ? (n <= 4 ? 0.76 * n : 0.21 * n + 0.1) : n <= 7 ? 0.6 * n : 0.15 * n;
  return SHAPE[style] ?? clamp(wide, 1.4, narrow ? 3.8 : 3.1);
};
const emblem = (style: StepsSignStyle) => (SHAPE[style] ?? 9) < 1.5;
/** How far it stands out of the wall, for its width. */
const DEEP = 0.13;
/** So long (seconds) the camera takes back to its usual place. */
const HOME = 2.6;
/** So long it takes to grow out of the wall, and to go (seconds). */
export const SIGN_GROWS = 0.4;
const GOES = 0.3;
/** Two landings of the ball fit under it. */
const LOW_BALL = 0.83;
/** A reel this short has no room for one on the way. */
const SHORT = 5;

/** The user's other words in the picture: from where to where (0..1 from the top), and when. */
export interface Words {
  from: number;
  to: number;
  top: number;
  low: number;
}
interface Zone {
  top: number;
  low: number;
  left: number;
  right: number;
}

/** The whole picture, with a hair's breadth around the name. */
const PICTURE: Zone = { top: 0.012, low: 0.988, left: 0.012, right: 0.988 };
/** What Instagram doesn't cover with its own bars, and the title doesn't cover either. */
function zoneOf(ratio: number, words: readonly Words[], from: number, to: number): Zone {
  const z = ratio < 0.8 ? { top: 0.085, low: 0.8, left: 0.05, right: 0.95 } : { top: 0.05, low: 0.95, left: 0.04, right: 0.96 };
  for (const w of words) {
    if (w.to <= from || w.from >= to) continue;
    if ((w.top + w.low) / 2 < 0.45) z.top = Math.max(z.top, w.low + 0.015);
    else z.low = Math.min(z.low, w.top - 0.015);
  }
  return z;
}

/** What the ball's way has to know before it is laid out. */
export function signRoom(look: BeatStepsLook, ratio: number): SignRoom | null {
  const sign = signOf(look);
  if (!sign) return null;
  const view = viewFor(look, ratio);
  const out = (high: number) => (high * 1.35 * ratio) / 2 + 1;
  // (Two balls need the whole heart; next to an emblem another shape is smaller.)
  const shape = sign.where === "start" ? undefined : emblem(sign.style) ? 0.52 : 0.72;
  return { start: sign.where !== "end", shape, out: out(view / Math.min(1, zoomOf(look))), near: out(view) };
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
const box = (x: number, y: number, w: number, h: number): Box => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
const over = (a: Box, b: Box, pad: number) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;

/** Something in front of the wall. */
interface Solid {
  x: number;
  y: number;
  ex: number;
  ey: number;
  z0: number;
  z1: number;
}
/** What of the wall it hides. */
function hides(v: View3, s: Solid): Box {
  const [a, b] = [onWall(v, s.x - s.ex, s.y - s.ey, s.z0), onWall(v, s.x - s.ex, s.y - s.ey, s.z1)];
  const [c, d] = [onWall(v, s.x + s.ex, s.y + s.ey, s.z0), onWall(v, s.x + s.ex, s.y + s.ey, s.z1)];
  return { x0: Math.min(a[0], b[0]), x1: Math.max(c[0], d[0]), y0: Math.min(a[1], b[1]), y1: Math.max(c[1], d[1]) };
}

/** Steps with their words, and rails, from the top down. */
function solidsOf(l: StepsLayout, look: BeatStepsLook): Solid[] {
  const out: Solid[] = [];
  for (const s of l.steps) {
    if (s.on != null || s.toy != null) continue;
    const [c, n] = [Math.abs(Math.cos(s.tilt)), Math.abs(Math.sin(s.tilt))];
    const deep = s.tile || s.up ? s.len / 2 : 0.5;
    out.push(s.round ? { x: s.x, y: s.y, ex: s.len / 2, ey: s.len / 2, z0: WALL3, z1: look.step === "plate" ? 1 : 1.75 } : { x: s.x, y: s.y, ex: (c * s.len + n * s.h) / 2, ey: (n * s.len + c * s.h) / 2 + 0.06, z0: WALL3, z1: deep });
    if (s.word) out.push({ x: s.x, y: s.y - (s.round ? 0.75 : 0.35), ex: 0.9, ey: 0.3, z0: 0, z1: 0.6 });
  }
  // Figures: the body with its stand, and all the room its bat ever takes.
  for (const q of l.toys?.list ?? [])
    for (const [b, z1] of [[q.body, 0.45], [q.swing, 0.25]] as const) out.push({ x: (b.left + b.right) / 2, y: (b.low + b.high) / 2, ex: (b.right - b.left) / 2, ey: (b.high - b.low) / 2, z0: b === q.body ? WALL3 : -0.9, z1 });
  for (const r of l.rails) for (let k = 0; k <= 1; k += 0.4 / Math.max(1, r.length)) out.push({ ...r.at(k), ex: l.r + 0.25, ey: l.r + 0.25, z0: WALL3, z1: 0.5 });
  return out.sort((a, b) => b.y - a.y);
}
/** Those near a height of the wall. A camera that looks steeply moves their shadow a little way. */
function near(list: readonly Solid[], low: number, high: number): Solid[] {
  let [a, b] = [0, list.length];
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m].y > high + 4) a = m + 1;
    else b = m;
  }
  let i = a;
  while (i < list.length && list[i].y > low - 4) i++;
  return list.slice(a, i);
}
/** The ball, or both, at a moment. */
const ballsAt = (l: StepsLayout, t: number): Solid[] => (l.legs2 ? ([0, 1] as const) : ([0] as const)).flatMap((who) => {
  const b = ballAt(l, t, who);
  return b ? [{ x: b.x, y: b.y, ex: l.r + 0.05, ey: l.r + 0.05, z0: -l.r, z1: l.r }] : [];
});

/** The whole name is in this part of the picture. */
function inside(v: View3, ratio: number, s: Pick<SignSpot, "x" | "y" | "w" | "h">, z: Zone): boolean {
  for (const a of [-0.5, 0.5])
    for (const b of [-0.5, 0.5])
      for (const d of [0, DEEP * s.w]) {
        const [px, py] = inPicture(v, ratio, s.x + a * s.w, s.y + b * s.h, WALL3 + d);
        if (px < z.left || px > z.right || py < z.top || py > z.low) return false;
      }
  return true;
}
/* ------------------------------------------------------------------ */
/* The start                                                           */
/* ------------------------------------------------------------------ */

/** So long (seconds) it should be seen at the start, and so long at least. */
const READ = 1;
const LEAST = 0.6;
/** A title in these first seconds leaves the name less room. */
const FIRST = 3;
/** Smaller names, seen from further away, with the ball lower in the picture: for a song that runs off at once. */
interface Tries {
  backs: number[];
  sizes: number[];
  low: number;
}
const USUAL: Tries = { backs: [1, 1.15, 1.3, 1.45], sizes: [1, 0.9, 0.8, 0.7, 0.6, 0.5], low: LOW_BALL };
const HARD: Tries = { backs: [1, 1.25, 1.5, 1.75, 2], sizes: [0.9, 0.75, 0.6, 0.5, 0.4], low: 0.93 };

/** `until`: other words matter to it up to then. */
function atStart(l: StepsLayout, look: BeatStepsLook, sign: StepsSign, ratio: number, words: readonly Words[], solids: readonly Solid[]): { spot: SignSpot | null; until: number } {
  // When something comes in front of it too early it hangs higher.
  const cam = l.cam.slice();
  let best: { spot: SignSpot; cam: Float32Array; hold: StepsLayout["hold"] } | null = null;
  const long = (s: SignSpot) => s.to - l.start;
  let until = l.start + FIRST;
  for (const tries of [USUAL, HARD]) {
    for (const gap of [0.14, 0.5, 1, 1.6]) {
      l.cam.set(cam);
      l.hold = undefined;
      const { spot, over } = aboveSteps(l, look, sign, ratio, words, solids, gap, tries);
      until = Math.max(until, over);
      if (!best || long(spot) > long(best.spot) + 0.1) best = { spot, cam: l.cam.slice(), hold: l.hold };
      if (long(best.spot) >= READ) break;
    }
    if (best && long(best.spot) >= LEAST + 0.2) break;
  }
  const seen = best && long(best.spot) > LEAST;
  l.cam.set(seen ? best!.cam : cam);
  l.hold = seen ? best!.hold : undefined;
  return { spot: seen ? best!.spot : null, until };
}

/** Above everything that stands there. The camera waits for it, as long as no landing is out of the picture. */
function aboveSteps(l: StepsLayout, look: BeatStepsLook, sign: StepsSign, ratio: number, words: readonly Words[], solids: readonly Solid[], gap: number, tries: Tries): { spot: SignSpot; over: number } {
  // (Where nothing is landed on the ball only rolls.)
  const first = l.steps[0]?.at ?? l.start + 2;
  const zoom = zoomOf(look);
  const n = Math.min(l.cam.length, Math.ceil(9 * CAM_RATE));
  const time = (i: number) => l.start + i / CAM_RATE;
  const usual = Array.from({ length: n }, (_, i) => cameraAt(l, time(i), zoom));
  const zone = zoneOf(ratio, words, l.start, l.start + FIRST);
  const camera = look.camera ?? "tilt";
  const shape = signShape(sign);
  const seen = (i: number, y: number, back: number) => view3({ x: 0, y, view: usual[i].view * back }, camera, time(i) - l.start);
  /** The lowest the ball is in the next moment. */
  const lows = usual.map((_, i) => Math.min(...[0, 0.1, 0.2].flatMap((d) => ballsAt(l, time(i) + d).map((b) => b.y - l.r))));
  // (Where the camera is doesn't change what a height above it is in the picture.)
  const limit = (i: number, back: number) => lows[i] - wallAt(seen(i, 0, back), ratio, 0.5, tries.low, 0)[1];

  // (A rail begins higher than the first step.)
  const begin = Math.max(l.steps[0]?.y ?? -Infinity, ...ballsAt(l, l.start).map((b) => b.y));
  // (Up and down, some of the next steps stand higher than the first one.)
  const climbs = goesUp(look) ? 6 : 2.2;
  // It is back in its usual place before the name at the end is looked at, and before this is over.
  const home1 = Math.min(HOME, l.ending ? (l.ending.from - l.start) * 0.6 : HOME);
  const latest = Math.min(l.cam.length > n ? n - Math.ceil(HOME * CAM_RATE) - 14 : Infinity, l.ending ? Math.floor((l.ending.from - l.start - home1 - 0.1) * CAM_RATE) : Infinity);
  /** The camera stands still as long as the ball stays in the picture, then it follows, and comes back to its usual place. */
  const place = (go: { back: number; cam: number; goes: number }, i: number) => {
    if (go.goes === n && (i >= latest || go.cam > limit(i, go.back))) go.goes = i;
    const home = i < go.goes ? 0 : smooth((i - go.goes) / CAM_RATE / home1);
    const back = lerp(go.back, 1, home);
    return { y: lerp(i < go.goes ? go.cam : Math.min(go.cam, limit(i, back)), usual[i].y, home), back };
  };
  type Try = { spot: SignSpot; back: number; cam: number; score: number };
  let best: Try | null = null;
  for (const back of tries.backs)
    for (const k of tries.sizes) {
      const v0 = seen(0, 0, back);
      const [left, right] = [wallAt(v0, ratio, 0, 0.25)[0], wallAt(v0, ratio, 1, 0.25)[0]];
      const high = wallAt(v0, ratio, 0.5, 0)[1] - wallAt(v0, ratio, 0.5, 1)[1];
      const most = emblem(sign.style) ? [0.72, 0.4] : [0.82, 0.26];
      const w = Math.min((right - left) * Math.min(most[0] * sign.size, zone.right - zone.left - 0.06), high * most[1] * sign.size * shape, high * (zone.low - zone.top) * 0.94 * shape) * k;
      const h = w / shape;
      const x = (left + right) / 2;
      const topAt = wallAt(v0, ratio, 0.5, zone.top)[1];
      let cam = usual[0].y;
      let y = 0;
      for (let turn = 0; turn < 4; turn++) {
        // Above everything that is in front of the wall there, and above the ball's first hops.
        const v = seen(0, cam, back);
        let low = -Infinity;
        const see = (s: Solid) => {
          const b = hides(v, s);
          if (b.x1 > x - w / 2 - 0.15 && b.x0 < x + w / 2 + 0.15) low = Math.max(low, b.y1);
        };
        for (const s of solids) if (s.y > begin - 4 && s.y < begin + climbs) see(s);
        for (let t = l.start; t < first + 0.9; t += 0.06) for (const b of ballsAt(l, t)) see(b);
        y = low + gap + h / 2;
        cam = y + h / 2 + 0.03 * h - topAt;
      }
      // So far it stays in the picture.
      const go = { back, cam, goes: n };
      let gone = 0;
      for (const top = Math.max(zone.top - (words.length ? 0.01 : 0.05), 0.02); gone < n - 1; gone++) {
        const at = place(go, gone);
        if (inPicture(seen(gone, at.y, at.back), ratio, x, y + h / 2, WALL3)[1] < top) break;
      }
      const T = gone / CAM_RATE;
      const score = Math.min(T, 1.6) / 1.6 + 0.9 * k - (back - 1) * 0.4 - (go.goes < n && time(go.goes) < first ? 0.6 : 0);
      if (!best || score > best.score) best = { spot: { k: "start", x, y, w, h, from: l.start - 1, to: time(gone) }, back, cam, score };
    }
  const { spot } = best!;
  const go = { back: best!.back, cam: best!.cam, goes: n };
  const ways = usual.map((_, i) => place(go, i));
  const smoothed = soften(soften(Float32Array.from(ways, (w) => w.y), 7), 5);
  const still = new Float32Array(l.cam.length);
  const far = new Float32Array(l.cam.length).fill(1);
  for (let i = 0; i < n; i++) {
    l.cam[i] += smoothed[i] - usual[i].y;
    far[i] = ways[i].back;
    still[i] = 1 - smooth((time(i) - spot.to - 0.1) / 1.3);
  }
  l.hold = { still, back: soften(far, 6) };
  // As it is really seen: it goes before anything comes in front of it, or the edge of the picture cuts it.
  const mine = near(solids, spot.y - spot.h / 2, spot.y + spot.h / 2);
  for (let pass = 0; pass < 12; pass++) {
    const fits = [l.start, l.start + 0.5, l.start + 1].every((t) => {
      if (t > spot.to) return true;
      const { seen } = seenAt(l, look, t, ratio);
      return inside(seen, ratio, spot, PICTURE) && !covered(seen, ratio, spot, t, words);
    });
    if (fits) break;
    [spot.w, spot.h, spot.y] = [spot.w * 0.95, spot.h * 0.95, spot.y - spot.h * 0.025];
  }
  const over = spot.to + GOES + 0.1;
  spot.to = lastFree(l, look, ratio, spot, mine, words, l.start, spot.to);
  return { spot, over };
}

/** Until when the whole name is seen from `from` on, with time to go before it is not. */
function lastFree(l: StepsLayout, look: BeatStepsLook, ratio: number, s: SignSpot, solids: readonly Solid[], words: readonly Words[], from: number, to: number): number {
  for (let t = from; t < to + GOES; t += 1 / CAM_RATE) if (!free(l, look, ratio, s, solids, t, words)) return Math.max(from, t - GOES);
  return to;
}
/** Words of the user lie over it now. */
function covered(v: View3, ratio: number, s: SignSpot, t: number, words: readonly Words[]): boolean {
  const now = words.filter((w) => w.from <= t && w.to > t);
  if (!now.length) return false;
  const y = [-0.5, 0.5].flatMap((a) => [-0.5, 0.5].map((b) => inPicture(v, ratio, s.x + a * s.w, s.y + b * s.h, WALL3)[1]));
  return now.some((w) => Math.min(...y) < w.low && Math.max(...y) > w.top);
}
/** Nothing is in front of it, and it is all in the picture. */
function free(l: StepsLayout, look: BeatStepsLook, ratio: number, s: SignSpot, solids: readonly Solid[], t: number, words: readonly Words[] = [], zone = PICTURE): boolean {
  const { seen } = seenAt(l, look, t, ratio);
  if (!inside(seen, ratio, s, zone) || covered(seen, ratio, s, t, words)) return false;
  const b = box(s.x, s.y, s.w, s.h);
  // (The steps are gone when the shape at the end is there.)
  const steps = l.ending && t > l.ending.from + 0.36 ? [] : solids;
  return !steps.some((o) => over(hides(seen, o), b, 0.05)) && !ballsAt(l, t).some((o) => over(hides(seen, o), b, 0.03));
}

/* ------------------------------------------------------------------ */
/* The end                                                             */
/* ------------------------------------------------------------------ */

function atEnd(l: StepsLayout, look: BeatStepsLook, sign: StepsSign, ratio: number, words: readonly Words[], solids: readonly Solid[]): SignSpot | null {
  const e = l.ending;
  if (!e) return null;
  const zoom = zoomOf(look);
  const view = e.view / (zoom < 1 ? (1 + zoom) / 2 : 1);
  const zone = zoneOf(ratio, words, e.from, l.end);
  const high = emblem(sign.style);
  const shape = signShape(sign);
  const seen = (y: number, more: number) => view3({ x: 0, y, view: view * more }, look.camera ?? "tilt", e.done - l.start, 1);
  const size = (more: number, wide: number, tall: number) => {
    const v = seen(0, more);
    const [W, H] = [wallAt(v, ratio, 1, 0.5)[0] - wallAt(v, ratio, 0, 0.5)[0], wallAt(v, ratio, 0.5, 0)[1] - wallAt(v, ratio, 0.5, 1)[1]];
    const w = Math.min(wide * W, tall * sign.size * H * shape, (zone.low - zone.top) * 0.94 * H * shape);
    return { w, h: w / shape, H };
  };
  let spot: SignSpot;
  let cam = 0;
  let more = 1;
  if (!e.pieces.length) {
    // Alone: large, in the middle. Low in the picture Instagram has its buttons on the right.
    const { w, h } = size(1, high ? Math.min(0.76, 0.72 * sign.size) : 0.86 * Math.min(1.04, sign.size), high ? 0.46 : 0.3);
    const last = ballAt(l, e.from);
    const v = seenAt(l, look, e.from, ratio).seen;
    const under = Math.min(onWall(v, 0, (last?.y ?? e.y) - l.r - 0.7, -0.5)[1], onWall(v, 0, (last?.y ?? e.y) - l.r - 0.7, 0.5)[1]);
    const y = under - h / 2;
    cam = y - wallAt(seen(0, 1), ratio, 0.5, (zone.top + zone.low) / 2 - 0.01)[1];
    spot = { k: "end", x: 0, y, w, h, from: 0, to: l.end + 9 };
  } else {
    // The shape with the ball on top of it, and the name below; from further away when both don't fit.
    let top = -Infinity;
    for (let t = e.beats[0].at; t < l.end - 0.8; t += 0.04) for (const b of ballsAt(l, t)) top = Math.max(top, b.y + b.ey);
    const roof = Math.max(...e.pieces.map((p) => p.y + p.h / 2));
    const foot = Math.min(...e.pieces.map((p) => p.y - p.h / 2)) - (pairOf(look)?.text.trim() ? 1.15 : 0);
    top = Math.max(top, roof);
    let found: { y: number; w: number; h: number } | null = null;
    search: for (const k of [1, 0.85, 0.7])
      for (more = 1; more < 1.66; more += 0.05) {
        const { w, h, H } = size(more, Math.min(high ? 0.75 : 0.8, (high ? 0.74 : 0.8) * sign.size) * k, (high ? 0.37 : 0.24) * k);
        cam = foot;
        let y = 0;
        for (let turn = 0; turn < 4; turn++) {
          const v = seen(cam, more);
          y = Math.min(onWall(v, 0, foot, -0.5)[1], onWall(v, 0, foot, 0.5)[1]) - 0.22 * more - h / 2;
          cam = y - h / 2 - wallAt(seen(0, more), ratio, 0.5, zone.low)[1];
        }
        const v = seen(cam, more);
        const spare = Math.min(inPicture(v, ratio, 0, top, 0)[1] - 0.04, inPicture(v, ratio, 0, roof, 0)[1] - zone.top);
        found = { y, w, h };
        if (spare < 0) continue;
        cam -= (spare / 2) * H * 0.9;
        break search;
      }
    spot = { k: "end", x: 0, to: l.end + 9, from: 0, ...found! };
  }
  // The camera goes there, and no further to the side than it is.
  const was = l.legs2 ? e.y - 0.45 : e.y + 0.5;
  const at = (t: number) => clamp(Math.round((t - l.start) * CAM_RATE), 0, l.cam.length - 1);
  const side = l.camX[at(e.from)];
  for (let i = 0; i < l.cam.length; i++) {
    const k = smooth((l.start + i / CAM_RATE - e.from) / (e.done - e.from));
    if (k <= 0) continue;
    l.cam[i] += (cam - was) * k;
    l.camX[i] = lerp(side, 0, k);
  }
  e.view *= more;
  const v = seenAt(l, look, l.end, ratio).seen;
  spot.x = wallAt(v, ratio, 0.5, inPicture(v, ratio, 0, spot.y, WALL3)[1])[0];
  // A camera that sways must not cut it either.
  for (let pass = 0; pass < 8 && ![e.done, (e.done + l.end) / 2, l.end].every((t) => inside(seenAt(l, look, t, ratio).seen, ratio, spot, PICTURE)); pass++) [spot.w, spot.h] = [spot.w * 0.95, spot.h * 0.95];
  // It comes as soon as the way is free, or when the shape is nearly there.
  const mine = near(solids, spot.y - spot.h / 2, spot.y + spot.h / 2);
  const least = e.pieces.length ? lerp(e.from, e.done, 0.66) : e.from + 0.4;
  let from = l.end;
  while (from - 1 / CAM_RATE > least && free(l, look, ratio, spot, mine, from - 1 / CAM_RATE, words)) from -= 1 / CAM_RATE;
  spot.from = from;
  return l.end - from > 0.7 ? spot : null;
}

/* ------------------------------------------------------------------ */
/* On the way                                                          */
/* ------------------------------------------------------------------ */

/** Never more of them in one reel, and never closer together than this (seconds). */
const MOST = 3;
const APART = 3.5;

function onTheWay(l: StepsLayout, look: BeatStepsLook, sign: StepsSign, ratio: number, words: readonly Words[], solids: readonly Solid[], after: number): SignSpot[] {
  const shape = signShape(sign);
  const STEP = 0.1;
  const sizes = ratio >= 1.3 ? [0.4, 0.33, 0.26] : emblem(sign.style) ? [0.5, 0.42, 0.34] : [0.62, 0.52, 0.43];
  const end = (l.ending?.from ?? l.end) - 0.6;
  const views = new Map<number, View3>();
  const view = (i: number) => {
    let v = views.get(i);
    if (!v) views.set(i, (v = seenAt(l, look, l.start + i * STEP, ratio).seen));
    return v;
  };
  const found: (SignSpot & { worth: number })[] = [];
  for (let i = Math.ceil((after + APART - l.start) / STEP); i * STEP + l.start < end; i += 4) {
    const v = view(i);
    const mid = ratio < 0.8 ? 0.42 : 0.5;
    const t = l.start + i * STEP;
    const zone = { ...zoneOf(ratio, words, t - 1.5, t + 1.5), left: 0.03, right: 0.97 };
    const high = wallAt(v, ratio, 0.5, 0)[1] - wallAt(v, ratio, 0.5, 1)[1];
    for (const px of [0.5, 0.3, 0.7, 0.2, 0.8]) {
      const [x, y] = wallAt(v, ratio, px, mid);
      const wide = wallAt(v, ratio, 1, mid)[0] - wallAt(v, ratio, 0, mid)[0];
      for (const size of sizes) {
        const w = Math.min(size * sign.size * wide, 0.36 * high * shape);
        // (Too small to be read.)
        if (w < sizes[2] * 0.88 * wide) continue;
        const s: SignSpot = { k: "way", x, y, w, h: w / shape, from: 0, to: 0 };
        const mine = near(solids, s.y - s.h / 2, s.y + s.h / 2);
        const ok = (k: number) => k * STEP + l.start < end && k > 0 && free(l, look, ratio, s, mine, l.start + k * STEP, words, zone);
        if (!ok(i)) continue;
        let [a, b] = [i, i];
        while (i - a < 30 && ok(a - 1)) a--;
        while (b - i < 30 && ok(b + 1)) b++;
        const T = (b - a) * STEP;
        if (T < 1.2) continue;
        found.push({ ...s, from: l.start + a * STEP, to: l.start + b * STEP - GOES, worth: (w / wide) * Math.min(T, 2.2) });
        break;
      }
    }
  }
  found.sort((a, b) => b.worth - a.worth);
  const out: SignSpot[] = [];
  for (const { k, x, y, w, h, from, to } of found) {
    const s: SignSpot = { k, x, y, w, h, from, to };
    if (out.length >= MOST) break;
    if (s.from - after < APART || (l.ending && l.ending.from - s.to < APART - 1.5) || out.some((o) => s.from < o.to + APART && s.to > o.from - APART)) continue;
    out.push(s);
  }
  return out.sort((a, b) => a.from - b.from);
}

/* ------------------------------------------------------------------ */

/** From when to when. */
export type Times = readonly (readonly [number, number])[];

/** Hangs the name into a reel that is laid out, and turns the camera to it. Gives back at which times other words matter to it. */
export function hangSigns(l: StepsLayout, input: LayoutInput, words: readonly Words[] = []): Times {
  const sign = signOf(input.look);
  if (!sign || !l.legs.length) return [];
  const { look, ratio } = input;
  const solids = solidsOf(l, look);
  const end = sign.where === "start" ? null : atEnd(l, look, sign, ratio, words, solids);
  const { spot: start, until } = sign.where === "end" ? { spot: null, until: l.start } : atStart(l, look, sign, ratio, words, solids);
  const way = sign.way && l.end - l.start > SHORT ? onTheWay(l, look, sign, ratio, words, solids, start?.to ?? l.start - 2) : [];
  l.signs = [start, ...way, end].filter((s): s is SignSpot => !!s);
  if (sign.way) return [[-Infinity, Infinity]];
  const times: [number, number][] = [];
  if (sign.where !== "end") times.push([l.start, until]);
  if (sign.where !== "start" && l.ending) times.push([l.ending.from, Infinity]);
  return times;
}

/** How much of a name has come out of the wall, 0..1 (a little more as it arrives). */
export function signShown(s: SignSpot, t: number): number {
  const q = clamp((t - s.from) / SIGN_GROWS, 0, 1);
  // It comes with a little too much, like something that is thrown.
  const come = s.k === "start" ? 1 : q * q * (3 - 2 * q);
  return come * (1 - smooth((t - s.to) / GOES));
}
/** The name that is seen now, or the next one (it is made ready early). */
export function signAt(l: StepsLayout, t: number): { spot: SignSpot; shown: number } | null {
  const list = l.signs;
  if (!list?.length) return null;
  const spot = list.find((s) => t < s.to + GOES) ?? list[list.length - 1];
  return { spot, shown: signShown(spot, t) };
}
/** Something on the wall would be behind a name, or too close to it. */
export const signNear = (l: Pick<StepsLayout, "signs">, x: number, y: number, rx: number, ry = rx, gap = 0.35) => !!l.signs?.some((s) => Math.abs(s.x - x) < s.w / 2 + rx + gap && Math.abs(s.y - y) < s.h / 2 + ry + gap);
