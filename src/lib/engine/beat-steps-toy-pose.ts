/**
 * How a little batter of a "Beat Steps" reel stands and moves: the shot it plays, second by second.
 * Everything follows from the time and from its own hits, without any state, so the preview, a jump and
 * the export show the same. Pure: no three.js here, the planner uses it too.
 *
 * Its own space is measured in metres of the figure: x to the side it faces, y up, z to the viewer, and 0
 * is on its stand between its feet. In the scene it is `scale` times as large, and a figure that faces to
 * the left is the mirror picture of this one.
 *
 * The bones are the same for every character (see toy.ts): none of this knows what the figure looks like.
 */
export type V3 = [number, number, number];

const { sin, cos, min, max, abs, PI, atan2, exp } = Math;
/** (Much quicker than Math.hypot.) */
const hypot = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
const RAD = PI / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const n = hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** The measures of the skeleton, in metres of the figure. */
export const RIG = {
  /** From the middle of the hips to a leg, and to a shoulder (to the side, up); up to the neck; from there to the middle of the head. */
  leg: [0.095, -0.05] as const,
  shoulder: [0.185, 0.335] as const,
  neck: 0.455,
  head: 0.27,
  arm: [0.3, 0.27] as const,
  /** From the middle of the handle to a wrist. */
  wrist: 0.06,
  shin: [0.27, 0.27] as const,
  /** An ankle above the stand. */
  ankle: 0.1,
  /** Where the feet are (x, z) and where they look (degrees): the front one, the back one. They never leave their place. */
  feet: [
    [0.2, 0.05, 48],
    [-0.19, -0.03, 10],
  ] as const,
  /** The bat, from where blade and handle meet: up to the end of the handle, the two hands, down to the middle and the toe. */
  bat: { top: 0.29, hands: [0.232, 0.102] as const, grip: 0.167, mid: 0.3, toe: 0.6, half: 0.078, face: 0.018, back: 0.045 },
  /** The round stand: half as wide, half as deep, and how thick. */
  stand: { x: 0.42, z: 0.34, h: 0.12 },
  /** To the top of the hat. */
  high: 1.68,
};

export type BoneName = "chest" | "hips" | "head" | "armL" | "armR" | "foreL" | "foreR" | "thighL" | "thighR" | "shinL" | "shinR" | "shoeL" | "shoeR" | "bat" | "stand";
/** Where a bone is and how it is turned: its place and its three axes. */
export interface Bone {
  at: V3;
  x: V3;
  y: V3;
  z: V3;
}
export type Bones = Record<BoneName, Bone>;

/** One strike of a figure. */
export interface ToyHit {
  /** Seconds. */
  t: number;
  /** The ball's middle at that moment (it is always in the plane z = 0). */
  x: number;
  y: number;
  /** The way the blade looks there: a mirror between the way the ball comes and the way it leaves. */
  nx: number;
  ny: number;
  /** How fast the ball leaves along n, units per second. Missing = 6. */
  speed?: number;
  /** 0..1: how strong the beat is. */
  p?: number;
  /** 1 = a whole swing, near 0 = a tap. Missing = as large as the time between its notes allows. */
  swing?: number;
  /** The bat is down again after so many seconds, instead of staying up for a moment: the ball comes back there. */
  away?: number;
}

export interface ToySpec {
  hits: ToyHit[];
  /** The ball's radius. */
  r: number;
  scale: number;
  /** It faces to the right (1) or to the left (-1). Missing = chosen from its first hit. */
  f?: 1 | -1;
  /** Where its feet are in the scene. Missing = where its first hit wants them. */
  feet?: V3;
  /** -1..1: stands further back or nearer. */
  deep?: number;
  /** Makes two figures breathe differently. */
  seed?: number;
}

/** What moves: the bat's turn in the picture, its slant to the viewer and its roll; the grip; how much it just stands … */
const OF_BAT = ["turn", "slant", "roll", "gx", "gy", "gz", "rest"] as const;
/** … the body, which only gives way a little to the arms: its place, its turns and leans (degrees); and the elbows (degrees: 0 = hanging down, 90 = out to the side). The feet never move. */
const CH = [...OF_BAT, "hx", "hy", "hz", "chest", "hips", "lean", "side", "elbowL", "elbowR"] as const;
type Channel = (typeof CH)[number];
type Key = Record<Channel, number>;
type BatKey = Pick<Key, (typeof OF_BAT)[number]>;
const BODY = new Set<Channel>(["hx", "hy", "hz", "chest", "hips", "lean", "side"]);
interface Knot {
  t: number;
  k: Key;
  /** At a hit: how fast the bat turns (radians a second). Elsewhere it comes to rest or goes on by itself. */
  w?: number;
}

