/**
 * Where the little figures of a "Beat Steps" reel stand ("Toy cricketers" …), and how the ball flies between
 * them. The way follows the music: a soft or quick note is a short hop, a loud one or a longer time a wide
 * shot across the picture. The ball is sent back to the other side, on in the same direction, up to a
 * figure above, or it stays for another tap with the same one: no fixed zigzag. Every hit is exactly on its
 * beat, between two hits the ball flies freely under one gravity, and over a long wait it rolls on rails.
 *
 * Round every figure there is clear wall, no flight leads through a figure, and no bat swings into the ball
 * of somebody else. Of many tries the best ways are followed at the same time; how many is limited by
 * counting, never by the clock, so a reel is the same on every phone. Pure.
 */
import { onLeg, rnd, type Leg, type Rail } from "./beat-steps-path";
import { along, last, onFly, railOf, rideOn, type Arc, type Fly } from "./beat-steps-throw";
import { angleOf, ballGap, bodyBox, bonesAt, feetFor, makeToy, onBone, RIG, roomOf, shortBy, WHEN, type Box, type Toy, type ToyHit } from "./beat-steps-toy-pose";

const { abs, max, min, sign } = Math;
/** (Much quicker than Math.hypot.) */
const hypot = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export interface ToysInput {
  /** When the ball is hit (the reel's seconds), and how strong each beat is (0..1). */
  at: readonly number[];
  p: readonly number[];
  seed: number;
  /** Half the width there is to play in. */
  half: number;
  /** The ball beside the usual one (1 = as large as it is made for). */
  ball?: number;
  /** The way to the first hit. */
  come: readonly Leg[];
  /** Waits longer than this (seconds) are rolled on rails. Missing = RIDE. */
  ride?: number;
  /** Hits it flies to all the same, however long the wait before them is. */
  jump?: readonly number[];
  /** The room head, body and stand take, when it is more than usual (see Character.room). */
  room?: { side: number; high: number };
  /** How the ball (its radius: `r`) leaves the last figure when it hits it at this place. */
  leave(x: number, y: number, r: number): Leg;
}
export interface PlacedToy extends Toy {
  /** The numbers of its hits. None: it only watches (see beat-steps-toy-crowd.ts). */
  own: number[];
  /** The room of its head, body and stand; and of its bat in all its swings. */
  body: Box;
  swing: Box;
}
export interface Toys {
  toys: PlacedToy[];
  /** The ball's middle at every hit, which figure hits it, and the way its blade looks. */
  spots: { x: number; y: number; by: number; nx: number; ny: number }[];
  /** From the first hit to the last. */
  legs: Leg[];
  rails: Rail[];
  /** The ball's radius, and the figures' size. */
  r: number;
  scale: number;
  half: number;
  /** How much is in the way of something, all in all (0 = nothing). */
  bad: number;
}

/** Notes closer than this (seconds) are tapped by one figure, a few at a time. */
const TAP = 0.19;
/** A wait longer than this is rolled. */
const RIDE = 1.3;
/** The shortest wait that is rolled, whatever is asked for: before, there is no room for a rail between two figures. */
const ROLL = 0.9;
/** The longest wait it can fly over at all. */
const FAR = 1.75;
/** So fast (units a second, straight off the blade) a ball should leave: it is a shot, it doesn't just fall off. */
const SHOT = 2.6;
/** The clear wall round a figure (units): in a calm song, and at least (times its size) in a very fast one. */
export const CLEAR = 0.36;
const TIGHT = 0.3;
/** Below a stand there is its pin: more wall is left free there. And the air round a rail, and round the ball. */
const PIN = 0.24;
const ROD = 0.1;
/** A stand may reach so far out of the room there is: the picture moves along with whoever hits the ball. */
const OUT = 0.1;
const AIR = 0.05;
/** So often the ball goes back to somebody who has hit it before, where there is time for it. */
const BACK_TO = 0.4;
/** So much of the wall a figure takes with the room round it (times its size squared), and so fast the picture may go down all in all (units a second). */
const ROOM = 8;
const PACE = 4;
const SLOW = 2.7;
/** The largest figures there are; where rails need room, too; and between very fast notes. */
const LARGE = 1;
const LARGE_RAILS = 0.84;
const LARGE_FAST = 0.74;
/** Ways that are followed at the same time, ways on that are thought of from each, how many of them are looked at closely, and how many free ones are enough. */
const KEEP = 9;
const TRIES = 30;
const LOOK = 9;
const ENOUGH = 3;
const RIDES = 36;
/** So many close looks there are, all in all and for each hit: when they are used up it goes on with few ways. */
const LOOKS = 11000;
const EACH = 55;
const FEW = 190;
const RIDE_EACH = 400;
const MOST = 17000;
/** With rails each look takes much longer, and fewer do. */
const RAILS_FEWER = 0.36;
/** Each time it is tried again: how large the figures are then. */
const SMALLER = [1, 1, 1, 0.94, 0.9, 0.84];
/** The blade of a figure that taps the ball a few times looks this way (degrees: 90 = up). */
const SOFT = [42, 106] as const;
/** The ball is this large beside a figure of the size 1. */
export const TOY_BALL = 0.19;

const boxOf = (): Box => ({ left: Infinity, right: -Infinity, low: Infinity, high: -Infinity });
const both = (a: Box, b: Box): Box => ({ left: min(a.left, b.left), right: max(a.right, b.right), low: min(a.low, b.low), high: max(a.high, b.high) });
/** How far two boxes are apart; less than 0 = they overlap. */
export function apart(a: Box, b: Box): number {
  const x = max(a.left - b.right, b.left - a.right);
  const y = max(a.low - b.high, b.low - a.high);
  return x > 0 && y > 0 ? hypot(x, y) : max(x, y);
}
/** The clear wall between two figures, with the pins under their stands. */
export const between = (a: Box, b: Box, scale: number): number => {
  const x = max(a.left - b.right, b.left - a.right);
  const y = max(a.low - b.high, b.low - a.high) - PIN * scale;
  return x > 0 && y > 0 ? Math.sqrt(x * x + y * y) : max(x, y);
};

