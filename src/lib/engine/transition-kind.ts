/**
 * Which transition is this? Takes the small colour picture just before a shot change and the one
 * just after, builds what each kind of transition would show in between, and keeps the kind that
 * explains the reel's own frames best (and in which direction). A plain cut wins unless a
 * transition explains them clearly better.
 */
import type { TransitionType } from "./types";

export const GRID_W = 9;
export const GRID_H = 16;
const CELLS = GRID_W * GRID_H;

/** A frame reduced to GRID_W×GRID_H colour cells (RGB, 0..255, row by row). */
export type Grid = ArrayLike<number>;

export interface GridFrame {
  t: number;
  grid?: Grid;
  /** Fine detail (mean brightness step between neighbouring pixels): low in motion blur. */
  edge?: number;
}

export interface TransitionRead {
  type: TransitionType;
  /** Middle of the transition, s. */
  t: number;
  /** How long it lasts, s. */
  len: number;
  /** Share of the frames' distance from a plain cut that is left unexplained (lower: surer). */
  left: number;
}

/** Mean absolute difference per channel, 0..255. */
export function gridDistance(a: Grid, b: Grid): number {
  let d = 0;
  for (let i = 0; i < CELLS * 3; i++) d += Math.abs(a[i] - b[i]);
  return d / (CELLS * 3);
}

/** A point of a grid between its cells (x, y in cells, 0 = first cell's centre); black outside when asked. */
function sample(g: Grid, x: number, y: number, c: number, black: boolean): number {
  if (black && (x < -0.5 || y < -0.5 || x > GRID_W - 0.5 || y > GRID_H - 0.5)) return 0;
  const cx = x < 0 ? 0 : x > GRID_W - 1 ? GRID_W - 1 : x;
  const cy = y < 0 ? 0 : y > GRID_H - 1 ? GRID_H - 1 : y;
  const x0 = cx | 0;
  const y0 = cy | 0;
  const x1 = Math.min(GRID_W - 1, x0 + 1);
  const y1 = Math.min(GRID_H - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const at = (i: number, j: number) => g[(j * GRID_W + i) * 3 + c];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** One predicted in-between picture; p is how far through the transition it is. */
interface Step {
  p: number;
  g: Float32Array;
}

type Paint = (x: number, y: number, c: number) => number;
function picture(paint: Paint): Float32Array {
  const g = new Float32Array(CELLS * 3);
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) for (let c = 0; c < 3; c++) g[(y * GRID_W + x) * 3 + c] = paint(x, y, c);
  return g;
}

const P = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);
const get = (g: Grid, x: number, y: number, c: number) => g[(y * GRID_W + x) * 3 + c];
/** Share of the cell at position u..u+1 (of n) that lies before the boundary at e (in cells). */
const before = (u: number, e: number) => Math.max(0, Math.min(1, e - u));

/** Sideways and up/down movements: `dx`/`dy` is where the pictures travel to. */
const DIRS = { Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1] } as const;

function families(A: Grid, B: Grid): Map<string, Step[]> {
  const out = new Map<string, Step[]>();
  const make = (name: string, at: (p: number) => Paint, ps: number[] = P) => out.set(name, ps.map((p) => ({ p, g: picture(at(p)) })));
  make("crossfade", (p) => (x, y, c) => get(A, x, y, c) * (1 - p) + get(B, x, y, c) * p);
  // Through black or white: down from the old picture, then up to the new one.
  const through = (v: number) => (p: number) => (x: number, y: number, c: number) => {
    const a = 1 - Math.abs(p * 2 - 1);
    return get(p < 0.5 ? A : B, x, y, c) * (1 - a) + v * a;
  };
  make("fadeBlack", through(0));
  make("fadeWhite", through(255));
  for (const [dir, [dx, dy]] of Object.entries(DIRS)) {
    const horizontal = dx !== 0;
    const n = horizontal ? GRID_W : GRID_H;
    const sign = dx + dy;
    const along = (x: number, y: number) => (horizontal ? x : y);
    const moved = (g: Grid, x: number, y: number, c: number, shift: number) => sample(g, horizontal ? x - shift : x, horizontal ? y : y - shift, c, false);
    // Share of the cell the new picture has reached: it grows from the side it comes from.
    const reached = (u: number, p: number) => (sign < 0 ? 1 - before(u, n * (1 - p)) : before(u, n * p));
    // Wipe: the new picture is uncovered in place.
    make(`swipe${dir}`, (p) => (x, y, c) => {
      const k = reached(along(x, y), p);
      return get(A, x, y, c) * (1 - k) + get(B, x, y, c) * k;
    });
    // Push (and whip): both travel together.
    make(`push${dir}`, (p) => (x, y, c) => {
      const k = reached(along(x, y), p);
      const a = k < 1 ? moved(A, x, y, c, sign * p * n) : 0;
      const b = k > 0 ? moved(B, x, y, c, -sign * (1 - p) * n) : 0;
      return a * (1 - k) + b * k;
    });
    // Slide: the new picture travels in over the old one, which stays.
    make(`slide${dir}`, (p) => (x, y, c) => {
      const k = reached(along(x, y), p);
      return get(A, x, y, c) * (1 - k) + (k > 0 ? moved(B, x, y, c, -sign * (1 - p) * n) : 0) * k;
    });
  }
  const mx = (GRID_W - 1) / 2;
  const my = (GRID_H - 1) / 2;
  const turned = (g: Grid, angle: number, s: number, black: boolean) => {
    const cos = Math.cos(angle) / s;
    const sin = Math.sin(angle) / s;
    // Cells are square on a tall frame, so turning works in cell units.
    return (x: number, y: number, c: number) => sample(g, mx + (x - mx) * cos + (y - my) * sin, my - (x - mx) * sin + (y - my) * cos, c, black);
  };
  // Zoom: into the old shot and out of the new one, or the other way round.
  const zoom = (first: (k: number) => number, second: (k: number) => number) => (p: number) => (p < 0.5 ? turned(A, 0, first(p * 2), true) : turned(B, 0, second(p * 2 - 1), true));
  make("zoomIn", zoom((k) => 1 + 1.1 * k, (k) => 0.55 + 0.45 * k));
  make("zoomOut", zoom((k) => 1 - 0.45 * k, (k) => 2 - k));
  for (const way of [1, -1]) {
    make(`spin${way}`, (p) => {
      const near = 1 - Math.abs(p * 2 - 1);
      const angle = way * (p < 0.5 ? p * 2 : p * 2 - 2) * Math.PI * 0.65;
      return turned(p < 0.5 ? A : B, angle, 1 + 0.75 * near, false);
    });
  }
  return out;
}