export interface Toy extends ToySpec {
  f: 1 | -1;
  /** Where its feet are in the scene. */
  at: V3;
  knots: Knot[];
}

/** The moments of a shot, in seconds from its hit. */
export const WHEN = { look: -1.1, lift: -0.66, back: -0.25, follow: 0.27, hold: 0.5, ready: 1.2 };
/** Two hits of one figure further apart than this: it goes back to its stance in between. */
const AGAIN = WHEN.ready - WHEN.lift + 0.02;
/** How far the blade is opened to the viewer when it looks up or to the side, and when it looks down. */
const OPEN = { low: 30 * RAD, high: 36 * RAD };
/** The toe of the bat comes towards the viewer: further for a figure that stands further back. */
const REACH = 27 * RAD;
/** Blades that look further down than this are swung from above, with the toe up. */
const DOWN = -28;

const READY: Key = { turn: -106 * RAD, slant: 2 * RAD, roll: 56 * RAD, gx: 0.036, gy: 0.862, gz: 0.278, hx: -0.001, hy: 0.601, hz: -0.03, chest: 41, hips: 31, lean: 9, side: 2, rest: 1, elbowL: 70, elbowR: 34 };

/** Rows of a table, straight lines between them. */
function row(table: readonly (readonly number[])[], a: number): number[] {
  let i = 0;
  while (i < table.length - 2 && a > table[i + 1][0]) i++;
  const k = clamp((a - table[i][0]) / (table[i + 1][0] - table[i][0]), 0, 1);
  return table[i].slice(1).map((v, j) => lerp(v, table[i + 1][j + 1], k));
}
/** At the hit, for the angle of the blade's look (degrees: 90 = up, 0 = ahead, -90 = down): grip x y | hips x y | chest, hips, lean, side | elbows. */
const HIT_LOW = [
  [-30, 0.19, 0.996, 0.021, 0.605, 47, 34, 8, -3, 82, 33],
  [0, 0.19, 0.997, 0.022, 0.603, 47, 34, 8, 0, 83, 30],
  [45, 0.19, 0.992, 0.022, 0.606, 47, 34, 7, -3, 83, 43],
  [90, 0.198, 1.021, -0.01, 0.6, 47, 34, 6, -4, 84, 59],
  [140, 0.203, 1.019, -0.01, 0.6, 47, 34, 6, -4, 84, 61],
];
const HIT_HIGH = [
  [-140, 0.271, 0.971, 0.004, 0.612, 45, 32, 9, -2, 53, 75],
  [-90, 0.27, 0.969, 0.02, 0.612, 45, 32, 9, -2, 53, 75],
  [-45, 0.268, 0.968, 0.022, 0.612, 45, 32, 9, -2, 51, 75],
  [-20, 0.268, 0.967, 0.021, 0.612, 45, 32, 9, -2, 51, 75],
];

/** The bat drawn back, and after it went through the ball; the turn depends on the shot. "low": from below or ahead, "high": from above. */
const BACK_LOW: Partial<Key> = { slant: 9 * RAD, roll: 78 * RAD, gx: 0.028, gz: 0.378, hx: -0.006, hy: 0.603, hz: -0.01, chest: 38, hips: 31, lean: 7, side: 2, elbowL: 90, elbowR: 29 };
const BACK_HIGH: Partial<Key> = { slant: 12 * RAD, roll: 112 * RAD, gx: 0.064, gy: 0.969, gz: 0.372, hx: -0.01, hy: 0.608, hz: -0.01, chest: 38, hips: 31, lean: 5, side: 1, elbowL: 70, elbowR: 75 };
const OVER_LOW: Partial<Key> = { slant: 4 * RAD, roll: 74 * RAD, gx: 0.372, gy: 1.114, gz: 0.301, hx: 0.013, hy: 0.609, chest: 47, hips: 35, lean: 5, side: -1, elbowL: 49, elbowR: 75 };
const OVER_HIGH: Partial<Key> = { slant: 8 * RAD, roll: 104 * RAD, gx: 0.247, gy: 0.891, gz: 0.335, hx: 0.022, hy: 0.607, chest: 47, hips: 35, lean: 13, side: -3, elbowL: 71, elbowR: 75 };
/** (For the tool that looks for poses in which nothing touches.) */
export const TUNE = { HIT_LOW, HIT_HIGH, READY, BACK_LOW, BACK_HIGH, OVER_LOW, OVER_HIGH };

