/**
 * The "Up & down" way of a "Beat Steps" reel: the ball strikes a step, flies up against the underside of
 * one above it, comes down on the next, and goes off the side of a third. Every strike is on its beat.
 * ("Tile" here means any step: all that counts is its shape, see Solid.)
 *
 * Between two beats it flies freely under ONE gravity for the whole reel, so nothing looks pulled along.
 * Where it must be at the next beat decides how it leaves this one, and a tile stands the way a mirror
 * does between the two ways. Of many tries the ones are kept where the ball goes through no tile and no
 * tile covers another; when every way is blocked it goes some beats back and tries others. The number of
 * tries is limited by counting, never by the clock, so a reel is the same on every phone. Pure.
 */
import { onLeg, rnd, type Leg, type Rail } from "./beat-steps-path";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Side of a square tile (fast notes have smaller ones), and how thick it is. */
export const TILE = 0.68;
const TILE_MIN = 0.5;
export const TILE_H = 0.13;
/** Without a beat for longer than this (seconds) it rides on curved rails. */
const RIDE = 1.3;
/** Ways that are followed at the same time, and how many ways on are tried from each. */
const KEEP = 7;
const TRIES = 24;
/** Ways over a long time without a beat: few of them are free, so more are tried. */
const RIDES = 80;
/** For a short gap (see ThrowInput.ride) this many are enough from each of some places, when one of them fits at all. */
const MOMENTS = 20;
/** A whole way is planned again when the ball still goes into a tile, or hardly goes up: with a smaller ball, if need be. */
const SIZES = [1, 0.99, 0.86, 0.74];
/** The longest gap it can jump at all (seconds). */
export const FAR = 1.75;
/** As much of a way (at least) should be strikes from below. */
const ENOUGH = 0.18;
/** Hits that may be planned once more each time (and how many more for each hit there is). */
const SPARE = 40;
const SPARE_EACH = 1;
/** The air a ball should have between itself and a tile it doesn't hit. */
const AIR = 0.05;
/** The rods of a rail need this much more room than the ball. */
const ROD = 0.13;
/** A rail is looked at in this many places. */
const RODS = 11;
/** So often it is tried to keep a rail whole, before the ball jumps instead. */
const LOOKS = 8;
/** So much further down it goes on each time it is planned once more. */
const DEEPER = 1.2;
/** With so little of it left it isn't worth rolling on. */
const BARE = 0.72;

/** The room a step takes for the ball: a plate this thick, or something round (then it is as thick as it is wide). */
export interface Solid {
  h: number;
  round?: boolean;
  /** Longer than a small tile: times as long. */
  wide?: number;
}
/** How wide a light tube is at most between tiles. */
export const TUBE = 0.56;

/** A tile: its middle, the way its struck face looks (nx, ny), and its side. */
export interface Tile extends Solid {
  x: number;
  y: number;
  nx: number;
  ny: number;
  len: number;
}

export interface Throw {
  /** One for every hit. */
  tiles: Tile[];
  /** The ball's middle at every hit. */
  spots: { x: number; y: number }[];
  /** From the first hit to the last. */
  legs: Leg[];
  rails: Rail[];
  /** The ball's radius: smaller than asked for where fast notes leave no room. */
  r: number;
  /** How much is in its way when it leaves the last tile. */
  boxed: number;
  /** How far the ball goes into a tile at the worst place. */
  deep: number;
  /** Which of the SIZES it is. */
  size: number;
}

export interface ThrowInput {
  /** When it strikes, in the reel's seconds. */
  at: number[];
  seed: number;
  /** Half the width of the picture, and the ball's radius. */
  half: number;
  r: number;
  /** The shape of each step. */
  solid(i: number): Solid;
  /** The way to the first hit. */
  come: Leg[];
  /** Gaps longer than this (seconds) are ridden on rails. Missing = RIDE. */
  ride?: number;
  /** Strikes it flies to all the same, however long the gap before them is (see LayoutInput.jump). */
  jump?: readonly number[];
  /** The size (see SIZES) that was best for this reel before: no other one is tried. */
  size?: number;
  /** How the ball leaves the last tile, as far as it is known. */
  leave(x: number): { vx: number; vy: number };
}

