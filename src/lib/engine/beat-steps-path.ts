/**
 * Where the ball of a "Beat Steps" reel is at every moment: it shoots to the right and down, to the left
 * and down, from step to step, and hits each one exactly on its beat. Fast notes are a staircase. While
 * nothing is played it rolls down a rail that winds from side to side, and at the end the steps fly
 * together into a shape. A step leans the way it has to for the ball to come off it as it does. Lengths are "world units": the picture is about 9.4 of them high,
 * x to the right, y up.
 *
 * Everything is worked out once from the hits (`layoutSteps`); after that each moment is a formula of
 * the time alone. Pure.
 */
import { endingPieces, framePieces, type Piece } from "./beat-steps-shapes";
import type { ArtSpot } from "./beat-steps-art";
import { toysOf } from "./beat-steps-figures";
import { cropOf, floorOf, hiddenOf, holeOf, mosaicOf, type Mosaic } from "./beat-steps-story";
import { FAR, mirrorTile, type Solid, throwBall, type Tile, TILE_H, tileGap, TUBE } from "./beat-steps-throw";
import { aloneAtEnd, endFrom, fromTheSide, longer, noShape, outToTheSide, type SignRoom, type SignSpot } from "./beat-steps-sign-way";
import { type PlacedToy, placeToys, type Toys } from "./beat-steps-toys";
import { hashString } from "./random";
import type { BeatStepsLook, StepHit, StepsKind } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (k: number) => {
  const q = clamp(k, 0, 1);
  return q * q * (3 - 2 * q);
};