/** So far (metres) the hips go along to the side, at most, with a ball that comes a little nearer or further. */
const SWAY = 0.035;

const BAT = RIG.bat;
const LONG = BAT.grip + BAT.mid;
/** The grip's depth at a hit, and the slant, for a figure that stands nearer (1) or further back (-1). */
const depthOf = (deep = 0) => ({ gz: lerp(0.375, 0.345, (clamp(deep, -1, 1) + 1) / 2), phi: REACH - 9 * RAD * clamp(deep, -1, 1) });
/** From the feet to the front of the blade's middle at a hit, towards the viewer. */
const reachOf = (deep: number | undefined, open: number) => {
  const { gz, phi } = depthOf(deep);
  return gz + LONG * sin(phi) * cos(open) + BAT.face * sin(open);
};

/** The blade at a hit: which way it looks (N), from the handle to the toe (d), and its three angles. */
function blade(a: number, deep?: number) {
  const low = a >= DOWN;
  const open = low ? OPEN.low : OPEN.high;
  const phi = depthOf(deep).phi;
  const n: V3 = [cos(a * RAD), sin(a * RAD), 0];
  const p: V3 = low ? [n[1], -n[0], 0] : [-n[1], n[0], 0];
  const N: V3 = [n[0] * cos(open), n[1] * cos(open), sin(open)];
  const q: V3 = [-n[0] * sin(open), -n[1] * sin(open), cos(open)];
  const d = add([p[0] * cos(phi), p[1] * cos(phi), 0], q, sin(phi));
  const slant = Math.asin(d[2]);
  // The same angle as p, never a whole turn away from it.
  const want = (low ? a - 90 : a + 90) * RAD;
  let turn = atan2(d[1], d[0]);
  turn += Math.round((want - turn) / (2 * PI)) * 2 * PI;
  const u: V3 = [-sin(turn), cos(turn), 0];
  const v: V3 = [-sin(slant) * cos(turn), -sin(slant) * sin(turn), cos(slant)];
  return { low, open, N, d, turn, slant, roll: atan2(dot(N, v), dot(N, u)) };
}

/** The way the blade looks, in degrees from straight ahead; -180..180. */
export const angleOf = (h: { nx: number; ny: number }, f: 1 | -1) => atan2(h.ny, h.nx * f) / RAD;
/** Which way it faces best. */
export const sideOf = (h: { nx: number; ny: number }): 1 | -1 => (h.nx < 0 ? -1 : 1);

/** Where its feet must be for this hit, in the scene. */
export function feetFor(hit: Pick<ToyHit, "x" | "y" | "nx" | "ny">, o: { scale: number; r: number; f: 1 | -1; deep?: number }): V3 {
  const a = angleOf(hit, o.f);
  const b = blade(a, o.deep);
  const g = row(b.low ? HIT_LOW : HIT_HIGH, a);
  const far = (i: 0 | 1) => b.N[i] * o.r + o.scale * (g[i] + b.d[i] * LONG + b.N[i] * BAT.face);
  return [hit.x - o.f * far(0), hit.y - far(1), -sin(b.open) * o.r - o.scale * reachOf(o.deep, b.open)];
}

/** How large a swing can be in the time between two of its hits: 1 = a whole one. */
const sizeIn = (gap: number) => clamp(gap * 0.95, 0.1, 1);

/** How well it reaches the ball at its hits (metres, 0 = well): so far its wrists are from the handle; and so deep its hands and arms are in its face or its chest. */
export function shortBy(toy: Toy): [wrists: number, arms: number] {
  let [wrists, arms] = [0, 0];
  for (const h of toy.hits) {
    const b = holding(toy, h.t);
    const { chest } = b;
    const face = onBone(chest, 0, RIG.neck + RIG.head);
    for (const [i, k] of (["foreL", "foreR"] as const).entries()) {
      const hand = onBone(b.bat, 0, BAT.hands[i]);
      wrists = max(wrists, hypot(...sub(onBone(b[k], 0, RIG.arm[1]), hand)) - RIG.wrist);
      arms = max(arms, 0.36 - hypot(...sub(hand, face)));
      for (const y of [0, 0.1, 0.19]) {
        const p = onBone(b[k], 0, y);
        const q = sub(p, chest.at);
        const up = dot(q, chest.y);
        arms = max(arms, 0.31 - hypot(...sub(p, face)), up > 0 && up < 0.35 ? 0.25 - hypot(dot(q, chest.x), dot(q, chest.z) / 0.84) : 0);
      }
    }
  }
  return [wrists, arms];
}