/** A free flight. */
export interface Fly {
  from: number;
  to: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** A gravity of its own. */
  g?: number;
}
/** A piece of a circle the ball rolls along. */
export interface Arc {
  from: number;
  to: number;
  cx: number;
  cy: number;
  radius: number;
  /** The way it goes at its start (radians), and how far it turns. */
  a0: number;
  turn: number;
  /** Speed at both ends. */
  v0: number;
  v1: number;
  length: number;
}
/** One way up to a hit: where the ball is, how fast it comes, and everything before. */
interface State {
  x: number;
  y: number;
  vx: number;
  vy: number;
  score: number;
  /** How much ball and tiles are in each other's way until here. */
  bad: number;
  /** From where the last tile was struck: 1 = from above, -1 = from below, 0 = from a side. */
  kind: number;
  /** Strikes since the last one from below. */
  wait: number;
  prev: State | null;
  tile: Tile | null;
  flies: Fly[];
  arcs: Arc[];
  /** Places on the way from the hit before: x, y, how much more room it needs there. */
  pts: number[];
  /** Where the rods of its rails lie: x, y. (Only when it also rolls for a moment, see ThrowInput.ride.) */
  rods?: number[];
  /** Which of them, here and on the way before, are gone: the ball comes past. */
  holes?: Map<State, Set<number>>;
  /** Of which gap the rails are, and the gap whose rail has hardly anything left now. */
  gap?: number;
  lost?: number;
  /** All of it lies between these. */
  top: number;
  low: number;
  left: number;
  right: number;
}

/** A tile, and how little it looks like a mirror there. */
interface Turned {
  tile: Tile;
  cost: number;
}

/** From where a tile is struck: 1 = from above, -1 = from below, 0 = from a side. */
export const faceOf = (ny: number): 1 | 0 | -1 => (ny < -0.5 ? -1 : ny > 0.5 ? 1 : 0);

/** The tile that turns a ball coming with (ax, ay) so that it leaves with (bx, by). `x`, `y`: the ball's middle. */
export function mirrorTile(x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number, len: number, s: Solid): Tile {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const [nx, ny] = [(bx - ax) / l, (by - ay) / l];
  const h = s.round ? len : s.h;
  return { x: x - nx * (r + h / 2), y: y - ny * (r + h / 2), nx, ny, len, h, ...(s.round && { round: true }) };
}

/** How far a point is from a tile (less than 0 = inside). */
export function tileGap(k: Tile, x: number, y: number): number {
  const [dx, dy] = [x - k.x, y - k.y];
  if (k.round) return Math.sqrt(dx * dx + dy * dy) - k.len / 2;
  const a = Math.abs(dx * k.ny - dy * k.nx) - k.len / 2;
  const b = Math.abs(dx * k.nx + dy * k.ny) - k.h / 2;
  return a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b);
}

export const along = (a: Arc, k: number) => {
  const h = a.a0 + a.turn * k;
  const q = Math.sign(a.turn);
  return { x: a.cx + q * Math.sin(h) * a.radius, y: a.cy - q * Math.cos(h) * a.radius, hx: Math.cos(h), hy: Math.sin(h) };
};

export function railOf(a: Arc): Rail {
  const T = a.to - a.from;
  const gain = (a.v1 - a.v0) / (2 * T);
  return {
    from: a.from,
    to: a.to,
    length: a.length,
    at: (k) => along(a, clamp(k, 0, 1)),
    k(t) {
      const s = clamp(t - a.from, 0, T);
      return clamp((a.v0 * s + gain * s * s) / a.length, 0, 1);
    },
    time(k) {
      const s = clamp(k, 0, 1) * a.length;
      return a.from + (Math.abs(gain) < 1e-4 ? s / a.v0 : (-a.v0 + Math.sqrt(Math.max(0, a.v0 * a.v0 + 4 * gain * s))) / (2 * gain));
    },
    // The ball is pressed outwards: the rods run outside its turn.
    parts: [{ a: 0, b: 1, side: a.turn > 0 ? 1 : -1 }],
  };
}

/** Where a free flight is at a time. */
export const onFly = (f: Fly, t: number, G: number): [number, number] => {
  const s = t - f.from;
  return [f.x + f.vx * s, f.y + f.vy * s - ((f.g ?? G) * s * s) / 2];
};