/** A whole swing, looked up instead of worked out: every `STEP` seconds the two ends of the bat, the head and the chest (for a figure of the size 1 that faces right, its feet at 0). */
interface Shot {
  rows: Float32Array;
  swing: Box;
}
const STEP = 0.03;
const FROM = -0.72;
const ROWS = 66;
const shots = new Map<number, Shot>();
/** How large the swing is for a beat this strong. */
const swingFor = (p: number) => clamp(0.55 + 0.6 * p, 0.6, 1);
function shotFor(a: number, p: number): Shot {
  const [tens, size] = [Math.round(a / 10), Math.round((swingFor(p) - 0.6) / 0.2)];
  const k = tens * 3 + size;
  let s = shots.get(k);
  if (!s) {
    const n = (tens * 10 * Math.PI) / 180;
    const toy = makeToy({ hits: [{ t: 0, x: 0, y: 0, nx: Math.cos(n), ny: Math.sin(n), swing: 0.6 + 0.2 * size }], r: TOY_BALL, scale: 1, f: 1 });
    const w = roomOf(toy).swing;
    const rows = new Float32Array(ROWS * 12);
    for (let i = 0; i < ROWS; i++) {
      const b = bonesAt(toy, FROM + i * STEP);
      rows.set([...onBone(b.bat, 0, RIG.bat.top), ...onBone(b.bat, 0, -RIG.bat.toe), ...b.head.at, ...onBone(b.chest, 0, 0.2)], i * 12);
    }
    shots.set(k, (s = { rows, swing: { left: w.left - toy.at[0], right: w.right - toy.at[0], low: w.low - toy.at[1], high: w.high - toy.at[1] } }));
  }
  return s;
}
const arms = new Map<string, number>();
/** How far its wrists are from the handle at a hit it must reach from where it stands (see shortBy; metres). Looked up in steps of a centimetre and of two degrees. */
function armsFor(feet: readonly number[], f: 1 | -1, scale: number, ball: number, deep: number, hit: { x: number; y: number }, a: number): number {
  const q = [(f * (hit.x - feet[0])) / scale, (hit.y - feet[1]) / scale, feet[2] / scale].map((v) => Math.round(v * 100));
  const [deg, far, size] = [Math.round(a / 2) * 2, Math.round(deep * 4), Math.round(ball * 100)];
  const key = `${q}/${deg}/${far}/${size}`;
  let gone = arms.get(key);
  if (gone == null) {
    if (arms.size > 4000) arms.clear();
    const n = (deg * Math.PI) / 180;
    gone = shortBy(makeToy({ hits: [{ t: 0, x: q[0] / 100, y: q[1] / 100, nx: Math.cos(n), ny: Math.sin(n) }], feet: [0, 0, q[2] / 100], r: size / 100, scale: 1, f: 1, deep: far / 4 }));
    arms.set(key, gone);
  }
  return gone;
}
const moved = (b: Box, at: readonly number[], f: 1 | -1, s: number): Box => ({ left: at[0] + s * (f > 0 ? b.left : -b.right), right: at[0] + s * (f > 0 ? b.right : -b.left), low: at[1] + s * b.low, high: at[1] + s * b.high });

interface Fig {
  at: readonly [number, number, number];
  f: 1 | -1;
  deep: number;
  body: Box;
  swing: Box;
  /** Both together. */
  around: Box;
  hits: ToyHit[];
  shots: Shot[];
  own: number[];
  prev: Fig | null;
}
/** Some of the ball's way: x, y, t, and how much more room it needs there (a rail); and the box of it. */
interface Way extends Box {
  pts: number[];
  rail: boolean;
}
interface State {
  /** The ball as it arrives at this hit. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  cost: number;
  /** How much is in the way until here. */
  bad: number;
  fig: Fig | null;
  /** A figure that is there already takes this one: the number of its first hit. -1 = somebody new. */
  again: number;
  flies: Fly[];
  arcs: Arc[];
  way: Way;
  /** So far down it should be by now. */
  deep: number;
  /** On which side it was lately, -1..1; how often lately it went back to the other side, and up. */
  side: number;
  turns: number;
  ups: number;
  /** Which way the last flight to another figure went. */
  dir: number;
  prev: State | null;
}
interface Plan {
  flies: Fly[];
  arcs: Arc[];
  /** Who hits it next (see State). */
  again: number;
  want: number;
  x: number;
  y: number;
  vy: number;
  dir: number;
  up: boolean;
}

/** The same gravity for the whole reel: what the ball needs for its middle gap. */
function gravity(at: readonly number[], ride: number): number {
  const gaps = at.slice(1).map((t, i) => t - at[i]).filter((g) => g > TAP && g < ride).sort((a, b) => a - b);
  const mid = gaps[gaps.length >> 1] ?? 0.5;
  return clamp(4.2 / (mid * mid), 7, 15);
}

/** So much of the wall a figure takes, when this much of the song is quick notes: then nobody can hit it twice. */
function roomIn(at: readonly number[]): number {
  let quick = 0;
  for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] < 0.29) quick++;
  return ROOM + 2.4 * min(1, (1.3 * quick) / max(1, at.length - 1));
}
/** The size at which this many figures a second have room, when the picture goes down at a calm pace. */
function sizeFor(at: readonly number[], wide: number, most: number): number {
  const marks: number[] = [];
  for (const t of at) if (!marks.length || t - last(marks) >= 0.3) marks.push(t);
  // The busiest eight seconds count.
  let busy = marks.length / max(2, last(marks) - marks[0]);
  for (let i = 0, j = 0; i < marks.length; i++) {
    while (j < marks.length && marks[j] < marks[i] + 8) j++;
    if (marks[i] + 8 <= last(marks) + 1) busy = max(busy, ((j - i) / 8) * 0.96);
  }
  return clamp(Math.sqrt((PACE * wide) / (roomIn(at) * busy)), 0.54, most);
}