/** From a to b; the body goes another part of the way. */
const mix = (a: Key, b: Key, k: number, body = k): Key => {
  const o = {} as Key;
  for (const c of CH) o[c] = lerp(a[c], b[c], BODY.has(c) ? body : k);
  return o;
};

/** The whole movement of a figure, worked out once. */
export function makeToy(spec: ToySpec): Toy {
  const hits = [...spec.hits].sort((a, b) => a.t - b.t);
  const f = spec.f ?? (hits.length ? sideOf(hits[0]) : 1);
  const at: V3 = spec.feet ?? (hits.length ? feetFor(hits[0], { ...spec, f }) : [0, 0, -0.5]);
  const knots: Knot[] = [];
  /** Whole turns the bat has made by now. */
  let around = 0;
  const ready = (t: number) => knots.push({ t, k: { ...READY, turn: READY.turn + around } });
  const shots = hits.map((h) => {
    const a = angleOf(h, f);
    const b = blade(a, spec.deep);
    const [gx, , hx, hy, chest, hips, lean, side, elbowL, elbowR] = row(b.low ? HIT_LOW : HIT_HIGH, a);
    // From the ball back to the hands: exact, whatever the table says about the first hit.
    const s = spec.scale;
    const o: V3 = [((h.x - at[0]) * f - b.N[0] * spec.r) / s, (h.y - at[1] - b.N[1] * spec.r) / s, (-at[2] - b.N[2] * spec.r) / s];
    const g = add(add(o, b.N, -BAT.face), b.d, -LONG);
    const k: Key = { turn: b.turn, slant: b.slant, roll: b.roll, gx: g[0], gy: g[1], gz: g[2], hx: hx + clamp(0.5 * (g[0] - gx), -SWAY, SWAY), hy, hz: 0, chest, hips, lean, side, elbowL, elbowR, rest: 0 };
    const back: Key = b.low
      ? { ...k, ...BACK_LOW, turn: (-222 + clamp(a, -30, 120) * 0.75) * RAD, gy: 0.93 - 0.0012 * clamp(a, 0, 90) }
      : { ...k, ...BACK_HIGH, turn: (112 + (a + 90) * 0.5) * RAD };
    const over: Key = b.low ? { ...k, ...OVER_LOW, turn: (62 + clamp(a, 0, 130) * 0.32) * RAD } : { ...k, ...OVER_HIGH, turn: (-62 + (a + 90) * 0.5) * RAD };
    return { h, low: b.low, k, back, over };
  });
  const turned = (k: Key): Key => ({ ...k, turn: k.turn + around });
  shots.forEach((s, i) => {
    const t = s.h.t;
    const before = shots[i - 1];
    const gap = before ? t - before.h.t : Infinity;
    const then = shots[i + 1] ? shots[i + 1].h.t - t : Infinity;
    const small = s.h.swing ?? 1;
    if (gap > AGAIN) {
      ready(t + (s.low ? lerp(-0.34, WHEN.lift, small) : WHEN.lift));
      // From above: the bat goes back, up and over, a whole turn in the end.
      if (!s.low) around -= 2 * PI;
      knots.push({ t: t + lerp(-0.15, WHEN.back, small), k: turned(mix(s.k, s.back, max(0.12, small), max(0.3, small))) });
    } else {
      // Straight from the hit before: the less time, the smaller.
      const was = knots[knots.length - 1].k.turn;
      around += Math.round((was - s.k.turn - around) / (2 * PI)) * 2 * PI;
      const size = small * sizeIn(gap);
      knots.push({ t: t - min(-WHEN.back, gap * 0.34), k: turned(mix(s.k, s.back, size, size * 0.6)) });
    }
    const last = knots[knots.length - 1];
    const hit: Knot = { t, k: turned(s.k), w: 0 };
    knots.push(hit);
    // Through the ball, but never faster than the ball flies away.
    const far = then > AGAIN ? 1 : sizeIn(then);
    const fast = clamp((0.6 * (s.h.speed ?? 6)) / (spec.scale * LONG), 0.5, 10);
    const away = then > AGAIN ? s.h.away : undefined;
    const dt = min(WHEN.follow, 0.3 * then, 0.54 * (away ?? 1));
    const whole = abs(s.over.turn - s.k.turn);
    const size = min(small * far, (fast * dt) / (1.35 * whole));
    knots.push({ t: t + dt, k: turned(mix(s.k, s.over, size, max(size, small * far * 0.8))) });
    const sign = s.low ? 1 : -1;
    hit.w = sign * min(fast, (2.4 * size * whole) / dt, (2.4 * abs(hit.k.turn - last.k.turn)) / (t - last.t));
    if (away) ready(t + away);
    else if (then > AGAIN) {
      const end = knots[knots.length - 1].k;
      knots.push({ t: t + WHEN.hold, k: { ...end, turn: end.turn - sign * 0.06 } });
      ready(t + lerp(0.8, WHEN.ready, small));
    }
  });
  if (!knots.length) ready(0);
  return { ...spec, hits, f, at, knots };
}