export interface RideInput {
  /** The ball where it starts, when, and for how long. */
  x: number;
  y: number;
  from: number;
  T: number;
  G: number;
  half: number;
  /** The next random number. */
  ran(): number;
  /** Can it leave like this? */
  off(vx: number, vy: number): boolean;
  /** It is struck away further and longer before it comes onto the rail: somebody stands there and needs room. */
  shot?: boolean;
  /** About so many seconds for one rail and the jump after it (0.95). With the usual number of rails it never ends on the beat in some tempos. */
  each?: number;
}
/** A long time without a beat: falls, curved rails and little jumps, the last one just in time. */
export function rideOn(o: RideInput): { flies: Fly[]; arcs: Arc[] } | null {
  const { from, T, G, half, ran } = o;
  // For a moment only (see ThrowInput.ride): off at once, one small bend, and off again.
  const short = T <= RIDE;
  const rails = Math.max(1, Math.round((T - 0.35) / (o.each ?? 0.95)));
  const out = ran() < 0.5 ? 1 : -1;
  const [a, b, c, d] = [ran(), ran(), ran(), ran()];
  /** Which way each rail turns when there is room on both sides. */
  const ways = ran();
  const off: Fly = o.shot
    ? { from, to: from + (short ? 0.24 + 0.12 * a : 0.36 + 0.16 * a), x: o.x, y: o.y, vx: out * (1.8 + 2.6 * b), vy: 0.5 + 3.5 * c }
    : { from, to: short ? from + 0.14 + 0.1 * a : from + 0.36 + 0.12 * a, x: o.x, y: o.y, vx: out * (1.3 + 1.6 * b), vy: 0.2 + 1.3 * c };
  if (!o.off(off.vx, off.vy)) return null;
  /** Where and how it comes onto a rail. */
  const caught = (f: Fly, i: number) => {
    const [x, y] = onFly(f, f.to, G);
    const vy = f.vy - G * (f.to - f.from);
    const a0 = Math.atan2(vy, f.vx);
    // It is caught along the way it falls, and sent to the side where there is room.
    const ahead = Math.sign(f.vx);
    const on = x * ahead < (Math.floor(ways * 2 ** (i + 1)) % 2 ? 0.1 : -0.35) * half ? ahead : -ahead;
    const turn = (on > 0 ? 0.02 : -Math.PI - 0.02) - a0;
    return { x, y, a0, v0: Math.hypot(f.vx, vy), turn, wide: Math.abs(turn) > 1.9 ? 0.74 : short ? 1 : 1.25 };
  };
  const first = caught(off, 0);
  const leap = short ? (o.shot ? 0.26 : 0.22) : 0.36;
  const fast = (v0: number, k: number) => Math.max(0.9, (v0 + 2.1 + 0.7 * d) / k - v0);
  const go = (k: number) => {
    const [flies, arcs]: [Fly[], Arc[]] = [[], []];
    let f = off;
    for (let i = 0; i < rails; i++) {
      flies.push(f);
      const { x, y, a0, v0, turn, wide } = i ? caught(f, i) : first;
      const q = Math.sign(turn);
      const radius = wide * (0.75 + 0.25 * k);
      const length = radius * Math.abs(turn);
      const v1 = fast(v0, k);
      const arc: Arc = { from: f.to, to: f.to + (2 * length) / (v0 + v1), cx: x - q * Math.sin(a0) * radius, cy: y + q * Math.cos(a0) * radius, radius, a0, turn, v0, v1, length };
      arcs.push(arc);
      const e = along(arc, 1);
      f = { from: arc.to, to: arc.to + leap * k, x: e.x, y: e.y, vx: e.hx * v1, vy: e.hy * v1 };
    }
    flies.push(f);
    return { flies, arcs };
  };
  /** When it is there. (With one rail this needs only how long that is.) */
  const there = (k: number): number => {
    if (rails > 1) return last(go(k).flies).to;
    const length = first.wide * (0.75 + 0.25 * k) * Math.abs(first.turn);
    return off.to + (2 * length) / (first.v0 + fast(first.v0, k)) + leap * k;
  };
  // Slower or faster as a whole, until it is there on the beat.
  let [lo, hi] = [0.6, 1.9];
  if (short && first.wide * (0.75 + 0.25 * lo) * Math.abs(first.turn) < 0.6) return null;
  const [late, soon] = [there(hi), there(lo)];
  if (late < from + T || soon > from + T) return null;
  let [under, over] = [soon - from - T, late - from - T];
  for (let i = 0; i < (short ? 5 : 16); i++) {
    // (Many short ones are tried: straight to where it should be, with a little to spare for the next look.)
    const k = short ? clamp(lo - (under * (hi - lo)) / (over - under || 1), lo, hi) : (lo + hi) / 2;
    const to = there(k);
    if (to < from + T) [lo, under, over] = [k, to - from - T, over / 2];
    else [hi, over, under] = [k, to - from - T, under / 2];
  }
  const g = go(hi);
  const f = last(g.flies);
  f.to = from + T;
  return f.to - f.from > (short ? 0.12 : 0.18) ? g : null;
}

/** The reel's gravity (units/s²): less in a slow song, so that the ball still gets up to a tile above in time. */
export function gravityOf(at: number[], ride = RIDE): number {
  const gaps = at.slice(1).map((t, i) => t - at[i]).filter((g) => g > 0.3 && g < ride).sort((a, b) => a - b);
  const mid = gaps[gaps.length >> 1] ?? 0.5;
  return mid > 0.8 ? 3.9 / (mid * mid) : clamp(5.2 / (mid * mid), 7.5, 14);
}

const kept = new Map<string, Throw>();