/** The others, without this one: most often it is among the last ones. */
function without(list: Fig | null, id: number): Fig | null {
  return !list ? null : list.own[0] === id ? list.prev : { ...list, prev: without(list.prev, id) };
}
/** So many of its newest hits came right after each other. */
function tapsOf(q: Fig): number {
  let n = 1;
  for (let k = q.own.length - 1; k > 0 && q.own[k - 1] === q.own[k] - 1; k--) n++;
  return n;
}
const kept = new Map<string, Toys>();
/** Thrown instead of a way that is still being looked for. */
export const NOT_YET = new Error("The figures are still being placed");
type Search = Generator<void, void>;
/** Who looks for a way little by little, so that the live picture never stands still (set by the 3D part of the app). */
let bit: ((key: string, search: Search) => void) | null = null;
const waiting = new Map<string, Search>();
export function placeBetween(fn: typeof bit) {
  bit = fn;
  waiting.clear();
}
/** (Changed again and again, e.g. with a slider: only the last ones are still looked for.) */
const WAITING = 4;

/**
 * (The way of a reel stays while only its colours or its light change.) `live`: when it isn't there yet it is looked
 * for between the pictures, and NOT_YET is thrown until then. It is the same way in the end.
 */
export function placeToys(o: ToysInput, live = false): Toys {
  const c = o.come[o.come.length - 1];
  const out = onLeg(o.leave(1, 0, 0.2), last(o.at as number[]) ?? 0);
  const key = [o.seed, o.half, o.ball ?? 1, o.ride ?? RIDE, c?.x0, c?.y0, c?.x1, c?.y1, c?.from, c?.peak, out.vx, out.vy, (o.jump ?? []).join("/"), o.room?.side, o.room?.high, ...o.at.map((t, i) => `${t}/${o.p[i]}`)].join();
  const made = kept.get(key);
  if (made) return made;
  const now = !(live && bit && o.at.length);
  let search = waiting.get(key);
  if (!search) {
    search = look(o, key);
    if (!now) {
      waiting.set(key, search);
      if (waiting.size > WAITING) waiting.delete(waiting.keys().next().value!);
      bit!(key, search);
    }
  }
  if (!now) throw NOT_YET;
  while (!search.next().done);
  return kept.get(key)!;
}
/** Is somebody still waiting for it? */
export const wanted = (key: string) => waiting.has(key);

function* look(o: ToysInput, key: string): Search {
  let made: Toys | null = null;
  {
    // When they stand in each other's way they are placed again, a little smaller. (Each time costs as much again: not often.)
    const long = o.at.filter((t, i) => i && t - o.at[i - 1] > max(ROLL, o.ride ?? RIDE)).length;
    const size = o.at.length ? sizeFor(o.at, 2 * o.half - 0.3, long ? LARGE_RAILS : (last(o.at as number[]) - o.at[0]) / o.at.length < 0.26 ? LARGE_FAST : LARGE) : LARGE;
    // (Asked once more, because of a few rails: the way was found already, half as many will do.)
    let left = (o.jump?.length ? 0.5 : 1) * (long ? RAILS_FEWER : 1) * min(MOST, LOOKS + FEW * max(0, 60 - o.at.length) + EACH * o.at.length + RIDE_EACH * long);
    for (let i = 0; i < 6; i++) {
      // (Where it finds no room at all it is given up early, as long as enough looks are left for another one.)
      const more = i < 5 && left > 45 * o.at.length + 1500;
      const [one, used] = yield* work(o, size * SMALLER[i], (o.seed + i * 7919) | 0, more ? 0.5 * left : left, more);
      left -= used;
      // (Larger ones are better, as long as hardly anything is in their way.)
      if (one && (!made || one.bad + 0.9 * (1 - one.scale / size) < made.bad + 0.9 * (1 - made.scale / size))) made = one;
      if (made && (made.bad < (i ? 0.25 : 0.1) || left < 20 * o.at.length)) break;
    }
    // (Somebody still stands in somebody's way: clearly smaller ones, by other ways.)
    for (let i = 0; i < 3 && made && made.bad > 0.3; i++) {
      const [one]: [Toys | null, number] = yield* work(o, made.scale * 0.9, (o.seed + 104729 * (i + 1)) | 0, 0.25 * MOST * (long ? RAILS_FEWER : 1), i < 2);
      if (one && one.bad < made.bad) made = one;
    }
  }
  if (kept.size > 11) kept.delete(kept.keys().next().value!);
  kept.set(key, made!);
  waiting.delete(key);
}