const slope = (knots: Knot[], c: Channel, j: number) => (j < 0 || j >= knots.length - 1 ? 0 : (knots[j + 1].k[c] - knots[j].k[c]) / (knots[j + 1].t - knots[j].t));
function tangent(knots: Knot[], c: Channel, j: number): number {
  const { w } = knots[j];
  if (c === "turn" && w != null) return w;
  const a = slope(knots, c, j - 1);
  const b = slope(knots, c, j);
  return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
}
/** One channel at a time: a curve without corners through the knots, that never swings further than they do. */
function channel(knots: Knot[], c: Channel, t: number): number {
  const n = knots.length;
  if (t <= knots[0].t) return knots[0].k[c];
  if (t >= knots[n - 1].t) return knots[n - 1].k[c];
  let i = 0;
  while (t > knots[i + 1].t) i++;
  const a = knots[i];
  const b = knots[i + 1];
  const h = b.t - a.t;
  const s = (t - a.t) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a.k[c] + (s3 - 2 * s2 + s) * h * tangent(knots, c, i) + (3 * s2 - 2 * s3) * b.k[c] + (s3 - s2) * h * tangent(knots, c, i + 1);
}
/** So much earlier than the bat (seconds) the hips, then the shoulders begin: each pulls the next one along. */
const LEAD: Partial<Record<Channel, number>> = { hips: 0.06, hx: 0.05, hy: 0.04, hz: 0.04, chest: 0.03, side: 0.02, lean: 0.02 };

/** The bat's frame from its three angles: where the blade looks is z, from the toe to the handle is y. */
function batFrame(turn: number, slant: number, roll: number): Pick<Bone, "x" | "y" | "z"> {
  const y: V3 = [-cos(slant) * cos(turn), -cos(slant) * sin(turn), -sin(slant)];
  const v: V3 = [-sin(slant) * cos(turn), -sin(slant) * sin(turn), cos(slant)];
  const z = add([-sin(turn) * cos(roll), cos(turn) * cos(roll), 0], v, sin(roll));
  return { x: cross(y, z), y, z };
}
/** Turned left and right, bent forward, leaning to the side (radians). */
function turnedBy(yaw: number, lean: number, side: number): Pick<Bone, "x" | "y" | "z"> {
  const [cy, sy, cx, sx, cz, sz] = [cos(yaw), sin(yaw), cos(lean), sin(lean), cos(side), sin(side)];
  return {
    x: [cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz],
    y: [-cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz],
    z: [sy * cx, -sx, cy * cx],
  };
}
/** A place given in the space of a bone. */
export const onBone = (b: Bone, x: number, y: number, z = 0): V3 => [0, 1, 2].map((i) => b.at[i] + b.x[i] * x + b.y[i] * y + b.z[i] * z) as V3;