export function throwBall(o: ThrowInput): Throw {
  const last = o.come[o.come.length - 1];
  const out = o.leave(1);
  const key = [o.seed, o.half, o.r, last?.x0, last?.y0, last?.x1, last?.y1, last?.from, out.vx, out.vy, o.ride ?? RIDE, o.size, (o.jump ?? []).join("/"), ...o.at.map((t, i) => `${t}/${o.solid(i).round ? "o" : o.solid(i).h}/${o.solid(i).wide ?? 1}`)].join();
  let made = kept.get(key);
  if (!made) {
    // (Sliders for light and colour change nothing here: no need to work it out again.)
    if (kept.size > 11) kept.delete(kept.keys().next().value!);
    // A ball must fit between one fast note and the next.
    let quick = 9;
    for (let i = 4; i < o.at.length; i++) quick = Math.min(quick, (o.at[i] - o.at[i - 4]) / 4);
    const most = Math.min(o.r, Math.max(0.17, 2.45 * quick));
    /** What is wrong with a way: into a tile is worst, then no room to leave at the end, then too little up. (A rail never leads up to a tile: where it also rolls for a moment only, that is no fault.) */
    const fault = (k: Throw) => {
      const under = k.tiles.filter((x) => faceOf(x.ny) < 0).length / Math.max(1, k.tiles.length);
      return (k.deep > 0.06 ? 1 + k.deep : 0) + (k.boxed > 0.02 ? 0.2 + Math.min(0.5, k.boxed) : 0) + (!o.ride && k.tiles.length > 6 ? Math.max(0, ENOUGH - under) : 0);
    };
    for (let i = o.size ?? 0; i < SIZES.length && (!made || (o.size == null && fault(made) > 0)); i++) {
      const one = { ...work({ ...o, r: most * SIZES[i], seed: (o.seed + i * 7919) | 0 }), size: i };
      if (!made || fault(one) < fault(made)) made = one;
    }
    kept.set(key, made!);
  }
  return made!;
}