function* work(o: ToysInput, scale: number, seed: number, most: number, early: boolean): Generator<void, [Toys | null, number]> {
  const { at, half } = o;
  const n = at.length;
  const limit = max(ROLL, o.ride ?? RIDE);
  const r = TOY_BALL * scale * (o.ball ?? 1);
  if (!n) return [{ toys: [], spots: [], legs: [], rails: [], r, scale, half, bad: 0 }, 0];
  const G = gravity(at, limit);
  // What is long and what is loud is measured against the song around it.
  const waits = at.slice(1).map((t, i) => t - at[i]).filter((g) => g > 0.115 && g < RIDE).sort((a, b) => a - b);
  const usual = waits[waits.length >> 1] ?? 0.5;
  const rank = at.map((_, i) => {
    const [a, b] = [max(0, i - 8), min(n - 1, i + 8)];
    let [less, all] = [0, 0];
    for (let k = a; k <= b; k++) if (k !== i) [less, all] = [less + (abs(o.p[k] - o.p[i]) < 0.02 ? 0.5 : o.p[k] < o.p[i] ? 1 : 0), all + 1];
    return all ? less / all : 0.5;
  });
  let used = 0;
  const ran = () => rnd(seed, 733, used++);
  const down = (roomIn(at) * scale * scale) / (2 * half - 0.3);
  const columns = half > 4 ? 8 : 5;
  const edge = half - r - 0.08;
  /** How much wall should be free between two figures. */
  const clear = max(TIGHT * scale, scale > 0.62 ? CLEAR : CLEAR * (scale / 0.62) ** 2);
  /** So many close looks are left. */
  let looks = most;

  const wayOf = (flies: Fly[], arcs: Arc[]): Way => {
    const w: Way = { ...boxOf(), pts: [], rail: arcs.length > 0 };
    const put = (x: number, y: number, t: number, more: number) => {
      w.pts.push(x, y, t, more);
      w.left = min(w.left, x);
      w.right = max(w.right, x);
      w.low = min(w.low, y);
      w.high = max(w.high, y);
    };
    flies.forEach((f, k) => {
      const m = max(3, Math.ceil((f.to - f.from) / 0.035), Math.ceil((abs(f.vx) * (f.to - f.from)) / 0.26));
      for (let q = 0; q <= m; q++) {
        const t = f.from + ((f.to - f.from) * q) / m;
        const [x, y] = onFly(f, t, G);
        put(x, y, t, 0);
      }
      const a = arcs[k];
      if (a)
        for (let q = 1; q < 14; q++) {
          const p = along(a, q / 14);
          put(p.x, p.y, lerp(a.from, a.to, q / 14), ROD);
        }
    });
    return w;
  };

  /** How much of a figure's own ball comes past right in front of it, for the last look at a way (see stand). */
  let front = 0;
  /** How much a way goes through a figure (`mine`: it is hit there at this time; the ball may be near it then). */
  const through = (w: Way, q: Fig, mine: number | null): number => {
    const room = r + AIR;
    const wide = q.around;
    if (w.low > wide.high + room + ROD || w.high < wide.low - room - ROD || w.left > wide.right + room + ROD || w.right < wide.left - room - ROD) return 0;
    let bad = 0;
    const { body } = q;
    const all = w.pts;
    for (let i = 0; i < all.length; i += 4) {
      const x = all[i];
      const y = all[i + 1];
      const t = all[i + 2];
      const more = all[i + 3];
      const far = room + more;
      if (x + far < wide.left || x - far > wide.right || y + far < wide.low || y - far > wide.high) continue;
      const near = mine != null && abs(t - mine) < 0.1;
      if (!near) {
        const into = min(x + far - body.left, body.right - x + far, y + far - body.low, body.high - y + far);
        // (Its own ball may come past in front of it, if it must.)
        if (into > 0) {
          if (mine == null || more) bad += 0.12 + into;
          else front += (t > mine ? 6 : 1) * (1 + 6 * into);
        }
      }
      // What it hits doesn't cross in front of it, before or after. (After a few taps, or quickly, it may pass its legs.)
      if (mine != null && !more && abs(t - mine) > 0.02 && abs(x - q.at[0]) < 0.2 * scale + 0.5 * r && y > q.at[1] - r && y < q.at[1] + 1.55 * scale) {
        if ((q.hits.length > 1 || w.pts[w.pts.length - 2] - w.pts[2] < TAP + 0.01) && y < q.at[1] + 0.95 * scale) front += 12;
        else bad += 0.06;
      }
      const s = q.swing;
      if (x + far < s.left || x - far > s.right || y + far < s.low || y - far > s.high) continue;
      const [px, py, pz] = [((x - q.at[0]) * q.f) / scale, (y - q.at[1]) / scale, -q.at[2] / scale];
      const ballR = r / scale;
      // A rail is there all the time: clear of everything the bat ever does.
      if (more) {
        let least = 1;
        for (const { rows } of q.shots)
          for (let j = 0; j < rows.length; j += 24) {
            const [ax, ay, az] = [rows[j], rows[j + 1], rows[j + 2]];
            const [bx, by, bz] = [rows[j + 3] - ax, rows[j + 4] - ay, rows[j + 5] - az];
            const k = clamp(((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / (bx * bx + by * by + bz * bz), 0, 1);
            least = min(least, hypot(px - ax - k * bx, py - ay - k * by, pz - az - k * bz) - 0.14 - ballR);
          }
        if (least < 0) bad += 0.05 - 0.5 * least;
        continue;
      }
      // Where its bat is at this moment.
      for (let h = 0; h < q.hits.length; h++) {
        const u = t - q.hits[h].t;
        if (u < (h ? max(FROM, 0.6 * (q.hits[h - 1].t - q.hits[h].t)) : FROM) || u > min(h + 1 < q.hits.length ? 0.6 * (q.hits[h + 1].t - q.hits[h].t) : 9, FROM + (ROWS - 1) * STEP)) continue;
        const row = q.shots[h].rows;
        const j = Math.round((u - FROM) / STEP) * 12;
        // (Its own bat follows its own ball: that is seen to at the end.)
        if (mine == null || h < q.hits.length - 1 || abs(u) > 0.17) {
          const [ax, ay, az] = [row[j], row[j + 1], row[j + 2]];
          const [bx, by, bz] = [row[j + 3] - ax, row[j + 4] - ay, row[j + 5] - az];
          const k = clamp(((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / (bx * bx + by * by + bz * bz), 0, 1);
          const gap = hypot(px - ax - k * bx, py - ay - k * by, pz - az - k * bz) - 0.1 - ballR;
          if (gap < (mine == null ? 0.05 : 0.01)) bad += 0.1 + (0.05 - gap);
        }
        const head = hypot(px - row[j + 6], py - row[j + 7], pz - row[j + 8]) - 0.33 - ballR;
        if (head < 0) bad += 0.06 - head;
      }
    }
    return bad;
  };
  /** The rods of its rails and the ball: how often one comes through the other. */
  const crosses = (a: Way, b: Way): number => {
    if (a.low > b.high + r || a.high < b.low - r || a.left > b.right + r || a.right < b.left - r) return 0;
    let many = 0;
    for (let i = 0; i < a.pts.length; i += 4) {
      if (!a.pts[i + 3]) continue;
      for (let k = 0; k < b.pts.length; k += 4)
        if (abs(a.pts[i] - b.pts[k]) < 1.5 * r && abs(a.pts[i + 1] - b.pts[k + 1]) < 1.5 * r) {
          many++;
          break;
        }
    }
    return many;
  };

  interface Stand {
    fig: Fig;
    cost: number;
    bad: number;
  }
  /** The figure that plays this hit: the better of its two sides. */
  const stand = (s: State, i: number, nx: number, ny: number, speed: number, out: Way, to: number, any: boolean): Stand | null => {
    /** It goes on with the next hit, too. */
    const stays = to === (s.again < 0 ? i : s.again);
    /** When the ball comes to one that is there already, its next way ends there. */
    const meets = (q: Fig) => (q.own[0] === to ? at[i + 1] : null);
    const hit: ToyHit = { t: at[i], x: s.x, y: s.y, nx, ny, speed, p: o.p[i] };
    front = 0;
    /** For a tap the blade looks up more than a mirror would: it takes the speed out of the ball. */
    const soft = (f: 1 | -1) => {
      const a = (clamp(angleOf(hit, f), SOFT[0], SOFT[1]) * Math.PI) / 180;
      [hit.nx, hit.ny] = [f * Math.cos(a), Math.sin(a)];
    };
    let old = s.again < 0 ? null : s.fig;
    while (old && old.own[0] !== s.again) old = old.prev;
    if (old) {
      /** Or the ball has come back to it from somebody else. */
      const taps = old === s.fig;
      // (The last one goes off as a real shot.)
      if (stays || (taps && angleOf(hit, old.f) > SOFT[1])) soft(old.f);
      // It has its place already: can it reach the ball there?
      const a = angleOf(hit, old.f);
      // The ball must leave the blade, not run along it.
      const [vx, vy] = [(out.pts[4] - out.pts[0]) / (out.pts[6] - out.pts[2]), (out.pts[5] - out.pts[1]) / (out.pts[6] - out.pts[2])];
      const along = stays ? 0 : max(0, 1.4 - vx * hit.nx - vy * hit.ny);
      if (!any && (a < -20 || a > (taps ? 150 : 126))) return null;
      const gone = armsFor(old.at, old.f, scale, r / scale, old.deep, hit, a);
      if (!any && gone > 0.03) return null;
      const shot = shotFor(a, o.p[i]);
      const swing = both(old.swing, moved(shot.swing, old.at, old.f, scale));
      const rest = taps ? old.prev : without(s.fig, s.again);
      const fig: Fig = { ...old, swing, around: both(old.body, swing), hits: [...old.hits, hit], shots: [...old.shots, shot], own: [...old.own, i], prev: rest };
      let bad = 2 * max(0, gone - 0.03) + 0.1 * max(0, along - 0.6) + (stays ? 0 : through(out, fig, at[i])) + (taps ? 0 : through(s.way, fig, at[i]));
      for (let q = rest, k = 0; q && k < 20; q = q.prev, k++) bad += through(out, q, meets(q));
      return { fig, cost: 40 * max(0, gone - 0.002) + 0.06 * front + 9 * along, bad };
    }
    let good: Stand | null = null;
    const deep = rnd(seed, 91, i) * 2 - 1;
    for (const f of [1, -1] as const) {
      if (stays) {
        [hit.nx, hit.ny] = [nx, ny];
        if (abs(angleOf(hit, f)) > 150) continue;
        soft(f);
      }
      /** So slowly the ball comes onto the blade when it is turned up for a tap: it must not come from behind. */
      const slow = stays ? max(0, 1.6 + s.vx * hit.nx + s.vy * hit.ny) : 0;
      const a = angleOf(hit, f);
      if (!any && (a < -108 || a > (stays ? 140 : 126))) continue;
      // One that hits again stands so that it reaches the ball whichever way it goes next.
      const feet = feetFor(stays ? { ...hit, nx: f * 0.77, ny: 0.64 } : hit, { scale, r, f, deep });
      const body = bodyBox(feet, scale, o.room);
      const shot = shotFor(a, o.p[i]);
      const swing = moved(shot.swing, feet, f, scale);
      let [cost, bad] = [max(0, abs(a - 35) - 70) * 0.012 + 5 * slow, 0.1 * max(0, slow - 0.8)];
      if (stays) {
        const gone = armsFor(feet, f, scale, r / scale, deep, hit, a);
        if (!any && gone > 0.03) continue;
        cost += 40 * max(0, gone - 0.002);
      }
      // All of it must be in the picture, and its bat as well as can be.
      bad += max(0, body.right - half - OUT, -half - OUT - body.left);
      cost += max(0, body.right - half + 0.12, -half + 0.12 - body.left) * 10 + max(0, swing.right - half, -half - swing.left) * 4;
      if (bad > 0.25 && !any) continue;
      for (let q = s.fig, k = 0; q && k < 22; q = q.prev, k++) {
        const gap = between(body, q.body, scale);
        if (gap < clear) [cost, bad] = [cost + (clear - gap) * 12, bad + 2 * max(0, 0.86 * clear - gap)];
        else cost += 0.25 * max(0, 1 - (gap - clear) / (0.35 * scale));
        const reach = min(apart(swing, q.body), apart(body, q.swing));
        if (reach < AIR * scale) cost += 0.8 + (AIR * scale - reach) * 6;
        if (bad > 1) break;
      }
      // Never three beside each other, as on a shelf.
      let level = 0;
      for (let q = s.fig, k = 0; q && k < 7; q = q.prev, k++) level += max(0, 1 - abs(feet[1] - q.at[1]) / (0.42 * scale));
      cost += 0.5 * level + 5 * max(0, level - 0.55);
      // Nobody stands twice in a row in the same column.
      if (s.fig) cost += 1.6 * max(0, 1 - abs(feet[0] - s.fig.at[0]) / (0.26 * half));
      if (good && cost + 60 * bad > good.cost + 60 * good.bad) continue;
      const fig: Fig = { at: feet, f, deep, body, swing, around: both(body, swing), hits: [{ ...hit }], shots: [shot], own: [i], prev: s.fig };
      front = 0;
      // The ways until here must not go through the new one, nor the next way through it or the others.
      let q: State | null = s;
      for (let k = 0; q && k < 12 && bad < 1; q = q.prev, k++) bad += through(q.way, fig, k ? null : at[i]);
      if (bad < 1) bad += through(out, fig, at[i]);
      for (let q = s.fig, k = 0; q && k < 20 && bad < 1; q = q.prev, k++) bad += through(out, q, meets(q));
      cost += 0.06 * front;
      if (!good || cost + 60 * bad < good.cost + 60 * good.bad) good = { fig, cost, bad };
    }
    return good;
  };

  /** Where the ball will be hit next somebody must stand: how much wall is missing there, on its better side. */
  const usualFeet = ([1, -1] as const).map((f) => feetFor({ x: 0, y: 0, nx: f * 0.6, ny: 0.8 }, { scale, r, f }));
  const crowded = (x: number, y: number, figs: readonly Fig[]): number => {
    let least = 9;
    for (const [dx, dy] of usualFeet) {
      const body = bodyBox([x + dx, y + dy], scale, o.room);
      let bad = max(0, body.right - half + 0.1, -half + 0.1 - body.left);
      for (let k = 0; k < figs.length && bad < least; k++) {
        const q = figs[k];
        if (abs(q.at[1] - y - dy) > 2.1 * scale + clear || abs(q.at[0] - x - dx) > 0.9 * scale + clear) continue;
        const gap = between(body, q.body, scale);
        if (gap < clear) bad += clear - gap;
      }
      least = min(least, bad);
    }
    return least;
  };
  const begin = o.come.length ? onLeg(last(o.come as Leg[]), at[0]) : { x: -0.4, y: 0, vx: 1.2, vy: -3.4 };
  const first: Way = { ...boxOf(), pts: [], rail: false };
  for (const l of o.come)
    for (let t = max(l.from, at[0] - 3); t <= l.to; t += 0.035) {
      const p = l.rail ? l.rail.at(l.rail.k(t)) : onLeg(l, t);
      first.pts.push(p.x, p.y, t, l.rail ? ROD : 0);
      if (l.rail) first.rail = true;
      Object.assign(first, both(first, { left: p.x, right: p.x, low: p.y, high: p.y }));
    }
  const start: State = { x: begin.x, y: begin.y, vx: begin.vx, vy: begin.vy, cost: 0, bad: 0, fig: null, again: -1, flies: [], arcs: [], way: first, deep: 0, side: 0, turns: 0.6, ups: 0.2, dir: sign(begin.vx) || 1, prev: null };

  const fly = (s: State, i: number, T: number, vx: number, vy: number): Fly => ({ from: at[i], to: at[i] + T, x: s.x, y: s.y, vx, vy });

  let list: State[] = [start];
  const past: State[][] = [];
  const again = new Array<number>(n).fill(0);
  let worst = 0;
  /** Where it is stuck, and how many looks were left when it got there: it doesn't spend all of them on one place. */
  let [place, before] = [-99, most];
  /** So many hits may be planned once more, all in all. */
  let spare = 30 + 2 * n;
  for (let i = 0; i < n; i++) {
    past[i] = list;
    const end = i === n - 1;
    const T = end ? 0.9 : at[i + 1] - at[i];
    const next: State[] = [];
    const rolls = !end && T > limit && !(T < FAR && o.jump?.includes(at[i + 1]));
    // What this beat asks for: how wide, whether it goes up, whether it goes back to the other side.
    const much = clamp(0.5 + 0.4 * Math.log2(T / usual) + 1.1 * (rank[i] - 0.5) + 0.16 * (rnd(seed, 41, i) - 0.5), 0, 1);
    const short = max(1, 1.62 * scale);
    const wide = lerp(short, max(short + 0.3, min(1.38 * half, 1.5 + 3.4 * T, 4.2)), much);
    /** Taps with the same figure: always when notes come very fast, now and then elsewhere. */
    const taste = rnd(seed, 47, i);
    /** So often it got stuck near here: then it doesn't matter so much how beautiful the way is. */
    let stuck = 0;
    for (let k = i; k < min(n, i + 6); k++) stuck = max(stuck, again[k]);
    const turny = 140 / (1 + 0.7 * stuck);
    for (let any = 0; any < 2 && !next.length; any++)
      for (const s of list) {
        yield;
        /** Who hits it now, and whether it has just hit it. */
        const me = s.again < 0 ? i : s.again;
        const stay = s.again >= 0 && s.fig?.own[0] === s.again;
        const plans: Plan[] = [];
        const add = (flies: Fly[], arcs: Arc[], again: number, want: number, dir: number, up: boolean) => {
          const f = last(flies);
          const [x, y] = onFly(f, f.to, G);
          plans.push({ flies, arcs, again, want, x, y, vy: f.vy - (f.g ?? G) * (f.to - f.from), dir, up });
        };
        if (end) {
          const l = o.leave(s.x, s.y, r);
          const long = min(1.2, l.to - l.from);
          const [a, b] = [onLeg(l, l.from), onLeg(l, l.from + 0.1)];
          add([{ ...fly(s, i, long, a.vx, a.vy), g: clamp((a.vy - b.vy) / 0.1, 1, 60) }], [], -1, 0, s.dir, false);
        } else if (rolls && any < 1)
          for (let k = 0; k < RIDES; k++) {
            const g = rideOn({ shot: true, x: s.x, y: s.y, from: at[i], T, G, half, ran, off: (vx, vy) => hypot(vx - s.vx, vy - s.vy) > 2 });
            if (g) add(g.flies, g.arcs, -1, ran(), sign(g.flies[0].vx), false);
          }
        else {
          /** So often the figure would have hit it then without a pause. */
          const taps = stay ? tapsOf(s.fig!) : 0;
          const most = T < TAP ? 3 + Math.round(rnd(seed, 49, i - taps)) : rnd(seed, 49, i - taps) < 0.45 ? 3 : 2;
          // (One or two more, when there is no room to go on.)
          if (T < 0.95 && taps + 1 < most + (T < 0.115 ? 3 : T < TAP ? 2 : 0)) {
            const like = T < TAP ? 1 : taps ? 0.42 : T < 0.27 ? 0.34 : T < 0.62 ? 0.13 : 0.1;
            // (A quick tap is still seen to hop: the ball is a little heavier there.)
            const g = max(G, (8 * scale * (0.15 + 0.3 * T)) / (T * T));
            add([{ ...fly(s, i, T, ((ran() - 0.5) * 0.05 * scale) / T, (g * T) / 2), g }], [], me, taps + 1 >= most ? (T < 0.115 ? 5 : 15) : taste < like ? -1 : (T < 0.27 ? 2.6 : 8) - 3 * stuck, s.dir, false);
          }
          const goOn = T < TAP && taps + 1 < most;
          // Most often it goes back to the other side, but not always: what there was too much of lately comes less often.
          const back = rnd(seed, 53, i) < clamp(0.32 + 2.4 * (0.5 - s.turns), 0.03, 0.95);
          const up = T > 0.22 && rnd(seed, 43, i) < clamp(0.4 + 2 * (0.3 - s.ups), 0.05, 0.9);
          // (A strong shot goes where there is room for it.)
          const to = much > 0.82 && abs(s.x) > 0.3 * edge && s.turns < 0.5 ? -sign(s.x) : back ? -s.dir : s.dir;
          // As wide as there is room that way; without any it turns all the same.
          const room = to > 0 ? edge - s.x : s.x + edge;
          const turn = room < 0.68 * short ? -to : to;
          // (Going on it leaves room for one more.)
          const far = min(wide, hypot(max(0.9, (much > 0.72 ? 0.95 : turn === -s.dir ? (s.turns > 0.56 ? 0.6 : 0.88) : 0.66) * (turn > 0 ? edge - s.x : s.x + edge)), 1.6));
          for (let k = 0; k < TRIES; k++) {
            const col = Math.floor(ran() * columns);
            const x = clamp(((col + 0.5 + 0.7 * (ran() - 0.5)) / columns) * 2 * edge - edge, -edge, edge);
            const high = k % (up ? 2 : 5) === 0;
            // (After some taps it goes off nearly level: that is all a bat in this place can do.)
            const y = s.y + (stay && T < 0.27 ? lerp(-0.75, 0.3, ran()) : high ? lerp(0.3, 2.5, ran()) : -lerp(0.15, 1.4 + 2.9 * min(1, T * 1.3), ran()));
            const [dx, dy] = [x - s.x, y - s.y];
            add([fly(s, i, T, dx / T, dy / T + (G * T) / 2)], [], -1, 6 * abs(hypot(dx, 0.8 * dy) - far) + (high === up ? 0 : up ? 12 : 1.4) + (sign(dx) === turn ? 0 : 5) + (sign(dx) === -s.dir ? turny * max(0, s.turns - 0.54) : 0) + (much > 0.75 ? 2 : 5) * max(0, abs(x) / edge - 0.5) + (goOn ? 12 : 0), sign(dx), high);
          }
        }
        // Back to somebody who has hit it before: most often up again, or across to the other side.
        if (!end && !rolls && T > 0.28 && T < 1.25)
          for (let q = s.fig, k = 0; q && k < 9; q = q.prev, k++) {
            const h = last(q.hits);
            if (q.own[0] === me || at[i] - h.t < 0.5 || q.own.length > 4) continue;
            const [dx, dy] = [h.x + (ran() - 0.5) * 0.06 * scale - s.x, h.y + (ran() - 0.5) * 0.06 * scale - s.y];
            const way = hypot(dx, 0.8 * dy);
            if (dy > 2.8 || way < 0.8 || dy < -2.5) continue;
            add([fly(s, i, T, dx / T, dy / T + (G * T) / 2)], [], q.own[0], 2 * abs(way - wide) + (rnd(seed, 57, i) < BACK_TO ? -6 : 8) + (sign(dx) === -s.dir ? turny * max(0, s.turns - 0.54) : 0), sign(dx), dy > 0.25);
          }
        const figs: Fig[] = [];
        for (let q = s.fig, k = 0; q && k < 22; q = q.prev, k++) figs.push(q);
        const kids: { p: Plan; cost: number; off: number; nx: number; ny: number; side: number; deep: number }[] = [];
        for (const p of plans) {
          const f = p.flies[0];
          const [ax, ay] = [f.vx - s.vx, f.vy - s.vy];
          const hard = hypot(ax, ay);
          if (!any && hard < 0.4) continue;
          let cost = s.cost + p.want + 0.5 * max(0, hypot(f.vx, f.vy) - 10) + 0.8 * max(0, 2.2 - hard);
          // Before quick taps it must come down on the blade.
          if (i + 2 < n && at[i + 2] - at[i + 1] < TAP) cost += 4 * max(0, p.vy + 1);
          // All in all it goes down, as fast as new figures need room.
          const deep = rolls ? begin.y - p.y : s.deep + (p.again >= 0 ? 0.3 * SLOW * min(T, 0.55) : max(down, SLOW * min(T, 0.55) + 0.35 * max(0, T - 0.55)));
          if (!end) cost += 0.35 * max(0, abs(p.y - begin.y + deep) - 1.3 - T) ** 2;
          // It uses the whole width, and doesn't stay on one side.
          const side = lerp(s.side, p.x / half, 0.2);
          cost += 2.2 * side * side + (rolls ? 20 * max(0, abs(p.x) - edge) : 0);
          const off = (f.vx * ax + f.vy * ay) / hard;
          if (p.again < 0 && !end) cost += 9 * min(1, crowded(p.x, p.y, figs));
          // The ball comes onto the blade from its front.
          const into = -(s.vx * ax + s.vy * ay) / (hard * (hypot(s.vx, s.vy) || 1));
          if (p.again !== me) cost += (into < (stay ? 0 : 0.15) ? 40 : 0) + 6 * max(0, (stay ? 0.1 : 0.4) - into) + 2.2 * max(0, SHOT - off) + (off < 1 ? 50 : off < 2 ? 12 : 0);
          kids.push({ p, cost, off, nx: ax / hard, ny: ay / hard, side, deep });
        }
        // Only the best ones are looked at closely, until some of them are free.
        kids.sort((a, b) => a.cost - b.cost);
        let free = 0;
        const some = looks > 0 ? (rolls ? 2 : 1) * (any ? 40 : LOOK) : 5;
        for (let k = 0; k < kids.length && k < some && free < ENOUGH; k++) {
          const c = kids[k];
          const way = wayOf(c.p.flies, c.p.arcs);
          looks--;
          const who = stand(s, i, c.nx, c.ny, c.off, way, c.p.again, any > 0);
          if (!who) continue;
          let { bad, cost } = who;
          // (How it leaves the last one is hardly seen: the picture ends there, or the figures go.)
          if (end) bad *= 0.3;
          for (let m = 0; m < way.pts.length; m += 4) bad += max(0, abs(way.pts[m]) - edge - 0.08) * 0.3;
          // Rails are not crossed: where the ball comes past there is a gap in them.
          let q: State | null = s;
          for (let m = 0; q && m < 12; q = q.prev, m++) if (way.rail || q.way.rail) cost += 1.5 * ((way.rail ? crosses(way, q.way) : 0) + (q.way.rail && m ? crosses(q.way, way) : 0));
          if (bad < 0.01) free++;
          const moves = c.p.again !== me && !rolls && !end;
          next.push({
            x: c.p.x, y: c.p.y, vx: last(c.p.flies).vx, vy: c.p.vy,
            cost: c.cost + cost + 60 * bad + (bad > 0.01 ? 4 : 0), bad: s.bad + bad,
            fig: who.fig, again: c.p.again, flies: c.p.flies, arcs: c.p.arcs, way, deep: c.deep, side: c.side,
            turns: moves ? lerp(s.turns, c.p.dir === s.dir ? 0 : 1, 0.16) : s.turns, ups: moves ? lerp(s.ups, c.p.up ? 1 : 0, 0.13) : s.ups,
            dir: rolls ? sign(last(c.p.flies).vx) : c.p.dir || s.dir, prev: s,
          });
        }
      }
    // (Never stuck: `any` allows everything.)
    if (!next.length) throw new Error(`no way on at hit ${i}`);
    next.sort((a, b) => a.cost - b.cost);
    list = [];
    for (const s of next) {
      // Ways that are nearly the same are followed only once.
      if (list.some((q) => abs(q.x - s.x) < 0.3 && abs(q.y - s.y) < 0.3 && q.again === s.again)) continue;
      list.push(s);
      if (list.length === (looks > 0 ? KEEP : 6)) break;
    }
    // Everybody is in somebody's way here: some hits back, and on by other ways.
    const now = min(...list.map((q) => q.bad));
    if (now > worst + 0.02 && i > place + 7) [place, before] = [i, looks];
    if (now > worst + 0.02 && again[i] < 7 && spare > 0 && i > 0 && before - looks < 0.22 * most) {
      const back = max(0, i - 1 - again[i]++);
      spare -= i - back;
      list = past[back];
      worst = min(...list.map((q) => q.bad));
      i = back - 1;
      continue;
    }
    worst = now;
    if (early && (worst > 0.4 || (looks < 0 && i < 0.6 * n))) return [null, most - looks];
  }

  const chain: State[] = [];
  for (let q: State | null = list[0]; q; q = q.prev) chain.unshift(q);
  const figs: Fig[] = [];
  for (let q: Fig | null = list[0].fig; q; q = q.prev) figs.unshift(q);
  figs.sort((a, b) => a.own[0] - b.own[0]);
  const spots: Toys["spots"] = [];
  const made: Toys = { toys: [], spots, legs: [], rails: [], r, scale, half, bad: list[0].bad };
  for (const s of chain.slice(1, -1))
    s.flies.forEach((f, k) => {
      const [x1, y1] = onFly(f, f.to, G);
      const way = (q: number) => {
        const [x, y] = onFly(f, lerp(f.from, f.to, q), G);
        return { x, y };
      };
      made.legs.push({ from: f.from, to: f.to, x0: f.x, y0: f.y, x1, y1, peak: max(0, f.vy) ** 2 / (2 * (f.g ?? G)), way });
      const a = s.arcs[k];
      if (!a) return;
      const rail = railOf(a);
      const [p, q] = [rail.at(0), rail.at(1)];
      made.rails.push(rail);
      made.legs.push({ from: a.from, to: a.to, x0: p.x, y0: p.y, x1: q.x, y1: q.y, peak: 0, rail });
    });
  const all = chain.flatMap((s) => s.way.pts);
  figs.forEach((q, by) => {
    for (const [j, i] of q.own.entries()) spots[i] = { x: q.hits[j].x, y: q.hits[j].y, by, nx: q.hits[j].nx, ny: q.hits[j].ny };
    made.toys.push({ ...swingOf(q, all, r, scale, by), own: q.own, body: q.body, swing: q.swing });
  });
  return [made, most - looks];
}

/** The movement of a figure. Its bat never catches up with the ball it has just hit, nor with one that comes past: it swings softer then. */
function swingOf(q: Pick<Fig, "at" | "f" | "deep" | "hits">, pts: readonly number[], r: number, scale: number, seed: number): Toy {
  const near: number[] = [];
  for (let i = 0; i < pts.length; i += 4) if (abs(pts[i] - q.at[0]) < 2 * scale && abs(pts[i + 1] - q.at[1] - 0.8 * scale) < 2 * scale) near.push(i);
  let best: { toy: Toy; least: number } | null = null;
  for (let k = 0; k < 11; k++) {
    // (In the end it takes the bat down at once: the ball falls where it would be.)
    const [soft, away] = k < 7 ? [0.76 ** k, false] : [[0.58, 0.33, 0.19, 0.1][k - 7], true];
    const toy = makeToy({ hits: q.hits.map((h) => ({ ...h, speed: h.speed! * soft, swing: swingFor(h.p!) * soft, ...(away && { away }) })), r, scale, f: q.f, feet: [...q.at], deep: q.deep, seed });
    let least = 1;
    for (const i of near) {
      const t = pts[i + 2];
      if (t < q.hits[0].t + WHEN.lift || t > last(q.hits).t + WHEN.ready) continue;
      // (Between two places it is looked at, too.)
      for (const d of [0, 0.5]) {
        if (d && !(pts[i + 6] - t < 0.06)) continue;
        const b = { x: lerp(pts[i], pts[i + 4] ?? 0, d), y: lerp(pts[i + 1], pts[i + 5] ?? 0, d) };
        least = min(least, ballGap(toy, d ? lerp(t, pts[i + 6], d) : t, b));
      }
      if (least < (best?.least ?? -1)) break;
    }
    if (!best || least > best.least) best = { toy, least };
    if (least > -0.02) break;
  }
  return best!.toy;
}

/** At the big moment the figures around it are glad: they hop, as long as no bat comes near the ball then. `high`: so far up and down they are seen. */
export function gladAt(toys: readonly PlacedToy[], legs: readonly Leg[], when: number, y: number, high: number): PlacedToy[] {
  const way: { x: number; y: number; t: number }[] = [];
  for (const l of legs) for (let t = max(l.from, when - 0.5); t < min(l.to, when + 1.6); t += 0.03) way.push({ ...(l.rail ? l.rail.at(l.rail.k(t)) : onLeg(l, t)), t });
  return toys.map((q, n) => {
    if (abs(q.at[1] - y) > high || !q.own.length) return q;
    const glad: PlacedToy = { ...q, ...makeToy({ ...q, hop: when + 0.05 + 0.07 * (n % 3) }) };
    return way.some((p) => abs(p.x - q.at[0]) < 2 * q.scale && abs(p.y - q.at[1] - 0.8 * q.scale) < 2 * q.scale && ballGap(glad, p.t, p) < 0.02) ? q : glad;
  });
}