/** A limb of two bones from a to c; the joint goes to the side of `pole`. */
function limb(a: V3, c: V3, [l1, l2]: readonly [number, number], pole: V3): [Bone, Bone] {
  const way = sub(c, a);
  const far = min(hypot(...way), (l1 + l2) * 0.9995);
  const d = unit(way);
  const x = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
  const p = unit(add(pole, d, -dot(pole, d)));
  const joint = add(add(a, d, x), p, Math.sqrt(max(0, l1 * l1 - x * x)));
  const one = (from: V3, to: V3): Bone => {
    const y = unit(sub(to, from));
    const z = unit(add(p, y, -dot(p, y)));
    return { at: from, x: cross(y, z), y, z };
  };
  return [one(a, joint), one(joint, c)];
}

/** Only what is asked for: this runs very often while the places are looked for. */
const keyAt = <C extends Channel>(toy: Toy, t: number, list: readonly C[]): Pick<Key, C> => {
  const k = {} as Pick<Key, C>;
  for (const c of list) k[c] = channel(toy.knots, c, t + (LEAD[c] ?? 0));
  return k;
};
/** It breathes, and now and then lifts the toe of its bat a little. */
const breath = (toy: Toy, t: number) => t * 1.9 + (toy.seed ?? 0) * 2.4;
/** The bat alone. */
export function batAt(toy: Toy, t: number, k: BatKey = keyAt(toy, t, OF_BAT)): Bone {
  const beat = breath(toy, t);
  const lift = k.rest * max(0, sin(beat * 1.5)) ** 3;
  const turn = batFrame(k.turn - 0.07 * lift, k.slant, k.roll);
  return { at: add([k.gx, k.gy + k.rest * 0.006 * sin(beat), k.gz], turn.y, -BAT.grip), ...turn };
}

/** The bat, the chest and the arms that hold it. */
function holding(toy: Toy, t: number, k: Key = keyAt(toy, t, CH)) {
  const bat = batAt(toy, t, k);
  const waist: V3 = [k.hx, k.hy + k.rest * 0.005 * sin(breath(toy, t)), k.hz];
  const chest: Bone = { at: waist, ...turnedBy(k.chest * RAD, k.lean * RAD, k.side * RAD) };
  const arm = (i: 0 | 1, deg: number): [Bone, Bone] => {
    const side = i ? -1 : 1;
    const from = onBone(chest, side * RIG.shoulder[0], RIG.shoulder[1]);
    const pole = sub(onBone(chest, side * sin(deg * RAD), -cos(deg * RAD)), chest.at);
    // The glove is closed round the handle, its wrist on the side where the arm comes from.
    const hand = onBone(bat, 0, BAT.hands[i]);
    const way = add(unit(sub(from, hand)), pole, 0.9);
    const out = add(way, bat.y, -dot(way, bat.y));
    return limb(from, add(hand, out, RIG.wrist / Math.sqrt(dot(out, out) + 0.02)), RIG.arm, pole);
  };
  const [armL, foreL] = arm(0, k.elbowL);
  const [armR, foreR] = arm(1, k.elbowR);
  return { bat, chest, armL, foreL, armR, foreR };
}

/** Where everything is at the time t. `ball`: where the ball is, smoothed a little (see lookAt); the head follows it. */
export function bonesAt(toy: Toy, t: number, ball?: { x: number; y: number } | null): Bones {
  const k = keyAt(toy, t, CH);
  const held = holding(toy, t, k);
  const { chest } = held;
  const hips: Bone = { at: chest.at, ...turnedBy(k.hips * RAD, 0, 0) };

  // The head goes after the ball, but always shows its face.
  const neck = onBone(chest, 0, RIG.neck);
  let [yaw, pitch] = [40, 6];
  if (ball) {
    const s = toy.scale;
    const x = ((ball.x - toy.at[0]) * toy.f) / s - neck[0] + 0.55;
    const y = (ball.y - toy.at[1]) / s - neck[1] - RIG.head;
    // (Right over its head there is no left or right: it stays with its own side there.)
    yaw = 8 + (46 * x) / Math.sqrt(x * x + 0.55);
    pitch = (-27 * y) / Math.sqrt(x * x + y * y + 0.9);
  }
  const head: Bone = { at: neck, ...turnedBy(yaw * RAD, pitch * RAD, k.side * 0.5 * RAD) };
  head.at = add(add(neck, chest.y, RIG.head * 0.45), head.y, RIG.head * 0.55);

  const leg = (i: 0 | 1): [Bone, Bone, Bone] => {
    const [x, z, deg] = RIG.feet[i];
    const way: V3 = [sin(deg * RAD), 0, cos(deg * RAD)];
    const shoe: Bone = { at: [x, RIG.ankle, z], x: [way[2], 0, -way[0]], y: [0, 1, 0], z: way };
    const [thigh, shin] = limb(onBone(hips, i ? -RIG.leg[0] : RIG.leg[0], RIG.leg[1]), shoe.at, RIG.shin, way);
    return [thigh, shin, shoe];
  };
  const [thighL, shinL, shoeL] = leg(0);
  const [thighR, shinR, shoeR] = leg(1);
  return { ...held, hips, head, thighL, thighR, shinL, shinR, shoeL, shoeR, stand: { at: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } };
}
/** The ball's place for the head: the mean of a few moments around t, so the head never jerks. */
export function lookAt(way: (t: number) => { x: number; y: number } | null, t: number): { x: number; y: number } | null {
  let [x, y, n] = [0, 0, 0];
  for (const [d, w] of [[-0.18, 1], [-0.09, 2], [0, 3], [0.09, 2], [0.18, 1]]) {
    const p = way(t + d);
    if (p) [x, y, n] = [x + p.x * w, y + p.y * w, n + w];
  }
  return n ? { x: x / n, y: y / n } : null;
}