function work({ at, seed, half, r, solid, come, leave, ride: limit = RIDE, jump = [] }: ThrowInput): Omit<Throw, "size"> {
  const count = at.length;
  if (!count) return { tiles: [], spots: [], legs: [], rails: [], r, boxed: 0, deep: 0 };
  const G = gravityOf(at, limit);
  const lane = Math.max(0.5, half - 0.75);
  const moments = limit < RIDE;
  let n = 0;
  const ran = () => rnd(seed, 501, n++);

  const place = (f: Fly, t: number) => onFly(f, t, G);
  const gap = (i: number) => (i >= 0 && i + 1 < count ? at[i + 1] - at[i] : 9);
  const size = at.map((_, i) => lerp(TILE_MIN, TILE, clamp((Math.min(gap(i - 1), gap(i)) - 0.14) / 0.16, 0, 1)) * (solid(i).round ? TUBE / TILE : (solid(i).wide ?? 1)));

  // How far down it should be at each hit: further in fast parts, where many tiles need room.
  const line = [0];
  for (let i = 1; i < count; i++) {
    const [a, b] = [Math.max(0, i - 3), Math.min(count - 1, i + 3)];
    const rate = (b - a) / Math.max(0.2, at[b] - at[a]);
    const T = gap(i - 1);
    line.push(line[i - 1] - T * (T > limit ? 1.5 : 0.5 + 0.27 * Math.min(8, rate)));
  }
  const begin = come.length ? onLeg(last(come), at[0]) : { x: 0, y: 0, vx: 1, vy: -6 };
  const side = begin.x < 0 ? -1 : 1;
  /** The way as a whole winds from side to side, so it never comes back over itself. */
  const middle = (y: number) => lane * 0.5 * Math.sin(((begin.y - y) / 5.4) * Math.PI * 2 + side);

  const trace = (flies: Fly[], arcs: Arc[]): number[] => {
    const v: number[] = [];
    flies.forEach((f, k) => {
      const m = Math.max(3, Math.ceil((f.to - f.from) / 0.03));
      for (let q = k ? 0 : 1; q <= m; q++) {
        const [x, y] = place(f, f.from + ((f.to - f.from) * q) / m);
        v.push(x, y, 0);
      }
      const a = arcs[k];
      if (a)
        for (let q = 0; q <= 10; q++) {
          const p = along(a, q / 10);
          v.push(p.x, p.y, ROD);
        }
    });
    return v;
  };
  const bounds = (s: State) => {
    s.top = s.right = -Infinity;
    s.low = s.left = Infinity;
    for (let i = 0; i < s.pts.length; i += 3) {
      const [x, y] = [s.pts[i], s.pts[i + 1]];
      if (y > s.top) s.top = y;
      if (y < s.low) s.low = y;
      if (x > s.right) s.right = x;
      if (x < s.left) s.left = x;
    }
  };

  const far = TILE * 0.55 + r + 0.2;
  /** How much a way goes through a tile. Where it strikes it itself (`near` points at the start, or before the end) only going in counts. */
  const through = (k: Tile, pts: number[], near: number): number => {
    let bad = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const dy = pts[i + 1] - k.y;
      if (dy > far || dy < -far) continue;
      const dx = pts[i] - k.x;
      if (dx > far || dx < -far) continue;
      const d = tileGap(k, pts[i], pts[i + 1]) - r - pts[i + 2];
      if (d < -0.02) bad -= d;
      else if (d < AIR && !(near < 0 ? i >= pts.length + near * 3 : i < near * 3)) bad += (AIR - d) * 0.3;
    }
    return bad;
  };
  /** How much the tile of `s` and the way on from it are in the way of everything before, and the other way round. */
  const near = (k: Tile, s: { top: number; low: number; left: number; right: number }) => k.y - far < s.top && k.y + far > s.low && k.x - far < s.right && k.x + far > s.left;
  const clash = (s: State, tile: Tile, c: { pts: number[]; top: number; low: number; left: number; right: number }): number => {
    const { pts, top } = c;
    let bad = through(tile, pts, 4);
    for (let i = 0; i < pts.length; i += 3) bad += Math.max(0, Math.abs(pts[i]) - (half - r - 0.05));
    for (let q: State | null = s, first = true; q; q = q.prev, first = false) {
      // (Hopeless already: how much more doesn't matter.)
      if (bad > 1) break;
      if (near(tile, q)) bad += through(tile, q.pts, first ? -4 : 0);
      const k = q.tile;
      if (!k) continue;
      if (Math.abs(k.y - tile.y) < 1) {
        const same = Math.abs(k.nx * tile.nx + k.ny * tile.ny);
        bad += Math.max(0, ((k.len + tile.len) / 2) * (1.15 - 0.21 * same) - Math.hypot(k.x - tile.x, k.y - tile.y));
      }
      if (near(k, c)) bad += through(k, pts, 0);
      if (k.y > Math.max(top, tile.y) + 7) break;
    }
    return bad;
  };
  const rodsOf = (arcs: Arc[]): number[] => {
    const out: number[] = [];
    for (const a of arcs)
      for (let q = 0; q < RODS; q++) {
        const p = along(a, q / (RODS - 1));
        out.push(p.x + Math.sign(a.turn) * p.hy * r, p.y - Math.sign(a.turn) * p.hx * r);
      }
    return out;
  };
  /** How many of these rods would be gone (see openRail), because the ball comes past them here. */
  const gone = (rods: number[], by: State): number[] => {
    const out: number[] = [];
    const { pts } = by;
    const wide = r + 0.5;
    for (let i = 0; i < rods.length; i += 2) {
      if (rods[i] < by.left - r || rods[i] > by.right + r || rods[i + 1] < by.low - r || rods[i + 1] > by.top + r) continue;
      for (let k = 0; k + 3 < pts.length; k += 3) {
        // (How near it comes between two of its points.)
        const [x, y] = [rods[i] - pts[k], rods[i + 1] - pts[k + 1]];
        if (x > wide || x < -wide || y > wide || y < -wide) continue;
        const [wx, wy] = [pts[k + 3] - pts[k], pts[k + 4] - pts[k + 1]];
        const q = clamp((x * wx + y * wy) / (wx * wx + wy * wy || 1), 0, 1);
        if ((x - q * wx) ** 2 + (y - q * wy) ** 2 < (r * 0.84) ** 2) {
          out.push(i);
          break;
        }
      }
    }
    return out;
  };
  /** How much of a rail is there to be seen then: a gap is a little wider, and tiny pieces are left out (see openRail). */
  const drawn = (holes: Set<number> | undefined, k: number, length: number): number => {
    if (!holes) return 1;
    let [all, run] = [0, 0];
    for (let q = 0; q <= RODS; q++) {
      const i = k * RODS + q;
      if (q < RODS && ![i - 1, i, i + 1].some((v) => v >= k * RODS && v < (k + 1) * RODS && holes.has(v * 2))) run++;
      else {
        const part = (run - 0.8) / (RODS - 1);
        if (length * part >= 0.25) all += part;
        run = 0;
      }
    }
    return Math.min(1, all);
  };
  /** How much of its rails and of the ones before is gone with this way on: 1 = a whole rail. */
  const cuts = (s: State, c: State): number => {
    let holes = s.holes;
    let cut = 0;
    const hit = (of: State, by: State) => {
      if (!of.rods?.length) return;
      const more = gone(of.rods, by);
      if (!more.length) return;
      const was = holes?.get(of);
      if (was && more.every((i) => was.has(i))) return;
      const now = new Set([...(was ?? []), ...more]);
      if (holes === s.holes) holes = new Map(s.holes);
      holes!.set(of, now);
      of.arcs.forEach((arc, k) => {
        const [a, b] = [drawn(was, k, arc.length), drawn(now, k, arc.length)];
        cut += a - b;
        if (a > BARE && b <= BARE) c.lost = of.gap;
      });
    };
    for (let q: State | null = s; q; q = q.prev) {
      if (q.low > c.top + 2 * r || q.top < c.low - 2 * r || q.left > c.right + 2 * r || q.right < c.left - 2 * r) continue;
      hit(q, c);
      hit(c, q);
      if (q.tile && q.tile.y > c.top + 7) break;
    }
    c.holes = holes;
    return cut;
  };
  /** Does the ball really go into a tile with this last stretch, and not only past it with too little air? */
  const enters = (c: State): boolean => {
    for (let q: State | null = c; q?.tile; q = q.prev) {
      for (const [k, { pts }] of [[q.tile, c], [c.tile!, q.prev!]] as const)
        for (let i = 0; i < pts.length; i += 3) if (tileGap(k, pts[i], pts[i + 1]) < r - 0.05) return true;
      if (q.tile.y > c.top + 7) break;
    }
    return false;
  };
  /** The next tile will stand about where the ball is flying to: is there still room for it? */
  const crowded = (c: State, next: Solid): number => {
    const v = Math.hypot(c.vx, c.vy) || 1;
    const k = mirrorTile(c.x, c.y, c.vx / v, c.vy / v, 0, 0, r, TILE_MIN, next);
    let bad = through(k, c.pts, -5);
    for (let q: State | null = c; q; q = q.prev) {
      if (q !== c && near(k, q)) bad += through(k, q.pts, 0);
      const o = q.tile;
      if (!o) continue;
      if (Math.hypot(o.x - k.x, o.y - k.y) < TILE * 0.9) bad += 0.15;
      if (o.y > k.y + 7) break;
    }
    return bad;
  };
  /** Seen from above, tiles next to each other would cover each other: they like some room. */
  const close = (s: State, tile: Tile): number => {
    const want = (1.25 * tile.len) / TILE;
    let cost = 0;
    for (let q: State | null = s, m = 0; q && m < 14; q = q.prev, m++)
      if (q.tile) cost += Math.max(0, want - Math.hypot(q.tile.x - tile.x, (q.tile.y - tile.y) * 0.9));
    return cost;
  };

  /** The tile for leaving with (vx, vy), and how good that looks; null when the ball would only brush it. */
  const turned = (s: State, vx: number, vy: number, i: number): Turned | null => {
    if (Math.hypot(vx - s.vx, vy - s.vy) < 0.6) return null;
    const tile = mirrorTile(s.x, s.y, s.vx, s.vy, vx, vy, r, size[i], solid(i));
    const [a, b] = [Math.hypot(s.vx, s.vy) || 1e-3, Math.hypot(vx, vy) || 1e-3];
    const into = -(tile.nx * s.vx + tile.ny * s.vy) / a;
    const away = (tile.nx * vx + tile.ny * vy) / b;
    if (into < 0.3 || away < 0.25) return null;
    return { tile, cost: 0.35 * Math.abs(Math.log(b / a)) + Math.max(0, 0.5 - into) + Math.max(0, 0.45 - away) };
  };

  const ride = (s: State, i: number): { flies: Fly[]; arcs: Arc[]; tile: Turned } | null => {
    let tile: Turned | null = null;
    const way = rideOn({ x: s.x, y: s.y, from: at[i], T: gap(i), G, half, ran, off: (vx, vy) => !!(tile = turned(s, vx, vy, i)) });
    return way && { ...way, tile: tile! };
  };

  const start: State = { x: begin.x, y: begin.y, vx: begin.vx, vy: begin.vy, score: 0, bad: 0, kind: 0, wait: 0, prev: null, tile: null, flies: [], arcs: [], pts: [], top: 0, low: 0, left: 0, right: 0 };
  for (const l of come) for (let t = Math.max(l.from, at[0] - 2.5); t <= l.to; t += 0.03) {
    const p = l.rail ? l.rail.at(l.rail.k(t)) : onLeg(l, t);
    start.pts.push(p.x, p.y, l.rail ? ROD : 0);
  }
  if (!start.pts.length) start.pts.push(begin.x, begin.y, 0);
  bounds(start);

  let list: State[] = [start];
  const past: State[][] = [];
  const again = new Array<number>(count).fill(0);
  let worst = 0;
  /** Gaps it jumps although it could roll. */
  const hops = new Set<number>();
  let spare = SPARE + SPARE_EACH * count;
  for (let i = 0; i + 1 < count; i++) {
    past[i] = list;
    const T = gap(i);
    const after = gap(i + 1);
    const fall = (G * T * T) / 2;
    const next: State[] = [];
    // Nothing to spare any more: to the end with fewer ways.
    const few = spare <= 0;
    for (const s of list) {
      const kids: State[] = [];
      const take = (flies: Fly[], arcs: Arc[], m = turned(s, flies[0].vx, flies[0].vy, i)) => {
        if (!m) return;
        const f = flies[flies.length - 1];
        const [x, y] = place(f, f.to);
        const vy = f.vy - G * (f.to - f.from);
        const kind = faceOf(m.tile.ny);
        const mid = (line[i] + line[i + 1]) / 2 + begin.y;
        let score = s.score - m.cost + 0.4 * ran();
        score -= 1.1 * Math.max(0, Math.abs((y + s.y) / 2 - mid) - 0.45);
        score -= 0.8 * Math.max(0, Math.abs((x + s.x) / 2 - middle(mid)) - 0.5);
        // Up, down, and now and then off a side.
        if (kind < 0) score += 3 * clamp(T / 0.28, 0.35, 1);
        else if (kind > 0) score -= s.kind > 0 ? 0.7 : 0;
        else score += s.kind === 0 ? -0.7 : 0.2;
        if (Math.abs(x - s.x) < 0.4) score -= 0.5;
        // Against an underside: only when it can get off it again in time, and never at the very end.
        if (vy > 0) score += i + 2 === count ? -8 : after > limit ? -0.4 : (G * after * after) / 2 + 0.5 * after > 3.6 ? -4 : 0.6 + Math.min(4, 0.5 * s.wait);
        score -= 2.6 * close(s, m.tile);
        kids.push({ x, y, vx: f.vx, vy, score, bad: s.bad, kind, wait: kind < 0 ? 0 : s.wait + 1, prev: s, tile: m.tile, flies, arcs, pts: [], top: 0, low: 0, left: 0, right: 0 });
      };
      if (T > limit && !jump.includes(at[i + 1]) && !hops.has(i))
        for (let k = 0; k < (T > RIDE || !kids.length || list.length < 3 ? RIDES : MOMENTS); k++) {
          const g = ride(s, i);
          if (g) take(g.flies, g.arcs, g.tile);
        }
      if (!kids.length)
        for (let k = 0; k < TRIES; k++) {
          // How much higher the next spot must be for the ball to be still rising there.
          const rise = fall + 0.3 + 0.5 * T;
          const wide = clamp(0.5 + 3.4 * T, 0.6, 2.7);
          const dx = clamp(s.x + (ran() * 2 - 1) * wide, -lane, lane) - s.x;
          const dy =
            k % 2 === 0 && rise < 3.4 && s.vy < 0
              ? Math.min(3.7, rise + ran() * 0.9)
              : s.vy > 0
                ? -(fall + 0.15 + 0.4 * T) - ran() * (0.9 + 1.6 * T)
                : lerp(-clamp(0.5 + 2.6 * T, 0.7, 3.4), Math.min(0.5, rise * 0.5), ran());
          if (Math.hypot(dx, dy) < 0.55) continue;
          take([{ from: at[i], to: at[i + 1], x: s.x, y: s.y, vx: dx / T, vy: dy / T + (G * T) / 2 }], []);
        }
      // Only the best ones are looked at closely, until three of them are free.
      kids.sort((a, b) => b.score - a.score);
      const seen: State[] = [];
      let free = 0;
      for (const c of kids) {
        c.pts = trace(c.flies, c.arcs);
        bounds(c);
        const bad = clash(s, c.tile!, c);
        c.bad += bad;
        c.score -= 60 * bad + (bad > 0.015 ? 4 : 0) + 7 * crowded(c, solid(i + 1));
        let cut = 0;
        if (moments) c.holes = s.holes;
        if (moments && bad < 0.2) {
          c.rods = rodsOf(c.arcs);
          c.gap = i;
          cut = cuts(s, c);
          // (A rail with hardly anything left is worth another look from further back.)
          c.score -= 15 * cut + (c.lost == null ? 0 : 20);
          c.bad += c.lost == null ? 0 : 0.2;
        }
        seen.push(c);
        if ((bad < 0.01 && cut < 0.1 && ++free >= 3) || (few && seen.length >= 8)) break;
      }
      seen.sort((a, b) => b.score - a.score);
      next.push(...seen.slice(0, 3));
    }
    if (!next.length) {
      // Never stuck: straight back where it came from.
      const s = list[0];
      const f: Fly = { from: at[i], to: at[i + 1], x: s.x, y: s.y, vx: -clamp(s.vx, -2, 2) * 0.6 || 0.5, vy: s.vy > 0 ? -2 : 3 };
      const [x, y] = place(f, f.to);
      const tile = mirrorTile(s.x, s.y, s.vx, s.vy, f.vx, f.vy, r, size[i], solid(i));
      const c: State = { x, y, vx: f.vx, vy: f.vy - G * T, score: s.score - 50, bad: s.bad + 1, kind: faceOf(tile.ny), wait: s.wait + 1, prev: s, tile, flies: [f], arcs: [], pts: trace([f], []), holes: s.holes, top: 0, low: 0, left: 0, right: 0 };
      bounds(c);
      next.push(c);
    }
    next.sort((a, b) => b.score - a.score);
    list = [];
    for (const c of next) {
      if (list.length >= (few ? KEEP / 2 : KEEP)) break;
      // (Two that end in the same place are one.)
      if (!list.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 0.14 && q.prev!.prev === c.prev!.prev)) list.push(c);
    }
    const now = Math.min(...list.map((c) => c.bad));
    const least = list.find((c) => c.bad === now)!;
    /** The rail there is no room for. */
    const lost = now > worst + 0.015 ? (least.lost ?? (moments && least.arcs.length && enters(least) ? i : null)) : null;
    if (lost != null && (again[i] >= LOOKS || spare <= 0) && gap(lost) <= FAR && !hops.has(lost)) {
      // The ball jumps there.
      hops.add(lost);
      list = past[lost];
      worst = Math.min(...list.map((c) => c.bad));
      i = lost - 1;
      continue;
    }
    if (now > worst + 0.015 && again[i] < 9 && spare > 0) {
      const back = Math.max(0, i - 2 - again[i]++);
      spare -= i - back;
      // (Its rails need more room than tiles alone, and below there is always some: from here on everything lies further down.)
      if (moments) for (let k = Math.max(1, i - 1); k < count; k++) line[k] -= DEEPER;
      list = past[back];
      worst = Math.min(...list.map((c) => c.bad));
      i = back - 1;
      continue;
    }
    worst = now;
  }

  /* The last tile: for the way the ball leaves it. */
  let best: { s: State; tile: Tile; score: number; box: number } | null = null;
  /** How much is in the way of a ball that goes down from here, on the best of some ways. */
  const boxed = (s: State): number => {
    let least = 9;
    for (const vx of [-4.5, -2.5, -1, 1, 2.5, 4.5])
      for (const vy of [1, 4.5]) {
        const c: State = { ...s, tile: null, pts: [] };
        for (let t = 0.06; t < 0.9; t += 0.03) c.pts.push(s.x + vx * t, s.y + vy * t - 12 * t * t, 0);
        bounds(c);
        let bad = 0;
        for (let i = 0; i < c.pts.length; i += 3) bad += Math.max(0, Math.abs(c.pts[i]) - (half - r - 0.05));
        for (let q: State | null = s; q && bad < least; q = q.prev) if (q.tile && near(q.tile, c)) bad += through(q.tile, c.pts, 0);
        least = Math.min(least, bad);
      }
    return least;
  };
  for (const s of list) {
    const v = leave(s.x);
    const tile = mirrorTile(s.x, s.y, s.vx, s.vy, v.vx, v.vy, r, size[count - 1], solid(count - 1));
    const box = boxed(s);
    const score = s.score - 60 * clash(s, tile, { pts: [s.x, s.y, 0], top: s.y, low: s.y, left: s.x, right: s.x }) - (s.vy > 0 ? 20 : 0) - 30 * box;
    if (!best || score > best.score) best = { s, tile, score, box };
  }

  const chain: State[] = [];
  for (let q: State | null = best!.s; q; q = q.prev) chain.unshift(q);
  const made: Omit<Throw, "size"> = { tiles: [...chain.slice(1).map((c) => c.tile!), best!.tile], spots: chain.map((c) => ({ x: c.x, y: c.y })), legs: [], rails: [], r, boxed: 0, deep: 0 };
  made.boxed = best!.box;
  for (const c of chain)
    for (const k of made.tiles)
      if (k.y - far < c.top && k.y + far > c.low) {
        // (Looked at more closely than while it was searched.)
        for (const f of c.flies) for (let t = f.from; t < f.to; t += 0.01) made.deep = Math.max(made.deep, r - tileGap(k, ...place(f, t)));
        for (const a of c.arcs) for (let q = 0; q <= 1; q += 0.05) made.deep = Math.max(made.deep, r - tileGap(k, along(a, q).x, along(a, q).y));
      }
  for (const c of chain)
    c.flies.forEach((f, i) => {
      const T = f.to - f.from;
      const [x1, y1] = place(f, f.to);
      const way = (q: number) => {
        const [x, y] = place(f, f.from + q * T);
        return { x, y };
      };
      made.legs.push({ from: f.from, to: f.to, x0: f.x, y0: f.y, x1, y1, peak: 0, way });
      const a = c.arcs[i];
      if (!a) return;
      const rail = railOf(a);
      const [p, q] = [rail.at(0), rail.at(1)];
      made.rails.push(rail);
      made.legs.push({ from: a.from, to: a.to, x0: p.x, y0: p.y, x1: q.x, y1: q.y, peak: 0, rail });
    });
  return made;
}

export const last = <T,>(list: T[]): T => list[list.length - 1];