/** A repeatable random number 0..1 from whole numbers. */
export function rnd(seed: number, a: number, b = 0): number {
  let t = (seed ^ Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x7f4a, 0xc2b2ae35)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Height of a step, and of one with words on it. */
export const STEP_H = 0.24;
export const WORD_H = 0.54;
/** The ball's radius at size 1. */
export const BALL_R = 0.46;
/** Radius of a tube that stands out of the wall. The ball hits its side. */
export const TUBE_R = 0.35;
/** Width of a curved plate, and how thick it is. It is hit like a tube. */
export const PLATE_W = 0.92;
const PLATE_H = 0.1;
/** Without a beat for longer than this (seconds) the ball glides on a rail. */
export const QUIET = 1.3;
/** Notes that come faster than this (seconds) are a staircase. */
const FAST = 0.2;
/** The jump off the end of a rail. */
export const LEAP = 0.55;
/** The same when the ball only rolls for a moment: most of the time it should be seen rolling. */
export const leapFor = (gap: number) => (gap > QUIET ? LEAP : clamp(gap * 0.36, 0.24, 0.47));
/** What the world shows from top to bottom. */
export const VIEW = 9.4;

export interface Step extends StepHit {
  /** When the ball lands, in the reel's seconds (`t` is the song's). */
  at: number;
  x: number;
  /** Middle of the step. */
  y: number;
  len: number;
  h: number;
  /** How far it leans, in radians: more than 0 = its right end is higher. */
  tilt: number;
  /** Which of the colours it has. */
  color: number;
  /** The step breaks when the ball leaves it. */
  strong: boolean;
  /** Another landing on the step with this number: there is no step of its own. */
  on?: number;
  /** Heard while the ball hangs on the edge or falls: the step shakes and lights up, the ball doesn't touch it. */
  air?: boolean;
  /** Two balls: which of them lands here. */
  who?: 0 | 1;
  /** A tube or a curved plate: (x, y) is its middle, and `tilt` only says from where the ball hits it. */
  round?: boolean;
  /** A small square tile: it stays lit. */
  tile?: boolean;
  /** Struck from any side, also from below: small, and it can face any way. */
  up?: boolean;
  /** No step at all: the bat of the figure with this number. */
  toy?: number;
}

/** One stretch of the way, from one landing to the next. */
export interface Leg {
  from: number;
  to: number;
  /** The ball's middle at both ends. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** How far it rises above its start. */
  peak: number;
  rail?: Rail;
  /** A way of its own: where the ball is at 0..1 of the time. */
  way?: (q: number) => { x: number; y: number };
}

/** The ball nearly falls off a step before the big moment. */
export interface Miss {
  /** Its first landing on that step. */
  from: number;
  /** When it slips. */
  slip: number;
  /** The big moment, where it lands. */
  to: number;
  /** The edge it hangs on. */
  x: number;
  y: number;
  side: 1 | -1;
}

/** The ground or the ceiling of a floor of the tower, with the hole the ball falls through. */
export interface Slab {
  /** Its edge that is seen: the top of a ground, the underside of a ceiling. */
  y: number;
  /** Middle of the hole, and half its width. */
  x: number;
  gap: number;
  /** The ceiling. */
  up: boolean;
}

export interface Rail {
  from: number;
  to: number;
  /** How long it is. */
  length: number;
  /** The ball's middle along it, 0..1, and the way it goes there. */
  at(k: number): { x: number; y: number; hx: number; hy: number };
  /** How far along it is at a time. */
  k(t: number): number;
  /** When it is somewhere along it. */
  time(k: number): number;
  /** The parts that are really there (0..1 along it), each under the ball or outside its turn. `side`: which way it runs. */
  parts: { a: number; b: number; side: 1 | -1 }[];
  /** Which of the colours it has. Missing = they take turns. */
  color?: number;
}

export interface Ending {
  /** The camera starts to move back. */
  from: number;
  /** All steps are in their place. */
  done: number;
  /** The end of the reel. */
  to: number;
  /** `own`: it keeps the colour of the step it comes from. */
  pieces: (Piece & { sx: number; sy: number; slen: number; color: number; go: number; own?: boolean })[];
  /** Middle of the shape. */
  y: number;
  view: number;
  /** Beats while the shape is there: it lights up on them. `air`: the ball is falling and lands on nothing. */
  beats: { at: number; p: number; air?: boolean }[];
}

export interface StepsLayout {
  steps: Step[];
  legs: Leg[];
  /** The way of the second ball, when there are two. */
  legs2?: Leg[] | null;
  rails: Rail[];
  ending: Ending | null;
  /** The reel's second of the drop (it is one of the landings). */
  drop: number | null;
  view: number;
  /** Radius of the ball. */
  r: number;
  start: number;
  end: number;
  miss: Miss | null;
  slabs: Slab[];
  /** The figures that hit the ball instead of steps, from the first one on. `list` has some more than were hit when the reel ends. */
  toys?: { list: PlacedToy[]; scale: number; half: number } | null;
  /** The picture the landings uncover. */
  mosaic: Mosaic | null;
  /** The little pictures on the wall. */
  art?: ArtSpot[];
  /** Where the user's name hangs on the wall, and when. */
  signs?: SignSpot[];
  /** While the name at the start is read, 30 times a second: how still the camera stands (0..1), and how much further away. */
  hold?: { still: Float32Array; back: Float32Array };
  /** Figures: so far to the right and up the camera goes along for whoever hits the ball, 30 times a second (see beat-steps-camera.ts). */
  aside?: [Float32Array, Float32Array];
  /** In the user's own photo: no steps are drawn, and the camera stands still in front of it. */
  place?: boolean;
  /** The camera's height, 30 times a second. */
  cam: Float32Array;
  camX: Float32Array;
}

/** Where on a leg the ball is: it rises `peak` and lands exactly at `to` (gravity is made to fit the time between the beats). */
export function onLeg(l: Leg, t: number): { x: number; y: number; vx: number; vy: number } {
  const T = Math.max(1e-3, l.to - l.from);
  const s = clamp(t - l.from, 0, T);
  if (l.way) {
    const [p, a, b] = [l.way(s / T), l.way(Math.max(0, s / T - 0.004)), l.way(Math.min(1, s / T + 0.004))];
    const dt = (Math.min(1, s / T + 0.004) - Math.max(0, s / T - 0.004)) * T;
    return { ...p, vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
  }
  const drop = l.y0 - l.y1;
  const root = Math.sqrt(2 * l.peak) + Math.sqrt(2 * Math.max(0.0001, l.peak + drop));
  const g = (root / T) ** 2;
  const v0 = Math.sqrt(2 * g * l.peak);
  return { x: lerp(l.x0, l.x1, s / T), y: l.y0 + v0 * s - (g * s * s) / 2, vx: (l.x1 - l.x0) / T, vy: v0 - g * s };
}

/** How far down the next step is, for the time until its beat. */
export const dropFor = (dt: number) => clamp(0.42 + 2.7 * dt, 0.5, 2.9);
/** How high the ball jumps before it. */
export const peakFor = (dt: number, p: number) => clamp(dt * (0.7 + 1.1 * p), 0.04, 1.7);

/** How wide a step with this word is. */
const wordLen = (w: string) => clamp(0.75 + 0.155 * Math.max(...lines(w).map((x) => x.length)), 1.35, 2.5);

/** A step's words on one line, or on two when they are long. */
export function lines(word: string): string[] {
  const parts = word.split(" ");
  if (word.length <= 11 || parts.length < 2) return [word];
  let best = [word];
  let most = word.length;
  for (let i = 1; i < parts.length; i++) {
    const two = [parts.slice(0, i).join(" "), parts.slice(i).join(" ")];
    const long = Math.max(two[0].length, two[1].length);
    if (long < most) [best, most] = [two, long];
  }
  return best;
}

export interface LayoutInput {
  /** The landings, in the reel's seconds, in order. */
  hits: (StepHit & { at: number })[];
  drop: number | null;
  /** The reel's seconds this is drawn in. */
  start: number;
  end: number;
  look: BeatStepsLook;
  seed: string;
  /** Width / height of the frame. */
  ratio: number;
  /** What a name on the wall asks of the ball's way. */
  sign?: SignRoom | null;
  /** Gaps between two landings longer than this (seconds) are rolled on a rail. Missing = QUIET. */
  roll?: number;
  /** Landings (when they are) the ball jumps to all the same: it would roll on hardly anything, see orJump(). */
  jump?: readonly number[];
  /** Another way up and down, when the first one has no room for its rails. And the size the ball had there. */
  other?: boolean;
  size?: number;
  /** Figures are placed in little pieces (see placeToys). */
  bits?: boolean;
}

/** How far it is on the held step from the landing to the edge. */
const EDGE = 1.2;
/** The last moment of a floor of the tower: the ball falls out through the ground. */
const FALL = 0.85;

/** The shape that fits into w × h. */
const fit = (ratio: number, w: number, h: number) => (w / h > ratio ? { w: h * ratio, h } : { w, h: w / ratio });

/**
 * Which landings before the big moment become the near miss: the step it is held on (`first`), its last
 * landing there and the big one. Null when the song leaves no time for it.
 */
export function edgeOf(hits: readonly { at: number }[], drop: number | null): { first: number; last: number; drop: number } | null {
  if (drop == null) return null;
  // The nearest landing, as for the burst.
  let d = -1;
  hits.forEach((h, i) => {
    const off = Math.abs(h.at - drop);
    if (off < 0.13 && (d < 0 || off < Math.abs(hits[d].at - drop))) d = i;
  });
  if (d < 2) return null;
  let last = d - 1;
  while (last > 0 && hits[d].at - hits[last].at < 0.42) last--;
  const hang = hits[d].at - hits[last].at;
  if (last < 1 || hang > 3.4) return null;
  let first = last;
  while (first > 1 && hits[d].at - hits[first - 1].at <= Math.max(1.75, hang + 0.6) && hits[first].at - hits[first - 1].at <= QUIET) first--;
  return { first, last, drop: d };
}

/** Rolls to the edge, hangs there, tips over it and falls to the next step. */
function slipping(x0: number, seat: number, edge: number, x1: number, y1: number, side: 1 | -1, r: number, slip: number, T: number): (q: number) => { x: number; y: number } {
  const TIP = 0.42;
  const lean = 0.95;
  const tip = (u: number) => {
    const a = lean * (u / TIP) ** 2;
    return { x: edge + side * r * Math.sin(a), y: seat - r * (1 - Math.cos(a)) };
  };
  const a = tip(TIP);
  // It leaves the edge as fast as it came round it.
  const w = (2 * lean) / TIP;
  const [vx, vy] = [side * r * Math.cos(lean) * w * (1 - TIP), -r * Math.sin(lean) * w * (1 - TIP)];
  return (q) => {
    if (q < slip) {
      const k = q / slip;
      const roll = smooth(k / 0.55);
      // It rocks on the edge, less and less.
      const rock = k > 0.55 ? Math.sin((k - 0.55) * slip * T * 11) * 0.07 * (1 - (k - 0.55) / 0.45) : 0;
      return { x: lerp(x0, edge, roll) - side * Math.abs(rock), y: seat };
    }
    const u = (q - slip) / (1 - slip);
    if (u < TIP) return tip(u);
    const v = (u - TIP) / (1 - TIP);
    return { x: a.x + vx * v + (x1 - a.x - vx) * v * v, y: a.y + vy * v + (y1 - a.y - vy) * v * v };
  };
}

/** A fall from (x0, y0) that goes through the hole of a slab and on. */
function through(from: number, to: number, x0: number, y0: number, hole: Slab, peak: number): Leg {
  const [T, y1] = [to - from, hole.y - 2.2];
  const root = Math.sqrt(2 * peak) + Math.sqrt(2 * (peak + y0 - y1));
  const s = (Math.sqrt(2 * peak) + Math.sqrt(2 * Math.max(0, peak + y0 - hole.y))) / root;
  return { from, to, x0, y0, x1: x0 + (hole.x - x0) / s, y1, peak };
}

/** The ball also goes up, against any kind of step. (A tower and a near fall need steps it can lie on.) */
export const goesUp = (look: BeatStepsLook) => !!toysOf(look) || look.style === "3d" && look.way === "updown" && look.step !== "toy" && !look.almost && !look.floor?.on && !look.pair?.on && !look.place?.on;

/** Which instrument the how-many-th step of a "band" is. */
export const bandKind = (n: number): StepsKind => (["drum", "piano", "guitar", "bars", "disc"] as const)[n % 5];
/** How much room a step takes when it is struck from every side. */
function solidOf(kind: StepsKind, i: number): Solid {
  const one = kind === "band" ? bandKind(i) : kind;
  return one === "tube" ? { h: TUBE, round: true } : one === "drum" || one === "crystal" ? { h: 0.21 } : one === "guitar" ? { h: TILE_H, wide: 1.08 } : { h: TILE_H };
}

/** What of a figure's bat counts as a step: where the ball strikes the blade. */
const TOY_TILE = { len: 0.5, h: 0.1 };
/** Figures are seen from nearer than steps. */
const NEARER = 1.2;
/** How much is seen from top to bottom. */
export const viewFor = (look: BeatStepsLook, ratio: number) => (ratio < 1 ? VIEW : 7.6) / (toysOf(look) ? NEARER : 1);
/** Half the width the figures stand in that hit the ball. Seen from further away it stays the same, so nobody moves: on the wall beside them others watch (see onlookers). */
const toyRoom = (ratio: number, view: number) => Math.min(ratio > 1.2 ? 4.6 : 3.4, (view * NEARER * ratio) / 2);
/** A bigger ball has no room between tiles above and below it. */
export const UP_SIZE = 1.05;

/** Ways off the last tile onto a rail: how high it jumps first, how far down and how far to the side the rail begins. */
const LEAVE = { peak: [0.05, 0.35, 0.7, 1.1, 1.6], down: [1.05, 1.7, 2.6, 3.4, 4.4, 5.4], far: [0.55, 0.9, 1.5, 2.2, 3, 0.3, 0], pull: 24 };

/** So long (seconds) before the end nothing was heard: the song ends softly. */
const SOFT_END = 1.2;
/** The time the ending takes, for a reel this long. */
export const endingTime = (seconds: number) => clamp(seconds * 0.16, 1.8, 4.2);

export const layoutSteps = (input: LayoutInput): StepsLayout => orJump(input, layOut);

function layOut(input: LayoutInput): Laid {
  const { start, end, look } = input;
  // The live picture is a pixel wider or lower than 9:16. A way that is found by trying must not change with that.
  const ratio = goesUp(look) ? Math.round(input.ratio * 80) / 80 : input.ratio;
  const seed = hashString(input.seed);
  const view = viewFor(look, ratio);
  const half = Math.min(3.4, (view * ratio) / 2);
  const reach = Math.max(0.5, half - 1.12);
  /** Between two rows of tubes: the ball is smaller there, and always goes from one side to the other. */
  const plate = look.step === "plate";
  const up = goesUp(look);
  const round = (look.step === "tube" || plate) && look.style === "3d";
  const tile = look.step === "tile" && look.style === "3d";
  // (Every size of the ball is another way between the tiles: only some, so the slider stays quick.)
  const ball = goesUp(look) ? clamp(Math.round(look.ballSize * 10 - 0.5) / 10 + 0.05, 0.55, UP_SIZE) : clamp(look.ballSize, 0.5, 1.6);
  let r = BALL_R * ball * (round || tile || up ? 0.74 : 1);
  /** How far from the middle the ball can hit a tube. */
  const lane = Math.max(0.4, half - r - TUBE_R * 2 - 0.12);
  const colors = Math.max(1, look.colors.length);
  /** Figures hit the ball: where they stand and how it flies is found in beat-steps-toys.ts. */
  const crew = toysOf(look);
  const quiet = input.roll ?? QUIET;
  const jumps = input.jump ?? [];

  // On a floor of the tower the last moment belongs to the fall through the ground.
  const all = input.hits.filter((h) => h.at >= start - 1e-6 && h.at < end - (input.look.floor?.on ? FALL : 0.02));
  const hidden = hiddenOf(look);
  const floor = floorOf(look);
  const crop = hidden ? cropOf(hidden, ratio) : null;
  // The whole picture at the end, in a frame made of the steps.
  const whole = crop && fit(crop.ratio, Math.min(half * 2 * 1.12 * 0.84, 7), view * (floor ? (hidden!.text.trim() ? 0.48 : 0.56) : hidden!.text.trim() ? 0.6 : 0.66));
  const shape = whole ? framePieces(whole.w, whole.h) : noShape(start, end, input.sign) ? [] : endingPieces(look, Math.min(half * 2 * 1.12 * 0.9, 6.4) * (input.sign?.shape ?? 1), view * (floor ? 0.58 : 0.66) * (input.sign?.shape ?? 1));
  // The ending starts on a beat: the last landing on a normal step.
  let last = all.length - 1;
  const endAt = shape.length || input.sign?.shape ? endFrom(start, end, input.sign, endingTime(end - start)) : null;
  if (endAt != null) while (last > 0 && all[last].at > endAt) last--;
  const withEnd = endAt != null && last >= 0;
  /** Figures: after a break one of them sends the ball off into the end. Where a beat comes right then, that one is hit. */
  const leaves = withEnd ? (shape.length ? end - endingTime(end - start) : endAt) : start;
  if (crew) while (all[last + 1]?.at < leaves + 0.6 && leaves - all[last].at > SOFT_END) last++;
  const hits = all.slice(0, last + 1);

  /* The steps: first where the ball hits them, then how they stand. */
  const steps: Step[] = [];
  const legs: Leg[] = [];
  const rails: Rail[] = [];
  /** The ball's middle at each landing. */
  const spots: { x: number; y: number }[] = [];
  // (Where it also rolls for a moment only, a tube must fit beside the end of every rail.)
  const wideRail = input.roll && round ? Math.min(reach, lane - 0.25) : reach;
  const addRail = (from: number, to: number, x0: number, y0: number, side: 1 | -1) => {
    const rail = windingRail(from, to, x0, y0, side, wideRail);
    const [a, b] = [rail.at(0), rail.at(1)];
    rails.push(rail);
    legs.push({ from, to, x0: a.x, y0: a.y, x1: b.x, y1: b.y, peak: 0, rail });
    return { x: b.x, y: b.y, dir: (b.hx < 0 ? -1 : 1) as 1 | -1 };
  };
  /** The tiles the ball must not touch, the last one as it will stand when the ball leaves it this way. */
  const standing = (out: Leg): Tile[] => {
    const tiles = steps.map((k) => ({ x: k.x, y: k.y, nx: -Math.sin(k.tilt), ny: Math.cos(k.tilt), len: k.len, h: k.h, ...(k.round && k.h >= k.len && { round: true }) }));
    const into = legs[legs.length - 1];
    if (into && into.to === out.from && !into.rail && tiles.length && steps[steps.length - 1].at === out.from) {
      const [a, b] = [onLeg(into, out.from), onLeg(out, out.from)];
      const own = tiles.pop()!;
      tiles.push(mirrorTile(out.x0, out.y0, a.vx, a.vy, b.vx, b.vy, r, own.len, own));
    }
    return tiles;
  };
  /** Where the ball has been near its last tile, without the way to it: turned for the way out, the tile must not stand there. */
  const been = (x0: number, y0: number) => {
    const at: { x: number; y: number }[] = [];
    for (const l of legs.slice(0, -1)) {
      if (Math.min(l.y0, l.y1) > y0 + 4 || Math.max(l.y0, l.y1) < y0 - 4) continue;
      for (let t = l.from; t < l.to; t += 0.02) {
        const p = l.rail ? l.rail.at(l.rail.k(t)) : onLeg(l, t);
        if (Math.abs(p.y - y0) < 1.2 && Math.abs(p.x - x0) < 1.2) at.push(p);
      }
    }
    return (own: Tile | undefined) => (own ? at.reduce((m, p) => Math.min(m, tileGap(own, p.x, p.y) - r), 9) : 9);
  };
  /** From a landing onto a rail. Off a tube it first falls clear of it. */
  const glide = (from: number, to: number, x0: number, y0: number, side: 1 | -1) => {
    if (goesUp(look) && to - from > 1) {
      // Tiles stand all around it: of some ways down, to both sides, the one with the most room.
      let best = { s: side, x: x0, y: y0, T: 0.34, peak: 0.05, room: -9 };
      const earlier = been(x0, y0);
      const tries = LEAVE.peak.flatMap((peak) => LEAVE.down.flatMap((down) => LEAVE.far.flatMap((far) => [side, -side as 1 | -1].map((s) => ({ peak, down, far, s })))));
      for (const { peak, down, far, s } of tries) {
        const T = Math.sqrt((2 * peak) / LEAVE.pull) + Math.sqrt((2 * (peak + down)) / LEAVE.pull);
        if (T > (to - from) * 0.6) continue;
        const edge = Math.max(reach, half - r - 0.25);
        const [x, y] = [clamp(x0 + s * far, -edge, edge), y0 - down];
        // (From the side of the picture it rolls back in.)
        const roll = (Math.abs(x) > reach * 0.9 ? -Math.sign(x) : s) as 1 | -1;
        const fall: Leg = { from, to: from + T, x0, y0, x1: x, y1: y, peak };
        const tiles = standing(fall);
        let room = earlier(tiles[tiles.length - 1]);
        const see = (p: { x: number; y: number }) => {
          for (const k of tiles) if (Math.abs(k.y - p.y) < 1.2) room = Math.min(room, tileGap(k, p.x, p.y) - r);
        };
        for (let t = 0.02; t < T && room > best.room; t += 0.02) see(onLeg(fall, from + t));
        if (room <= best.room + 0.01) continue;
        const rail = windingRail(from + T, to, x, y, roll, reach);
        for (let t = from + T; t < to && room > best.room; t += 0.03) see(rail.at(rail.k(t)));
        if (room > best.room + 0.01) best = { s: roll, x, y, T, peak, room };
        if (best.room > 0.04) break;
      }
      legs.push({ from, to: from + best.T, x0, y0, x1: best.x, y1: best.y, peak: best.peak });
      return addRail(from + best.T, to, best.x, best.y, best.s);
    }
    const short = to - from < 0.7;
    if (!round || (short && !input.roll)) return addRail(from, to, x0, y0, side);
    const [fall, down] = short ? [(to - from) * 0.45, 0.85] : [0.34, 1.05];
    const [x1, y1] = [x0 + side * 0.55, y0 - down];
    legs.push({ from, to: from + fall, x0, y0, x1, y1, peak: 0.05 });
    return addRail(from + fall, to, x1, y1, side);
  };
  /** From the last landing up and onto the shape at the end, where the ball keeps the beat. */
  const intoShape = (off: { x: number; y: number }, from: number, high: number, r: number) => {
    const time = end - from;
    const done = from + Math.min(time * 0.5, 1.7);
    const under0 = off.y - high / 2 - r;
    const cy = under0 - (whole ? Math.max(2.2, whole.h * 0.5) : 2.2);
    const all1 = shape.map((p) => ({ ...p, y: p.y + cy }));
    const under = all1.filter((p) => Math.abs(p.x) < p.len / 2 + r * 0.55);
    const seat = Math.max(...(under.length ? under : all1).map((p) => p.y + p.h / 2)) + r;
    const beats = all.slice(last + 1).map((h) => ({ at: h.at, p: h.p }));
    let arrive = beats.find((b) => b.at >= from + (done - from) * 0.72)?.at ?? done;
    if (arrive > done + 0.9) arrive = done;
    const leg: Leg = { from, to: arrive, x0: off.x, y0: off.y, x1: 0, y1: seat, peak: Math.max(0.9, seat - off.y + 0.9) };
    return { done, under0, cy, seat, arrive, beats, legs: [leg] };
  };
  let dir: 1 | -1 = rnd(seed, 1) < 0.5 ? -1 : 1;
  let x = dir * (round ? 0.36 : reach * 0.6);
  let y = 0;
  let color = Math.floor(rnd(seed, 2) * colors);

  let ending: Ending | null = null;

  /* The way in */
  const first = hits[0];
  const slabs: Slab[] = [];
  const gap = r + 0.34;
  const wide = half - gap - 0.1;
  if (first && floor && floor.n > 1) {
    // Through the ceiling, where the last reel's ball left.
    const hole = holeOf(floor.n - 1) * wide;
    const wait = first.at - start;
    dir = hole > 0 ? -1 : 1;
    if (wait > QUIET + 0.9) {
      slabs.push({ y: 3.1, x: hole, gap, up: true });
      const down = start + 0.62;
      legs.push({ from: start, to: down, x0: hole, y0: 3.4, x1: hole, y1: 0, peak: 0 });
      const off = addRail(down, first.at - LEAP, hole, 0, dir);
      dir = off.dir;
      x = clamp(off.x + dir * 1.1, -reach, reach);
      y = off.y - dropFor(LEAP);
      legs.push({ from: first.at - LEAP, to: first.at, x0: off.x, y0: off.y, x1: x, y1: y, peak: 0.12 });
    } else {
      // Until its first beat is near it waits in the hole.
      const from = Math.min(Math.max(start, first.at - 0.8), first.at - 0.45);
      const high = clamp((first.at - from) * 5, 2.7, 3.5);
      x = clamp(hole + dir * 0.45, -reach, reach);
      slabs.push({ y: high, x: hole, gap, up: true });
      legs.push({ from, to: first.at, x0: hole, y0: high + 0.3, x1: x, y1: y, peak: 0 });
    }
    spots.push({ x, y });
  } else if (first) {
    const wait = first.at - start;
    if (wait > QUIET) {
      const off = addRail(start - 0.5, first.at - LEAP, -dir * (half + 0.5), 0, dir);
      dir = off.dir;
      x = clamp(off.x + dir * 1.1, -reach, reach);
      y = off.y - dropFor(LEAP);
      legs.push({ from: first.at - LEAP, to: first.at, x0: off.x, y0: off.y, x1: x, y1: y, peak: 0.12 });
    } else {
      // It falls in from the top. (`from` is before the start when the first beat comes at once.)
      const from = Math.min(start, first.at - 0.45);
      if (input.sign?.start) legs.push(fromTheSide(from, first.at, x, y, dir, crew ? input.sign.near : input.sign.out));
      else legs.push({ from, to: first.at, x0: x - dir * 1.3, y0: y + (look.loop ? view * 0.62 + r : clamp((first.at - from) * 5.2, 2.4, 4.6)), x1: x, y1: y, peak: 0 });
    }
    spots.push({ x, y });
  } else if (input.sign) {
    // Not one sound to land on, but a name to be seen: it rolls all the time, and leaves when the name comes.
    const off = addRail(start - 0.5, endAt ?? end + 0.5, -dir * (half + 0.5), 0, dir);
    if (endAt != null) {
      const out = aloneAtEnd({ from: endAt, end, off, out: input.sign.out, view, side: off.x > 0 ? 1 : -1, beats: [] });
      legs.push(...out.legs);
      ending = out.ending;
    }
  } else if (input.roll) {
    // Not one sound to land on: it rolls all the time.
    addRail(start - 0.5, end + 0.5, -dir * (half + 0.5), 0, dir);
  }

  /* From step to step: a few of them in one way, then another way. */
  const way = (look.way === "updown" ? look.wayWas : look.way) ?? "mix";
  let figure: "zigzag" | "walls" | "stairs" = way === "stairs" ? "stairs" : "zigzag";
  let left = 8;
  let middle = round ? clamp(x - dir * 0.36, 0.5 - lane, lane - 0.5) : 0;
  const reads = hits.some((h) => h.word);
  // How far down the last jump went, and whether the way turned there.
  let fell = 9;
  let turned = false;
  /** The last jump was on stairs. */
  let ran = false;
  const edge = look.almost ? edgeOf(hits, input.drop) : null;
  // The step it is held on is on one side, so there is room to the edge and beyond it.
  const roomy = (i: number, at: number) => (edge?.first === i ? Math.max(Math.abs(at), EDGE + 0.8 - reach, 0.5) * (at < 0 ? -1 : 1) : at);
  let miss: Miss | null = null;
  /** Up and down, from tile to tile: that way is found in beat-steps-throw.ts. */
  const thrown = first && goesUp(look) && !crew ? throwBall({ at: hits.map((h) => h.at), seed: input.other ? (seed + 104729) | 0 : seed, half, r, solid: (i) => solidOf(look.step, i), come: [...legs], ...(input.roll && { ride: input.roll, jump: jumps, size: input.size }), leave: (x) => ({ vx: -Math.sign(x || 1) * Math.max(0.5, Math.abs(x) / 0.9), vy: 4 }) }) : null;
  if (thrown) {
    r = thrown.r;
    legs.push(...thrown.legs);
    // (Gaps are made in them below: the kept way itself stays whole.)
    rails.push(...(look.there || input.roll ? thrown.rails.map((x) => ({ ...x })) : thrown.rails));
    spots.push(...thrown.spots.slice(1));
  }
  let toys: Toys | null = null;
  /** The last hit of a figure before the end: one more than the last beat, when the ball has rolled there. */
  let end0 = hits[hits.length - 1]?.at ?? start;
  if (crew && first) {
    // Hits that nobody hears. After a long soft end one sends the ball off into the shape; without a shape
    // the game simply goes on, so there are figures in the picture until the last moment.
    const more: number[] = [];
    if (withEnd) {
      if (leaves - end0 > SOFT_END) more.push((end0 = leaves));
    } else for (let k = 0, t = Math.max(end + 0.12, end0 + 0.4); k < 6; k++, t += 0.45) more.push(t);
    toys = placeToys({
      at: [...hits.map((h) => h.at), ...more],
      p: [...hits.map((h) => h.p), ...more.map(() => 0.6)],
      seed: input.other ? (seed + 104729) | 0 : seed,
      half: toyRoom(ratio, view),
      ball: clamp(Math.round(look.ballSize * 10) / 8.5, 0.7, 1.25),
      room: crew.figure.room,
      come: [...legs],
      ...(input.roll && { ride: input.roll, jump: jumps }),
      leave: (x, y, r) => (withEnd ? (shape.length ? intoShape({ x, y }, end0, TOY_TILE.h, r).legs[0] : aloneAtEnd({ from: end0, end, off: { x, y }, out: input.sign!.near, view, side: x > 0 ? 1 : -1, beats: [] }).legs[0]) : { from: end, to: end + 1, x0: x, y0: y, x1: x * 0.3, y1: y - 2, peak: 0.8 }),
    }, input.bits);
    // (Zoomed out, the ball comes from further away.)
    if (input.sign?.start && !legs[0].rail) legs[0] = longer(legs[0], "from", -dir * input.sign.out);
    r = toys.r;
    legs.push(...toys.legs);
    rails.push(...toys.rails.map((x) => ({ ...x })));
    spots.push(...toys.spots.slice(1));
  }
  for (let i = thrown || toys ? hits.length : 1; i < hits.length; i++) {
    const [was, h] = [hits[i - 1], hits[i]];
    const dt = h.at - was.at;
    if (edge && i === edge.first + 1) {
      // It stays on this step: with every sound a hop closer to the edge, there it hangs, slips, and is saved on the big beat.
      const side = (x > 0 ? -1 : 1) as 1 | -1;
      const [x0, seat, end] = [x, y, x + side * EDGE];
      const near = x0 + side * EDGE * 0.72;
      let at = x0;
      for (let k = edge.first + 1; k <= edge.last; k++) {
        const to = lerp(x0, near, (k - edge.first) / (edge.last - edge.first));
        const T = hits[k].at - hits[k - 1].at;
        legs.push({ from: hits[k - 1].at, to: hits[k].at, x0: at, y0: seat, x1: to, y1: seat, peak: clamp(T * (0.22 + 0.4 * hits[k].p), 0.02, 0.5) });
        at = to;
        spots.push({ x: at, y: seat });
      }
      const [from, to] = [hits[edge.last].at, hits[edge.drop].at];
      const T = to - from;
      const fall = clamp(T * 0.6, 0.24, 0.52);
      x = end + side * 0.8;
      y = seat - clamp(1.1 + 1.5 * T, 1.7, 2.4);
      legs.push({ from, to, x0: at, y0: seat, x1: x, y1: y, peak: 0, way: slipping(at, seat, end, x, y, side, r, 1 - fall / T, T) });
      miss = { from: hits[edge.first].at, slip: to - fall, to, x: end, y: seat - r, side };
      // What is heard on the way is still heard on the step.
      for (let k = edge.last + 1; k < edge.drop; k++) spots.push({ x: end - side * 0.25, y: seat });
      spots.push({ x, y });
      dir = side;
      [fell, turned, ran] = [9, false, false];
      i = edge.drop;
      continue;
    }
    if (dt > quiet && !jumps.includes(h.at)) {
      const side = (round ? -dir : Math.abs(x) > 0.4 ? -Math.sign(x) : dir) as 1 | -1;
      const leap = leapFor(dt);
      const off = glide(was.at, h.at - leap, x, y, side);
      dir = off.dir;
      x = roomy(i, clamp(off.x + dir * 1.1, -(round ? lane : reach), round ? lane : reach));
      // (Never back against its way: the tube would be on the wrong side, and the ball would go through it.)
      if (round && (x - off.x) * dir < 0.05) x = off.x + dir * 0.05;
      // The rows of tubes go on where the rail ended.
      if (round) middle = clamp(x - dir * 0.36, 0.5 - lane, lane - 0.5);
      // (After a short rail there is less time to fall, but the ball needs its room under the rail.)
      y = off.y - (dt > QUIET ? dropFor(LEAP) : Math.max(dropFor(leap), 2 * r + 0.5));
      legs.push({ from: h.at - leap, to: h.at, x0: off.x, y0: off.y, x1: x, y1: y, peak: (0.12 + 0.2 * h.p) * (leap / LEAP) });
      spots.push({ x, y });
      // (The rail is close above it: the next jump must not go up into that.)
      [fell, turned, ran] = [dt > QUIET ? 9 : off.y - y - 2 * r + 0.78, false, false];
      continue;
    }
    if (--left <= 0 && dt >= FAST) {
      const pick = rnd(seed, 13, i);
      // Between steep walls words could not be read.
      figure = way === "stairs" ? "stairs" : figure !== "zigzag" ? "zigzag" : way === "mix" && (pick < 0.5 || reads) ? "stairs" : reads ? "zigzag" : "walls";
      left = 5 + Math.floor(rnd(seed, 16, i) * 6);
      middle = (rnd(seed, 17, i) - 0.5) * (round ? 1.6 * (lane - 0.5) : reach * 0.7);
    }
    const [x0, y0] = [x, y];
    const before = dir;
    let peak = peakFor(dt, h.p);
    let drop = dropFor(dt) * lerp(0.95, 1.08, rnd(seed, 11, i));
    if (round) {
      // To and fro between the rows, deep enough for the next tube of the same row to be clear of this one.
      dir = -dir as 1 | -1;
      const wide = clamp(0.24 + 0.3 * dt, 0.27, 0.5);
      x = clamp(middle + dir * wide, -lane, lane);
      if ((x - x0) * dir < 0.45) x = x0 + dir * 0.45;
      drop = clamp(0.34 + 1.85 * dt, 0.58, 2.1) * lerp(0.96, 1.06, rnd(seed, 11, i));
      // Room above the board it hangs on: it hops to its edge under the tube before.
      if (edge?.first === i) drop = Math.max(drop, 1.25);
      // After fast notes the ball crosses in wider jumps: deep enough to pass under the plate before.
      if (plate && dt < 0.3 && (hits[i + 1]?.at ?? 0) - h.at > dt * 1.4) drop += 0.34;
      y -= drop;
      legs.push({ from: was.at, to: h.at, x0, y0, x1: x, y1: y, peak: 0.01 + 0.09 * dt * h.p });
      spots.push({ x, y });
      [fell, turned, ran] = [9, false, false];
      continue;
    }
    if (dt < FAST) {
      const far = 0.38 + 4 * dt;
      if (Math.abs(x + dir * far) > reach * 1.12) dir = -dir as 1 | -1;
      x += dir * far;
      drop = 0.32 + 2.2 * dt;
      // The next one turns: deeper already, so the ball comes back under this staircase freely.
      if (Math.abs(x + dir * far) > reach * 1.12) drop += 0.24;
      peak = 0.02 + 0.5 * dt;
    } else if (figure === "stairs") {
      const far = clamp(0.62 + 1.25 * dt, 0.8, 1.6);
      if (Math.abs(x + dir * far) > reach * 1.15) dir = -dir as 1 | -1;
      x += dir * far;
    } else {
      // Off a staircase it first goes on the same way: turning there would lead back under the stairs.
      if (!ran || Math.abs(x + dir * 0.9) > reach * 1.1) dir = -dir as 1 | -1;
      const wide = figure === "walls" ? clamp(0.72 + 0.6 * dt, 0.8, 1.15) : clamp(0.6 + 1.3 * dt, 0.8, reach);
      x = clamp(middle + dir * wide * lerp(0.86, 1.08, rnd(seed, 12, i)), -reach, reach);
      // It must always be seen to cross over.
      if ((x - x0) * dir < 0.9) x = x0 + dir * 0.9;
      if (figure === "walls") [peak, drop] = [0.015 + 0.12 * dt * h.p, clamp(0.55 + 2.3 * dt, 1.05, 2.4)];
    }
    // Where stairs turn, the way back goes under the steps before.
    const straight = dt < FAST || figure === "stairs";
    if ((straight || ran) && dir !== before) drop += straight ? 0.26 : 0.6;
    if (turned) drop += 0.26;
    turned = (straight || ran) && dir !== before;
    ran = straight;
    // It must not jump into the step it was on before.
    peak = Math.min(peak, Math.max(0.03, fell - 1.02));
    fell = drop;
    // Leave room for the words of this step and of the one before.
    if (h.word) drop += (lines(h.word).length > 1 ? WORD_H * 1.45 : WORD_H) * 0.45;
    y -= drop;
    x = roomy(i, x);
    legs.push({ from: was.at, to: h.at, x0, y0, x1: x, y1: y, peak });
    spots.push({ x, y });
  }

  hits.forEach((h, i) => {
    const word = look.words && h.word ? h.word : undefined;
    if (miss && edge && i > edge.first && i < edge.drop) {
      const s = steps[edge.first];
      steps.push({ ...h, word, x: spots[i].x, y: s.y, len: s.len, h: s.h, tilt: 0, color: s.color, strong: false, on: edge.first, ...(i > edge.last && { air: true }) });
      return;
    }
    const tall = word ? (lines(word).length > 1 ? WORD_H * 1.45 : WORD_H) : STEP_H;
    // Only a glass block is as high as its words; under the others they hang in the air.
    const height = look.step === "glass" ? tall : STEP_H;
    if (i) color = (color + 1 + (colors > 2 && rnd(seed, 14, i) < 0.25 ? 1 : 0)) % colors;
    const time = Math.min(i ? h.at - hits[i - 1].at : 9, hits[i + 1] ? hits[i + 1].at - h.at : 9);
    let len = word ? wordLen(word) : lerp(0.74, 1, clamp((time - 0.08) / 0.17, 0, 1)) * (time < FAST ? 1 : lerp(1.4, 1.65, rnd(seed, 15, i)));
    if (miss && edge && i === edge.first) {
      // All that is written on it while the ball is there has to fit.
      const all = look.words ? hits.slice(i, edge.drop).flatMap((x) => x.word || []) : [];
      const high = look.step === "glass" && all.length ? Math.max(...all.map((x) => (lines(x).length > 1 ? WORD_H * 1.45 : WORD_H))) : height;
      len = Math.max(len, EDGE + 0.55, ...all.map(wordLen));
      steps.push({ ...h, word, x: miss.x - (miss.side * len) / 2, y: spots[i].y - high / 2 - r, tilt: 0, len, h: high, color, strong: false });
      return;
    }
    if (thrown) {
      const k = thrown.tiles[i];
      steps.push({ ...h, word, x: k.x, y: k.y, tilt: Math.atan2(-k.nx, k.ny), len: k.len, h: k.h, color, strong: h.p >= 0.78, up: true, ...(tile && { tile: true }), ...(round && { round: true }) });
      return;
    }
    if (toys) {
      const s = toys.spots[i];
      const [tx, ty] = [s.x - s.nx * (r + TOY_TILE.h / 2), s.y - s.ny * (r + TOY_TILE.h / 2)];
      steps.push({ ...h, word: undefined, x: tx, y: ty, tilt: Math.atan2(-s.nx, s.ny), len: TOY_TILE.len * toys.scale, h: TOY_TILE.h, color, strong: false, up: true, toy: s.by });
      return;
    }
    if (round) {
      const [wideBy, highBy] = plate ? [PLATE_W, PLATE_H] : [TUBE_R * 2, TUBE_R * 2];
      const best = leanStep(legs, h.at, spots[i], { len: wideBy, height: highBy, r, half, word: false, round: true });
      steps.push({ ...h, word, ...best, len: wideBy, h: highBy, color, strong: h.p >= 0.78, round: true });
      return;
    }
    const best = leanStep(legs, h.at, spots[i], { len, height, r, half, word: !!word });
    steps.push({ ...h, word, ...best, len, h: height, color, strong: h.p >= 0.78, ...(tile && { tile: true }) });
  });

  /* The end */
  const lastStep = steps[steps.length - 1];
  const lastSpot = spots[spots.length - 1];
  const rollOff = (): 1 | -1 => (round && lastStep.round ? (-Math.sign(lastStep.x - lastSpot.x) as 1 | -1) || dir : Math.abs(lastSpot.x) > 0.4 ? (lastSpot.x > 0 ? -1 : 1) : dir);
  if (toys && !withEnd) {
    // (The ball is still in the air when the reel ends.)
  } else if (withEnd && lastStep && !shape.length) {
    const calm = toys ? 0 : endAt - lastStep.at;
    const from = toys ? end0 : lastStep.at + (calm > 1.2 ? calm : 0);
    const off = calm > 1.2 ? glide(lastStep.at, from, lastSpot.x, lastSpot.y, rollOff()) : lastSpot;
    // (A moment later the steps are gone.)
    const room = (leg: Leg) => {
      const tiles = thrown && calm <= 1.2 ? standing(leg) : [];
      let least = 9;
      for (let t = from + 0.02; t < from + 0.34; t += 0.02) for (const k of tiles) least = Math.min(least, tileGap(k, onLeg(leg, t).x, onLeg(leg, t).y) - r);
      return least;
    };
    const out = aloneAtEnd({ from, end, off, ...(toys ? { out: input.sign!.near, far: input.sign!.out } : { out: input.sign!.out }), view, side: off.x > 0 ? 1 : -1, beats: all.slice(last + 1), room });
    legs.push(...out.legs);
    ending = out.ending;
  } else if (withEnd && lastStep) {
    // The song ends softly: a glide on the light first, so the shape comes only at the end.
    const calm = toys ? 0 : end - endingTime(end - start) - lastStep.at;
    let from = toys ? end0 : lastStep.at;
    let off = { x: lastSpot.x, y: lastSpot.y };
    if (calm > 1.2) {
      from += calm;
      off = glide(lastStep.at, from, off.x, off.y, rollOff());
    }
    const landing = intoShape(off, from, lastStep.h, r);
    const { done, under0, cy, seat, arrive, beats } = landing;
    const n = shape.length;
    const pieces = shape.map((p, i) => {
      // Every piece comes out of one of the steps the ball was on.
      const own = steps[Math.min(steps.length - 1, Math.floor((i / n) * steps.length))];
      // (Or it grows out of the place of a figure that goes.)
      const stood = toys && own.toy != null ? toys.toys[own.toy] : null;
      const s = stood ? { ...own, x: stood.at[0], y: stood.at[1] + 0.3 * toys!.scale, len: 0.7 * toys!.scale } : own;
      const slots = Math.max(1, Math.round(n / steps.length));
      const nearY = Math.min(s.y, under0 + (view * 0.75) / Math.min(1, zoomOf(look)) + rnd(seed, 21, i) * 1.5);
      return { ...p, y: p.y + cy, sx: s.x + ((i % slots) - (slots - 1) / 2) * (s.len / slots), sy: nearY, slen: Math.max(p.len, s.len / slots), color: s.color, go: from + (done - from) * (0.05 + 0.45 * (i / n)) };
    });
    // Under the shape: the ground of this floor, with the hole to the next one.
    const ground: Slab | null = floor ? { y: cy - view * 0.37, x: holeOf(floor.n) * wide, gap, up: false } : null;
    legs.push(...landing.legs);
    const after = beats.filter((b) => b.at > arrive + 0.12);
    let t = arrive;
    for (const b of after) {
      legs.push({ from: t, to: b.at, x0: 0, y0: seat, x1: 0, y1: seat, peak: clamp((b.at - t) * (0.5 + 0.7 * b.p), 0.05, 1.1) });
      t = b.at;
    }
    // No beat any more: small bounces, until it falls out (or the reel ends).
    const rest = end - t - (ground ? FALL : look.loop ? 0.75 : 0);
    if (rest > 0.3) {
      const n = Math.max(1, Math.round(rest / 0.6));
      for (let i = 0; i < n; i++) legs.push({ from: t + (rest * i) / n, to: t + (rest * (i + 1)) / n, x0: 0, y0: seat, x1: 0, y1: seat, peak: 0.12 });
      t += rest;
    }
    if (ground) {
      slabs.push(ground);
      legs.push(through(t, Math.max(end, t + 0.5), 0, seat, ground, 0.35));
    } else if (input.sign?.shape && look.loop) legs.push(outToTheSide(t, Math.max(end, t + 0.5), 0, seat, dir, input.sign.out));
    else legs.push({ from: t, to: Math.max(end, t + 0.5), x0: 0, y0: seat, x1: 0, y1: look.loop ? seat - view : seat, peak: look.loop ? 0.3 : 0.12 });
    // While it falls out of the floor the shape goes on with the beats.
    const late = floor ? input.hits.filter((h) => h.at >= end - FALL && h.at < end - 0.02 && h.at > arrive).map((h) => ({ at: h.at, p: h.p, air: true })) : [];
    ending = { from, done, to: end, pieces, y: cy, view: view * 1.12, beats: [{ at: arrive, p: 0.9 }, ...after, ...late] };
  } else if (lastStep) {
    // Nothing more to land on: it jumps off and is gone.
    let off = { at: lastStep.at, x: lastSpot.x, y: lastSpot.y, dir: rollOff() };
    let peak = 0.8;
    if (end - off.at > 2.2) {
      off = { at: end - 1, ...glide(off.at, end - 1, off.x, off.y, off.dir) };
      peak = 0.1;
    }
    if (floor) {
      const ground: Slab = { y: off.y - 3.4, x: holeOf(floor.n) * wide, gap, up: false };
      slabs.push(ground);
      legs.push(through(off.at, Math.max(end, off.at + 0.5), off.x, off.y, ground, Math.min(peak, 0.4)));
    } else {
      const fly = (side: number, by: number, up: number): Leg => ({ from: off.at, to: Math.max(end, off.at + 1), x0: off.x, y0: off.y, x1: off.x + side * by, y1: off.y - view, peak: up });
      let out = fly(off.dir, 1.2, peak);
      if (thrown) {
        // Tiles stand below it too: of some ways out the first that is free, or the one with the most room.
        let most = -9;
        const earlier = been(off.x, off.y);
        search: for (const up of [peak, 0.3, 1.3, 0.05, 2])
          for (const by of [1.2, 2, 2.8, 0.7, 3.6, 4.6, 0.3])
            for (const side of [off.dir, -off.dir]) {
              const leg = fly(side, by, up);
              const tiles = standing(leg);
              let room = earlier(tiles[tiles.length - 1]);
              for (let t = leg.from; t < leg.to && room > most; t += 0.02) {
                const p = onLeg(leg, t);
                for (const k of tiles) if (Math.abs(k.y - p.y) < 2) room = Math.min(room, tileGap(k, p.x, p.y) - r);
              }
              if (room > most) [most, out] = [room, leg];
              if (most > -0.01) break search;
            }
      }
      legs.push(out);
    }
  }

  if (input.roll && lastStep && !thrown && !round && lastStep.on == null && legAfter(legs, lastStep.at)?.rail)
    // (Only now it is known that the ball rolls off it.)
    Object.assign(lastStep, leanStep(legs, lastStep.at, lastSpot, { len: lastStep.len, height: lastStep.h, r, half, word: !!lastStep.word }));
  if (thrown && lastStep) {
    // Now it is known how the ball leaves the last tile.
    const out = legAfter(legs, lastStep.at);
    const rail = out?.rail?.at(0);
    const [a, b] = [onLeg(legs[legs.indexOf(out!) - 1], lastStep.at), out && onLeg(out, lastStep.at)];
    const k = rail ? { x: lastSpot.x + Math.sign(rail.hx) * rail.hy * (r + lastStep.h / 2), y: lastSpot.y - Math.abs(rail.hx) * (r + lastStep.h / 2), nx: -Math.sign(rail.hx) * rail.hy, ny: Math.abs(rail.hx) } : b && mirrorTile(lastSpot.x, lastSpot.y, a.vx, a.vy, b.vx, b.vy, r, lastStep.len, { h: lastStep.h, round: thrown.tiles[thrown.tiles.length - 1].round });
    if (k) Object.assign(lastStep, { x: k.x, y: k.y, tilt: Math.atan2(-k.nx, k.ny) });
  }

  /* The camera: the ball's way without its jumps, smoothed over the seconds before and after. */
  const n = Math.max(2, Math.ceil((end - start) * CAM_RATE) + 2);
  const wayY = new Float32Array(n);
  const wayX = new Float32Array(n);
  let li = 0;
  for (let i = 0; i < n; i++) {
    const t = start + i / CAM_RATE;
    while (li + 1 < legs.length && legs[li].to <= t) li++;
    const l = legs[li];
    if (!l) continue;
    const q = clamp((t - l.from) / Math.max(1e-3, l.to - l.from), 0, 1);
    const p = l.rail ? l.rail.at(l.rail.k(t)) : (thrown || toys) && l.way ? l.way(q) : { x: lerp(l.x0, l.x1, q), y: lerp(l.y0, l.y1, q) };
    wayY[i] = first && t < first.at && !l.rail && !(floor && floor.n > 1 && rails.some((r) => r.from < first.at)) ? Math.min(p.y, spots[0].y + 1.2) : p.y;
    wayX[i] = p.x;
    // The first figure is in the picture from the start, getting ready, and others below it.
    if (toys && first && t < first.at) wayY[i] = Math.min(wayY[i], spots[0].y + (l.rail ? 1.2 : 0));
  }
  let cam = soften(soften(wayY, thrown || toys ? 20 : 12), thrown || toys ? 14 : 9);
  // Up and down again is not followed, as long as the ball stays in the picture.
  if (thrown || toys) cam = soften(cam.map((y, i) => clamp(y + view * 0.03, wayY[i] - view * 0.2, wayY[i] + view * 0.34)), 6);
  const camX = soften(soften(wayX, 26), 18);
  // The picture's middle lies under the ball: more of what comes is seen than of what was.
  const seen = toys ? Math.max(1, (view * ratio) / 2 / Math.max(1, zoomOf(look) * (look.camera === "close" ? 1.18 : 1))) : half;
  // (Seen from near, the one who hits it is beside the ball, and is seen, too.)
  const beside = toys && seen < toys.half - 0.1 ? Math.max(r + 0.25, 1.15 * toys.scale) : r + 0.25;
  for (let i = 0; i < n; i++) {
    cam[i] -= view * 0.1;
    // (Before the first hit there is nothing above it to be seen: what comes is more.)
    if (toys && first) cam[i] -= view * 0.07 * (1 - smooth((start + i / CAM_RATE - first.at) / 1.6));
    // It goes along sideways, but not with every swing; the ball never leaves the picture.
    camX[i] = clamp(camX[i] * (toys ? 0.25 : 0.6), wayX[i] - (seen - beside), wayX[i] + (seen - beside));
    if (!ending) continue;
    const k = smooth((start + i / CAM_RATE - ending.from) / (ending.done - ending.from));
    cam[i] = lerp(cam[i], ending.y + (floor ? 0.05 : 0.5), k);
    camX[i] = lerp(camX[i], 0, k);
  }
  camX.set(soften(camX, 7));
  // It stays on this floor when the ball leaves it.
  const low = ending ? undefined : slabs.find((s) => !s.up);
  if (low) {
    for (let i = 0; i < n; i++) cam[i] = Math.max(cam[i], low.y + view * 0.5 - 1.5);
    cam.set(soften(cam, 8));
  }
  // (A reel from before keeps its rails whole.)
  // (Where the ball flies into the shape at the end, the rails fade out already.)
  let bare: Laid["bare"] = [];
  if (input.roll) bare = openRails(rails, ending ? legs.filter((l) => l.from < ending.from - 1e-6) : legs, r);
  else if ((thrown || toys) && look.there) for (const r2 of rails) openRail(r2, legs, r);
  const drop = input.drop == null ? null : nearestStep(steps, input.drop, 0.13);
  const layout: StepsLayout = { steps, legs, rails, ending, drop, view, r, start, end, miss, slabs, mosaic: null, cam, camX, ...(toys && { toys: { list: toys.toys, scale: toys.scale, half: toys.half } }) };
  if (hidden && crop && steps.length) {
    // On the wall it is a little further away, so it may be a little larger than the picture.
    const big = fit(crop.ratio, half * 2 * 1.06, view * 1.02);
    const spots = steps.map((s) => {
      const c = cameraAt(layout, s.at);
      return { at: s.at, x: (s.x - c.x) / big.w, y: (s.y - c.y) / big.h };
    });
    const shown = ending ? ending.beats[0].at : Math.max(steps[steps.length - 1].at, end - 1.2);
    // The last landing starts the ending: its pieces come with it.
    layout.mosaic = { ...mosaicOf(hidden, crop, spots, shown), crop, shown, big, small: whole ?? big };
  }
  return { layout, bare, size: thrown?.size };
}

/** A layout, and when the ball is on rails of which hardly anything is left. */
export interface Laid {
  layout: StepsLayout;
  bare: { from: number; to: number }[];
  size?: number;
}
/** What came out of looking for it, for layouts that only differ in colour or light. */
const looked = new Map<string, LayoutInput>();
/** It never rolls on air: where hardly half of a rail can be there, it jumps to the next landing instead. */
export function orJump(input: LayoutInput, lay: (input: LayoutInput) => Laid): StepsLayout {
  let made = lay(input);
  if (!made.bare.length) return made.layout;
  const l = made.layout;
  const key = JSON.stringify([input.seed, input.ratio, l.r, l.steps.map((s) => [s.at, s.x, s.y]), l.rails.map((x) => [x.from, x.length]), made.bare]);
  const was = looked.get(key);
  if (was) return lay({ ...input, jump: was.jump, other: was.other, size: was.size }).layout;
  let best = input;
  // Up and down there are many ways: one that has room for all its rails is better than a jump.
  const toys = !!toysOf(input.look);
  if (goesUp(input.look) && !toys) {
    const way = { ...input, other: true, size: made.size };
    const next = lay(way);
    if (next.bare.length < made.bare.length) [made, best] = [next, way];
  }
  const jump: number[] = [];
  for (let i = 0; i < (toys ? 1 : 3) && made.bare.length; i++) {
    const more = made.bare.flatMap(({ from, to }) => {
      const next = input.hits.findIndex((h) => h.at > to - 1e-6);
      const [was, h] = [input.hits[next - 1], input.hits[next]];
      return was && h && was.at < from + 1e-6 && h.at - was.at < FAR && !jump.includes(h.at) ? [h.at] : [];
    });
    if (!more.length) break;
    jump.push(...new Set(more));
    best = { ...best, jump: [...jump] };
    made = lay(best);
  }
  if (looked.size > 23) looked.delete(looked.keys().next().value!);
  looked.set(key, best);
  return made.layout;
}

const spans = new WeakMap<Rail, { low: number; high: number }>();
/** From where to where up the wall a rail lies. */
export function railSpan(rail: Rail): { low: number; high: number } {
  let s = spans.get(rail);
  if (!s) {
    const y = Array.from({ length: 17 }, (_, i) => rail.at(i / 16).y);
    spans.set(rail, (s = { low: Math.min(...y) - 0.5, high: Math.max(...y) + 0.5 }));
  }
  return s;
}
const ways = new WeakMap<Leg, { at: number[]; low: number; high: number }>();
/** Where the ball is on this stretch, 80 times a second (x, y, x, y, …), and from where to where up the wall. */
function wayOf(l: Leg): { at: number[]; low: number; high: number } {
  let w = ways.get(l);
  if (!w) {
    w = { at: [], low: Infinity, high: -Infinity };
    for (let t = l.from; t <= l.to; t += 0.012) {
      const { x, y } = l.rail ? l.rail.at(l.rail.k(t)) : l.way ? l.way(clamp((t - l.from) / Math.max(1e-3, l.to - l.from), 0, 1)) : onLeg(l, t);
      w.at.push(x, y);
      w.low = Math.min(w.low, y);
      w.high = Math.max(w.high, y);
    }
    ways.set(l, w);
  }
  return w;
}
/** Where along a rail its light is: before the ball is on it, and when it has left, the light is beyond its ends, so a rail that waits is dark. */
export const railLight = (r: Rail, t: number) => r.k(t) + ((t < r.from ? t - r.from : t > r.to ? t - r.to : 0) * 3) / r.length;

/** How much of a rail is there (0..1). */
const drawn = (rail: Rail) => rail.parts.reduce((n, p) => n + p.b - p.a, 0);
/** How much of that is left when the ball comes past it on these ways (0..1). */
export function railLeft(rail: Rail, legs: readonly Leg[], r: number): number {
  const one = { ...rail };
  openRail(one, legs, r, true);
  return drawn(one) / (drawn(rail) || 1);
}

/** The ball comes past a rail again: where it flies through, the rail has a gap. Gives back the ones of which hardly half is left. */
export function openRails(rails: readonly Rail[], legs: readonly Leg[], r: number): Laid["bare"] {
  for (const rail of rails) openRail(rail, legs, r, true);
  return rails.filter((rail) => drawn(rail) < 0.55);
}

/** One rail of them. `rolls`: also where the ball comes past on another rail. */
export function openRail(rail: Rail, legs: readonly Leg[], r: number, rolls = false) {
  const n = Math.max(4, Math.ceil(rail.length / 0.08));
  const shut = new Uint8Array(n + 1);
  const pts = rail.parts.length ? Array.from({ length: n + 1 }, (_, i) => rail.at(i / n)) : [];
  const near = rolls ? 2 * r : 1;
  const [low, high] = [Math.min(...pts.map((p) => p.y)) - near, Math.max(...pts.map((p) => p.y)) + near];
  const [left, right] = rolls ? [Math.min(...pts.map((p) => p.x)) - near, Math.max(...pts.map((p) => p.x)) + near] : [-Infinity, Infinity];
  // (A short one has no length to give away: there the gap is just as wide as the ball needs it.)
  const wide = Math.ceil((rolls ? Math.min(r + 0.15, 0.1 * rail.length) : r + 0.15) / (rail.length / n));
  for (const l of legs) {
    if ((l.rail && (!rolls || l.rail === rail)) || !pts.length) continue;
    // Where the ball comes on or rolls off it only brushes the tip.
    const by = Math.abs(l.from - rail.to) < 1e-3 || Math.abs(l.to - rail.from) < 1e-3 ? 0 : wide;
    const way = wayOf(l);
    if (way.high < low || way.low > high) continue;
    for (let s = 0; s < way.at.length; s += 2) {
      const [x, y] = [way.at[s], way.at[s + 1]];
      if (y < low || y > high || x < left || x > right) continue;
      for (const p of rail.parts)
        for (let i = Math.ceil(p.a * n); i <= p.b * n; i++) {
          const q = pts[i];
          // (Where it lies: under the ball, as far as the ball is thick.)
          if (Math.hypot(q.x + p.side * q.hy * r - x, q.y - p.side * q.hx * r - y) < r * 0.82) for (let k = Math.max(0, i - by); k <= Math.min(n, i + by); k++) shut[k] = 1;
        }
    }
  }
  if (!shut.includes(1)) return;
  rail.parts = rail.parts.flatMap((p) => {
    const out: Rail["parts"] = [];
    let a = -1;
    for (let i = Math.ceil(p.a * n); i <= Math.floor(p.b * n) + 1; i++) {
      const open = i <= p.b * n && !shut[i];
      if (open && a < 0) a = i;
      if (!open && a >= 0) {
        // (A tiny piece alone would only look like a mistake.)
        if (((i - 1 - a) / n) * rail.length >= (rolls ? 0.25 : 0.4)) out.push({ ...p, a: a / n, b: (i - 1) / n });
        a = -1;
      }
    }
    return out;
  });
}

function nearestStep(steps: Step[], at: number, far: number): number | null {
  let best: number | null = null;
  for (const s of steps) if (Math.abs(s.at - at) < Math.min(far, best == null ? Infinity : Math.abs(best - at))) best = s.at;
  return best;
}

/** How a step leans, and where it lies, so the ball comes off it the way it goes on. `spot`: the ball's middle when it lands. */
export function leanStep(legs: Leg[], when: number, at: { x: number; y: number }, o: { len: number; height: number; r: number; half: number; word: boolean; most?: number; round?: boolean }): { tilt: number; x: number; y: number } {
  const { len, height, r, half, word } = o;
  // As a mirror turns light: half way between where the ball comes from and where it goes.
  const come = legs.find((l) => l.to === when && !l.rail);
  const go = legAfter(legs, when);
  let tilt = 0;
  if (go?.rail) {
    const e = go.rail.at(0);
    tilt = Math.atan2(e.hy, Math.abs(e.hx)) * Math.sign(e.hx);
  } else if (come && go) {
    const [vi, vo] = [onLeg(come, when), onLeg(go, when)];
    const [nx, ny] = [vo.vx - vi.vx, vo.vy - vi.vy];
    tilt = Math.atan2(-nx, Math.max(0.01, ny));
    // On a staircase they lean a little the way it goes.
    if (vi.vx * vo.vx > 0) tilt -= Math.sign(vo.vx) * 0.14;
  }
  if (o.round) {
    // The ball hits the side of a tube, not its top: on the side it was going to.
    const side = (come && Math.sign(come.x1 - come.x0)) || -Math.sign(go ? go.x1 - go.x0 : 1) || 1;
    tilt = side * clamp(Math.abs(tilt), 0.98, 1.3);
  }
  const most = o.most ?? (o.round ? 1.3 : word ? 0.3 : 1.12);
  tilt = clamp(tilt, -most, most);
  const under = height / 2 + r;
  // Words stay inside the picture.
  // The ball leaves over the near end: the step reaches back, so it doesn't fall through the front.
  const out = go ? Math.sign(go.rail ? go.rail.at(0).hx : go.x1 - go.x0) : 0;
  const place = (lean: number, more: number) => {
    const back = -out * (clamp(len / 2 - 0.36, 0, word ? 0.3 : 0.42) + more);
    const sx = at.x + Math.sin(lean) * under + Math.cos(lean) * back;
    return { tilt: lean, x: word ? clamp(sx, Math.min(at.x, -half + len / 2 + 0.1), Math.max(at.x, half - len / 2 - 0.1)) : sx, y: at.y - Math.cos(lean) * under + Math.sin(lean) * back };
  };
  // The ball must not brush through the step before or after it hits it: try until there is room.
  if (o.round) {
    let [best, room] = [place(tilt, 0), -1];
    for (const k of [1, 0.85, 1.2, 0.7, 0.55]) {
      const one = place(clamp(tilt * k, -1.45, 1.45), 0);
      const free = roomAround(legs, when, one, len, height, true);
      if (free > room + 0.02) [best, room] = [one, free];
      if (room > r * 0.94) break;
    }
    return best;
  }
  let best = place(tilt, 0);
  let room = -1;
  search: for (const more of len < 1.05 ? [0, 0.12, 0.24] : [0, 0.2])
    for (const k of [1, 0.75, 0.5, 0.2, -0.2]) {
      const one = place(tilt * k, more);
      const free = roomAround(legs, when, one, len, height);
      if (free > room + 0.02) [best, room] = [one, free];
      if (room > r * 0.82) break search;
    }
  return best;
}

/** How close the ball's middle comes to a step in the moments around its landing there. */
function roomAround(legs: Leg[], at: number, s: { x: number; y: number; tilt: number }, len: number, h: number, round = false): number {
  const [c, n] = [Math.cos(s.tilt), Math.sin(s.tilt)];
  let least = 9;
  let i = Math.max(0, legIndex(legs, at) - 4);
  for (let t = at - 0.3; t <= at + 0.36; t += 0.02) {
    if (Math.abs(t - at) < 0.03) continue;
    while (i + 1 < legs.length && legs[i + 1].from <= t) i++;
    const l = legs[i];
    if (!l || t < l.from || l.rail) continue;
    const p = onLeg(l, t);
    const [dx, dy] = [p.x - s.x, p.y - s.y];
    // (A plate is flat.)
    if (round && h >= len) {
      least = Math.min(least, Math.hypot(dx, dy) - len / 2);
      continue;
    }
    least = Math.min(least, Math.hypot(Math.max(0, Math.abs(dx * c + dy * n) - len / 2), Math.max(0, Math.abs(dy * c - dx * n) - h / 2)));
  }
  return least;
}

/** The leg that starts at a landing. */
function legAfter(legs: Leg[], at: number): Leg | null {
  const l = legs[legIndex(legs, at)];
  return l?.from === at ? l : null;
}

/** The first leg that doesn't start before a moment. */
function legIndex(legs: Leg[], at: number): number {
  let lo = 0;
  let hi = legs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (legs[mid].from < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** How fast the ball rolls (units a second), how steep a rail is, and how wide it turns. */
const ROLL = 3;
const SLOPE = 0.27;
const TURN = 0.6;

/**
 * A rail from side to side: down to the right, round, down to the left… The ball drops off the end of one
 * piece into the bend of the next. It ends on a straight part, so the ball can jump off it.
 */
export function windingRail(from: number, to: number, x0: number, y0: number, start: 1 | -1, reach: number, least = 0.3): Rail {
  const T = Math.max(0.05, to - from);
  const GRID = 0.04;
  const xs = [x0];
  const ys = [y0];
  const turns: { from: number; mid: number; to: number }[] = [];
  let side = start;
  let [x, y] = [x0, y0];
  const walk = (hx: number, hy: number) => {
    x += hx * GRID;
    y += hy * GRID;
    xs.push(x);
    ys.push(y);
  };
  const [cs, sn] = [Math.cos(SLOPE), Math.sin(SLOPE)];
  const edge = Math.max(least, reach - 0.35);
  const want = ROLL * T;
  // Straight, round, straight… as long as there is time for it.
  for (let guard = 0; guard < 400; guard++) {
    const here = (xs.length - 1) * GRID;
    // To the edge, or only a little beyond the middle when this is the last piece.
    const toEdge = Math.max(0.2, (edge - x * side) / cs);
    const more = want - here;
    if (more <= toEdge + Math.PI * TURN * 0.8 + 0.8) {
      const len = clamp(more, 0.5, Math.max(0.5, toEdge * 0.9));
      for (let k = 0; k < len / GRID; k++) walk(side * cs, -sn);
      break;
    }
    for (let k = 0; k < toEdge / GRID; k++) walk(side * cs, -sn);
    const a = xs.length - 1;
    const angle = Math.PI - 2 * SLOPE;
    const n = Math.round((angle * TURN) / GRID);
    for (let k = 0; k < n; k++) {
      const h = SLOPE + (angle * (k + 0.5)) / n;
      walk(side * Math.cos(h), -Math.sin(h));
    }
    turns.push({ from: a, mid: a + Math.round(n * 0.42), to: xs.length - 1 });
    side = -side as 1 | -1;
  }
  const n = xs.length - 1;
  const parts: Rail["parts"] = [];
  let a = 0;
  let s = start;
  for (const t of turns) {
    parts.push({ a: a / n, b: t.from / n, side: s });
    a = t.mid;
    s = -s as 1 | -1;
  }
  parts.push({ a: a / n, b: 1, side: s });
  // It gets going from the landing, then rolls evenly.
  const slow = Math.min(0.35, 0.25 / T);
  const ease = (q: number) => q - slow * (1 - q) * q * 2 * (1 - q);
  return {
    from,
    to,
    length: n * GRID,
    parts,
    at(k) {
      const q = clamp(k, 0, 1) * n;
      const i = Math.min(n - 1, Math.floor(q));
      const [hx, hy] = [(xs[i + 1] - xs[i]) / GRID, (ys[i + 1] - ys[i]) / GRID];
      return { x: lerp(xs[i], xs[i + 1], q - i), y: lerp(ys[i], ys[i + 1], q - i), hx, hy };
    },
    k: (t) => ease(clamp((t - from) / T, 0, 1)),
    time: (k) => from + clamp(k, 0, 1) * T,
  };
}

export const CAM_RATE = 30;

/** Average of the `n` values before and after. */
export function soften(v: Float32Array, n: number): Float32Array {
  const out = new Float32Array(v.length);
  let sum = 0;
  let from = 0;
  let to = -1;
  for (let i = 0; i < v.length; i++) {
    const m = Math.min(n, i, v.length - 1 - i);
    while (to < i + m) sum += v[++to];
    while (to > i + m) sum -= v[to--];
    while (from < i - m) sum -= v[from++];
    while (from > i - m) sum += v[--from];
    out[i] = sum / (to - from + 1);
  }
  return out;
}

function sample(v: Float32Array, at: number): number {
  const q = clamp(at, 0, v.length - 1);
  const i = Math.floor(q);
  return lerp(v[i], v[Math.min(v.length - 1, i + 1)], q - i);
}

/** Where the camera looks, and how much it sees from top to bottom. */
export function cameraAt(l: StepsLayout, t: number, zoom = 1): { x: number; y: number; view: number } {
  const at = (t - l.start) * CAM_RATE;
  const k = l.ending ? smooth((t - l.ending.from) / (l.ending.done - l.ending.from)) : 0;
  const cam = { x: sample(l.camX, at), y: sample(l.cam, at), view: lerp(l.view, l.ending?.view ?? l.view, k) };
  if (zoom !== 1) {
    // The shape at the end is still read easily: there only half as much is taken away, and nothing is cut off.
    const all = lerp(l.view / zoom, (l.ending?.view ?? l.view) / (zoom < 1 ? (1 + zoom) / 2 : 1), k);
    // What comes is seen in the new room, not what was: the ball stays as high in the picture as before.
    cam.y -= 0.14 * (all - cam.view) * (1 - k);
    cam.view = all;
  }
  const hold = missAt(l, t);
  if (hold <= 0) return cam;
  // It moves close to the edge the ball hangs on.
  const m = l.miss!;
  return { x: lerp(cam.x, m.x * 0.8, hold * 0.75), y: lerp(cam.y, m.y + 0.1, hold * 0.75), view: cam.view * (1 - 0.32 * hold) };
}

/** How large the user wants everything in the video. A photo of a real place fills the picture as it is; two balls, and a camera that is near already, get no nearer. */
export function zoomOf(look: BeatStepsLook): number {
  if (look.place?.on && look.place.photo) return 1;
  const z = clamp(look.zoom ?? 1, ZOOM.min, zoomMax(look));
  return Number.isFinite(z) ? z : 1;
}
export const ZOOM = { min: 0.5, max: 1.2, step: 0.1 };
export const zoomMax = (look: BeatStepsLook) => (look.pair?.on || (look.camera === "close" && look.style === "3d") ? 1 : ZOOM.max);

/** 0..1: how much the world holds its breath while the ball hangs on the edge. */
export function missAt(l: StepsLayout, t: number): number {
  const m = l.miss;
  if (!m || t <= m.from || t > m.to + 0.4) return 0;
  return smooth((t - m.from) / Math.max(0.3, (m.slip - m.from) * 0.85)) * (1 - smooth((t - m.to + 0.12) / 0.4));
}

/** Seconds for what floats in the air: slower while the ball hangs on the edge. */
export function slowTime(l: StepsLayout, t: number): number {
  const m = l.miss;
  return m ? t - 0.8 * clamp(t - m.from, 0, m.to - m.from) : t;
}

export interface BallState {
  x: number;
  y: number;
  /** Units per second. */
  vx: number;
  vy: number;
  /** On a rail. */
  rail: Rail | null;
  /** Seconds since it last landed (big when it hasn't yet). */
  since: number;
  /** Strength of that landing. */
  p: number;
}

function legAt(legs: Leg[], t: number): Leg | null {
  let lo = 0;
  let hi = legs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (legs[mid].from <= t) lo = mid;
    else hi = mid - 1;
  }
  return legs[lo] ?? null;
}

/** The step the ball landed on last (-1 = none yet). */
export function lastStepAt(l: StepsLayout, t: number): number {
  let lo = -1;
  let hi = l.steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (l.steps[mid].at <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The same for one of two balls. */
export function lastStepOf(l: StepsLayout, t: number, who: 0 | 1): number {
  let i = lastStepAt(l, t);
  while (i >= 0 && (l.steps[i].who ?? who) !== who) i--;
  return i;
}

/** `who`: 1 = the second of two balls. */
export function ballAt(l: StepsLayout, t: number, who: 0 | 1 = 0): BallState | null {
  const leg = legAt(who && l.legs2 ? l.legs2 : l.legs, t);
  if (!leg) return null;
  let i = lastStepOf(l, t, who);
  while (i > 0 && l.steps[i].air) i--;
  let since = i >= 0 ? t - l.steps[i].at : 99;
  let p = i >= 0 ? l.steps[i].p : 0;
  for (const b of l.ending?.beats ?? []) if (b.at <= t && !b.air) [since, p] = [t - b.at, b.p];
  if (leg.rail) {
    const at = leg.rail.at(leg.rail.k(t));
    const next = leg.rail.at(leg.rail.k(t + 0.02));
    return { x: at.x, y: at.y, vx: (next.x - at.x) / 0.02, vy: (next.y - at.y) / 0.02, rail: leg.rail, since, p };
  }
  return { ...onLeg(leg, t), rail: null, since, p };
}