/** From the figure's own space into the scene. */
export const inScene = (toy: Pick<Toy, "at" | "f" | "scale">, p: V3): V3 => [toy.at[0] + toy.f * toy.scale * p[0], toy.at[1] + toy.scale * p[1], toy.at[2] + toy.scale * p[2]];

/** The blade in the scene: the middle of its face, the way it looks, from the handle to the toe, its angle in the picture (radians) and its size. */
export interface Blade3 {
  x: number;
  y: number;
  z: number;
  n: V3;
  d: V3;
  tilt: number;
  long: number;
  wide: number;
}
export function bladeAt(toy: Toy, t: number): Blade3 {
  const b = batAt(toy, t);
  const [x, y, z] = inScene(toy, onBone(b, 0, -BAT.mid, BAT.face));
  const n: V3 = [b.z[0] * toy.f, b.z[1], b.z[2]];
  const d: V3 = [-b.y[0] * toy.f, -b.y[1], -b.y[2]];
  return { x, y, z, n, d, tilt: atan2(d[1], d[0]), long: BAT.toe * toy.scale, wide: BAT.half * 2 * toy.scale };
}

/** How much room there is between the ball and the blade now: 0 = they touch, less = one is inside the other. */
export function ballGap(toy: Toy, t: number, ball: { x: number; y: number }, r = toy.r): number {
  const b = batAt(toy, t);
  const s = toy.scale;
  const p = sub([((ball.x - toy.at[0]) * toy.f) / s, (ball.y - toy.at[1]) / s, -toy.at[2] / s], b.at);
  const out = (v: number, lo: number, hi: number) => max(0, lo - v, v - hi);
  return hypot(out(dot(p, b.x), -BAT.half, BAT.half), out(dot(p, b.y), -BAT.toe, 0), out(dot(p, b.z), -BAT.back, BAT.face)) * s - r;
}

export interface Box {
  left: number;
  right: number;
  low: number;
  high: number;
}
/** What a figure needs: `body` with its stand never moves out of that box; `swing` is where its bat and arms are at some time; `front` is the part of it that comes as near to the viewer as the ball flies. */
export interface ToyRoom {
  body: Box;
  swing: Box;
  front: Box | null;
}
const nothing = (): Box => ({ left: Infinity, right: -Infinity, low: Infinity, high: -Infinity });
const grow = (b: Box, p: V3, r: number) => {
  b.left = min(b.left, p[0] - r);
  b.right = max(b.right, p[0] + r);
  b.low = min(b.low, p[1] - r);
  b.high = max(b.high, p[1] + r);
};
export const bodyBox = (at: readonly number[], scale: number, more?: { side: number; high: number }): Box => {
  const [x, y] = [max(RIG.stand.x, more?.side ?? 0) * scale, max(RIG.high, more?.high ?? 0) * scale];
  return { left: at[0] - x, right: at[0] + x, low: at[1] - RIG.stand.h * scale, high: at[1] + y };
};
/** `from`, `to`: only what it does in this time. */
export function roomOf(toy: Toy, from = -Infinity, to = Infinity): ToyRoom {
  const swing = nothing();
  const front = nothing();
  const s = toy.scale;
  // Behind this nothing is in the ball's way.
  const back = -toy.r - 0.03;
  const see = (p: V3, r: number) => {
    const q = inScene(toy, p);
    grow(swing, q, r * s);
    if (q[2] + r * s > back) grow(front, q, r * s);
  };
  const [a, b] = [max(from, toy.knots[0].t), min(to, toy.knots[toy.knots.length - 1].t)];
  for (let t = a; t <= b + 1e-6; t += 0.015) {
    const o = bonesAt(toy, t);
    for (const x of [-BAT.half, BAT.half]) for (const y of [0, -BAT.mid, -BAT.toe]) see(onBone(o.bat, x, y), 0.02);
    see(onBone(o.bat, 0, BAT.top), 0.02);
    for (const y of BAT.hands) see(onBone(o.bat, 0, y), 0.06);
    see(o.foreL.at, 0.05);
    see(o.foreR.at, 0.05);
  }
  return { body: bodyBox(toy.at, s), swing, front: front.left < front.right ? front : null };
}