/** The last frame at or before t that has a picture. */
function frameAt<T extends GridFrame>(frames: T[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (frames[m].t <= t) lo = m;
    else hi = m - 1;
  }
  return lo;
}

/**
 * The transition around time `t`, looking no further than `from`..`to` (the neighbouring shot
 * changes). Null: a plain cut (or nothing that can be told apart from one).
 */
export function readTransition(frames: GridFrame[], t: number, from: number, to: number, reach = 0.34): TransitionRead | null {
  const i0 = frameAt(frames, Math.max(from, t - reach));
  const i1 = frameAt(frames, Math.min(to, t + reach));
  const A = frames[i0]?.grid;
  const B = frames[i1]?.grid;
  if (!A || !B || i1 - i0 < 4 || gridDistance(A, B) < 12) return null;
  const inner = frames.slice(i0 + 1, i1).filter((f) => f.grid);
  // How far each frame is from simply being the old or the new shot.
  const plain = inner.map((f) => Math.min(gridDistance(f.grid!, A), gridDistance(f.grid!, B)));
  // A hard cut has no frames in between: every one is (nearly) the old or the new picture.
  const change = gridDistance(A, B);
  if (plain.filter((v) => v > change * 0.3).length < 2) return null;
  let best: { name: string; sum: number; fit: { p: number; d: number }[] } | null = null;
  for (const [name, steps] of families(A, B)) {
    let sum = 0;
    const fit = inner.map((f, k) => {
      let p = 0;
      let d = plain[k];
      for (const s of steps) {
        const v = gridDistance(f.grid!, s.g);
        if (v < d) {
          d = v;
          p = s.p;
        }
      }
      sum += d;
      return { p, d };
    });
    if (!best || sum < best.sum) best = { name, sum, fit };
  }
  if (!best) return null;
  // Judge the fit on the frames that are clearly in between: camera movement and shake put the
  // same small error on all the others.
  const between = plain.map((v, k) => k).filter((k) => plain[k] > Math.max(7, change * 0.25));
  const left = between.reduce((s, k) => s + best.fit[k].d, 0) / Math.max(1e-6, between.reduce((s, k) => s + plain[k], 0));
  if (!between.length || left > 0.72) return null;
  // The frames that are really in between.
  const mid = best.fit.map((f, k) => ({ ...f, k })).filter((f) => f.p > 0 && plain[f.k] > 9 && f.d < plain[f.k] * 0.75);
  if (mid.length < 2) return null;
  const first = inner[mid[0].k].t;
  const last = inner[mid[mid.length - 1].k].t;
  const half = mid.reduce((a, b) => (Math.abs(b.p - 0.5) < Math.abs(a.p - 0.5) ? b : a));
  const centre = (first + last) / 2;
  const at = Math.abs(inner[half.k].t - centre) < 0.12 ? (inner[half.k].t + centre) / 2 : centre;
  let type = best.name.replace(/-?1$/, "") as TransitionType;
  // A push blurred by its own speed is a whip.
  if (type === "pushLeft" || type === "pushRight") {
    const sharp = ((frames[i0].edge ?? 0) + (frames[i1].edge ?? 0)) / 2;
    const soft = Math.min(...mid.map((m) => inner[m.k].edge ?? sharp));
    if (sharp > 0 && soft < sharp * 0.72) type = type === "pushLeft" ? "whipLeft" : "whipRight";
  }
  const frame = (frames[i1].t - frames[i0].t) / (i1 - i0);
  return { type, t: Math.round(at * 1000) / 1000, len: Math.round((last - first + frame * 2) * 100) / 100, left };
}