/** How bright the blade is, 0..1: plain wood before its hit, then the colour of its step; it fades a little and stays softly lit. `strength`: the look's own "how strongly they light up". */
export function glowAt(toy: Pick<Toy, "hits">, t: number, strength = 1): number {
  let v = 0;
  for (const h of toy.hits) {
    const u = t - h.t;
    if (u < 0) break;
    v = max(v, 0.3 + 0.7 * (0.6 + 0.4 * (h.p ?? 0.6)) * exp(-u / 0.42));
  }
  return v * (0.45 + 0.55 * clamp(strength, 0, 1.5));
}
/** The light its newest hit throws on everything around (a Light3 of beat-steps-3d.ts without its colour); null when it is over. */
export function lightAt(toy: Toy, t: number, power: number): { x: number; y: number; z: number; power: number; reach: number } | null {
  const h = toy.hits.filter((x) => x.t <= t).pop();
  const q = h ? exp(-(t - h.t) * 3.6) * (0.4 + 0.6 * (h.p ?? 0.6)) * power : 0;
  return h && q > 0.01 ? { x: h.x + 0.55 * toy.scale * h.nx, y: h.y + 0.55 * toy.scale * h.ny, z: -0.2, power: 0.18 * q, reach: 5.5 } : null;
}

/* ------------------------------------------------------------------ */
/* One pose by its name                                                 */
/* ------------------------------------------------------------------ */

/** "wait", "look", "back" and "follow" are moments of the shot for `dir`; "hit" is the shot itself, "tap" a small quick one. */
export type PoseKind = "wait" | "look" | "back" | "hit" | "tap" | "follow";
/** Where the blade looks, for a figure that faces right. */
export const DIRS = { up: [0.12, 1], upAhead: [0.75, 0.75], upBack: [-0.55, 0.85], side: [1, 0.12], down: [0.35, -0.95] } as const;
const poses = new Map<string, Toy>();
/** A figure at its own hit, `u` seconds from it. `dir`: the way the blade looks (for a figure that faces right). The feet are at 0, the scale is 1. */
export function pose(kind: PoseKind, u: number, dir: readonly [number, number] = DIRS.upAhead): { bones: Bones; toy: Toy } {
  const key = `${kind === "tap" ? kind : "hit"}${dir}`;
  const n = hypot(...dir) || 1;
  const [nx, ny] = [dir[0] / n, dir[1] / n];
  let toy = poses.get(key);
  if (!toy) {
    const o = { scale: 1, r: 0.19, f: 1 as const };
    const hit = { t: 0, x: 0, y: 0, nx, ny, speed: 6, ...(kind === "tap" && { swing: 0.1, speed: 2 }) };
    const at = feetFor(hit, o);
    toy = makeToy({ ...o, hits: [{ ...hit, x: -at[0], y: -at[1] }] });
    if (poses.size > 200) poses.clear();
    poses.set(key, toy);
  }
  const t = kind === "wait" ? WHEN.look - 5 + u : kind === "look" ? WHEN.look + 0.3 + u : kind === "back" ? WHEN.back + u : kind === "follow" ? WHEN.follow + u : u;
  const h = toy.hits[0];
  return { toy, bones: bonesAt(toy, t, kind === "wait" ? null : { x: (h?.x ?? 0.8) + nx * 1.2, y: (h?.y ?? 1.2) + ny * 1.2 }) };
}
