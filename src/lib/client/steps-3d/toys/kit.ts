/**
 * Pieces that several figures of figures.ts share: faces, caps, pads, gloves, shoes, and shapes one
 * can put things on. Measures in metres of the figure; front is +z; see the limits in notes.md.
 */
import * as T from "three";
import type { Clay, Paint } from "./toy";
import { RIG } from "@/lib/engine/beat-steps-toy-pose";

export type P3 = readonly [number, number, number];
const { PI, sin, cos, sqrt, abs, max, min, sign, exp } = Math;
export const TAU = PI * 2;
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, v: number) => {
  const k = min(1, max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
export const bump = (v: number, w: number) => exp(-((v / w) ** 2));
export const SIDES = [-1, 1] as const;

/** Moved, turned (around, then up and down, then tilted) and made larger. */
export const put = (at: P3, yaw = 0, pitch = 0, roll = 0, size: P3 | number = 1) =>
  new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, "YXZ")), typeof size === "number" ? new T.Vector3(size, size, size) : new T.Vector3(...size));
/** From a knee down, built standing on its ankle and then turned over. */
export const DOWN = new T.Matrix4().makeRotationZ(PI).setPosition(0, RIG.shin[1], 0);

/** A round shape: where its skin is when one looks from its middle to the side (`yaw`, 0 = front) and up (`pitch`), `k` times as far out. */
export type Shape = (yaw: number, pitch: number, k?: number) => P3;
/** An egg; `form` changes its points, so it can have a chin or a snout. */
export const egg = (r: P3, at: P3 = [0, 0, 0], form?: (p: P3, yaw: number, pitch: number) => P3): Shape => (yaw, pitch, k = 1) => {
  const p: P3 = [sin(yaw) * cos(pitch) * r[0], sin(pitch) * r[1], cos(yaw) * cos(pitch) * r[2]];
  const q = form ? form(p, yaw, pitch) : p;
  return [at[0] + q[0] * k, at[1] + q[1] * k, at[2] + q[2] * k];
};
/** Between a ball (1) and a box (near 0) in the round, and seen from the side. */
export const box = (r: P3, soft = 0.45, at: P3 = [0, 0, 0], up = soft): Shape => {
  const w = (v: number, e: number) => sign(v) * abs(v) ** e;
  return (yaw, pitch, k = 1) => [at[0] + w(sin(yaw), soft) * w(cos(pitch), up) * r[0] * k, at[1] + w(sin(pitch), up) * r[1] * k, at[2] + w(cos(yaw), soft) * w(cos(pitch), up) * r[2] * k];
};
/** The whole skin of a shape, as a surface for Clay.grid and Clay.hairs. */
export const skin = (s: Shape, low = -PI / 2, high = PI / 2) => (u: number, v: number): P3 => s(u * TAU, lerp(low, high, v));
/** Turned on a lathe: how wide it is at a height, as a smooth curve. */
export interface Turned {
  at(yaw: number, y: number, k?: number): P3;
  skin(u: number, v: number): P3;
}
export function turned(pts: readonly (readonly [number, number])[], flat = 1, form?: (p: P3, yaw: number) => P3): Turned {
  const line = new T.CatmullRomCurve3(pts.map(([r, y]) => new T.Vector3(r, y, 0)), false, "centripetal").getPoints(60);
  const wide = (y: number) => {
    let i = 0;
    while (i < line.length - 2 && y > line[i + 1].y) i++;
    const k = min(1, max(0, (y - line[i].y) / (line[i + 1].y - line[i].y || 1)));
    return max(0.0005, lerp(line[i].x, line[i + 1].x, k));
  };
  const set = (yaw: number, r: number, y: number): P3 => {
    const p: P3 = [sin(yaw) * r, y, cos(yaw) * r * flat];
    return form ? form(p, yaw) : p;
  };
  return {
    at: (yaw, y, k = 1) => set(yaw, wide(y) * k, y),
    skin: (u, v) => {
      const p = line[Math.round(v * 60)];
      return set(u * TAU, max(0.0005, p.x), p.y);
    },
  };
}

/** A patch that lies on a shape: round, `w` and `h` (radians) large, thickest in its middle. `form`: its edge, 1 = round. */
export function patch(c: Clay, s: Shape, at: readonly [number, number], size: readonly [number, number], lift: number, paint: Paint, o: { tilt?: number; seg?: number; rings?: number; form?(a: number): number; fade?: (k: number) => P3 } = {}) {
  const { tilt = 0, seg = 14, rings = 2, form, fade } = o;
  c.grid(seg, rings, (u, v) => {
    const a = u * TAU;
    const r = (1 - v) * (form?.(a) ?? 1);
    const [x, y] = [cos(a) * r * size[0], sin(a) * r * size[1]];
    return s(at[0] + (x * cos(tilt) - y * sin(tilt)) / max(0.35, cos(at[1])), at[1] + x * sin(tilt) + y * cos(tilt), 0.995 + lift * sqrt(max(0, 1 - (1 - v) ** 2)) + 0.007);
  }, paint, { round: true, exact: true, tone: fade ? (_u, v) => fade(1 - v) : undefined });
}
/** A soft red cheek, for a skin of the slot `slot`. */
export const cheek = (c: Clay, s: Shape, at: readonly [number, number], size: number, paint: Paint, much = 0.5) =>
  patch(c, s, at, [size, size * 0.85], 0.001, paint, { seg: 12, fade: (k) => { const q = (1 - smooth(0.15, 1, k)) * much; return [1, 1 - q, 1 - q * 1.05]; } });

/** Where a thing sits on a shape, looking away from it. */
export function onto(s: Shape, yaw: number, pitch: number, k = 1, roll = 0): T.Matrix4 {
  const at = s(yaw, pitch, k);
  return put(at, yaw, -pitch, roll);
}
/** A flat round button that looks to z: an eye, a light in it, a lamp. */
export const dome = (c: Clay, at: P3, size: P3, seg: number, paint: Paint) =>
  c.grid(seg, 2, (u, v) => {
    const [r, z] = [[1, 0], [0.74, 0.7], [0.0001, 1]][Math.round(v * 2)];
    return [at[0] + cos(u * TAU) * r * size[0], at[1] + sin(u * TAU) * r * size[1], at[2] + z * size[2]];
  }, paint, { round: true, exact: true });
const INKY: Paint = { c: "#17100f", gloss: 1 };
const SPARK: Paint = { c: "#fffaf2", gloss: 0.5, light: 0.35 };
/** Two round shiny eyes with a light in them. */
export function eyes(c: Clay, s: Shape, o: { yaw: number; pitch: number; w: number; h: number; paint?: Paint; lid?: Paint; k?: number }) {
  for (const side of SIDES)
    c.within(onto(s, side * o.yaw, o.pitch, o.k ?? 1), () => {
      dome(c, [0, 0, 0], [o.w, o.h, 0.015], 16, o.paint ?? INKY);
      // (The light comes from the right for both.)
      dome(c, [o.w * 0.34, o.h * 0.4, 0.0115], [o.w * 0.3, o.w * 0.3, 0.004], 8, SPARK);
      dome(c, [-o.w * 0.3, -o.h * 0.38, 0.0115], [o.w * 0.14, o.w * 0.14, 0.003], 6, SPARK);
      if (o.lid) c.bar([-1, -0.5, 0, 0.5, 1].map((k) => [k * o.w * 1.12, o.h * (1.1 - 0.5 * k * k), 0.006] as const), 0.0055, 5, 4, o.lid);
    });
}
/** A mouth, or a brow: a soft line on a shape from one side to the other. `bend` > 0 = it smiles. */
export const smile = (c: Clay, s: Shape, pitch: number, half: number, bend: number, r: number, paint: Paint, k = 1.005, yaw = 0) =>
  void c.bar(Array.from({ length: 5 }, (_, i) => { const q = (i / 4) * 2 - 1; return s(yaw + q * half, pitch + bend * q * q, k); }), r, 7, 4, paint);

/** A cricket cap of cloth. `r`: half its size; `y`: how high its edge is; `peak`: how long its peak. */
export function cap(c: Clay, r: P3, y: number, o: { cloth: Paint; under?: Paint; button: Paint; peak?: number; drop?: number }) {
  const { cloth, button, peak = 0.16, drop = 0.12 } = o;
  const [rx, ry, rz] = r;
  c.grid(24, 7, (u, v) => {
    const a = u * TAU;
    const p = max(0.001, min(1, v / 0.9) * PI * 0.53);
    // Sewn of eight pieces; the last ring goes back inside, so there is no open edge.
    const seam = (1 - 0.018 * exp(-((sin(a * 4) / 0.25) ** 2)) * sin(p)) * (v > 0.96 ? 0.9 : 1);
    const puff = 1 + 0.05 * sin(p * 1.7);
    return [-sin(a) * sin(p) * rx * seam * puff, y + cos(p) * ry * seam, cos(a) * sin(p) * rz * seam * puff];
  }, cloth, { round: true });
  c.grid(12, 6, (u, v) => {
    const a = u * 2 - 1;
    const t = v * TAU;
    const d = (0.5 - 0.5 * cos(t)) * peak * max(0, 1 - abs(a) ** 2.4) ** 0.6;
    return [sin(a) * (rx * 0.99 + d * 0.25), y - 0.016 - d * drop - (1 - cos(a)) * 0.012 - sin(t) * 0.009, cos(a) * rz * 0.97 + d];
  }, { ...cloth, c: [0.84, 0.84, 0.84] });
  c.ball([0, y + ry, 0], [0.024, 0.013, 0.024], 7, 3, button);
}

/** A glove or a paw closed round the handle. `rolls`: how deep the fingers are cut. */
export function fist(c: Clay, move: T.Matrix4, paint: Paint, o: { rolls?: number; n?: number } = {}) {
  const { rolls = 0.13, n = 3 } = o;
  const cut = (v: number) => abs(cos(v * n * PI)) ** 6 * smooth(0.02, 0.1, min(v, 1 - v));
  c.grid(12, n * 3, (u, v) => {
    const y = v * 2 - 1;
    const r = 0.06 * max(0.0001, 1 - abs(y) ** 3.2) ** 0.42 * (1 - rolls * cut(v));
    return [sin(u * TAU) * r, y * 0.058, cos(u * TAU) * r];
  }, paint, { round: true, move, exact: true, tone: (_u, v) => { const g = lerp(1, 1 - 2 * rolls, cut(v)); return [g, g, g]; } });
}

/** A cricket pad with its leg, for the shin. */
export function pad(c: Clay, paint: Paint, strap: Paint, leg: Paint, ribs = 3) {
  const len = RIG.shin[1];
  c.lathe([[0.045, -0.03], [0.064, 0.01], [0.078, len], [0.001, len + 0.05]], 10, leg, { move: DOWN });
  const rows = [0, 0.02, 0.06, 0.57, 0.605, 0.635, 0.69, 0.72, 0.75, 0.805, 0.835, 0.87, 0.95, 0.985, 1];
  const roll = (v: number) => abs(sin(((v - 0.605) / 0.23) * 2 * PI));
  c.grid(ribs * 4, rows.length - 1, (u, j) => {
    const v = rows[Math.round(j * (rows.length - 1))];
    const a = (u * 2 - 1) * 1.6;
    const top = smooth(0.8, 1, v);
    const fall = 0.2 * top * abs(u * 2 - 1) ** 2.4;
    const ends = sqrt(1 - (1 - min(1, min(v, 1 - v) / 0.06)) ** 2) * sqrt(1 - (1 - min(1, (min(u, 1 - u) * 2) / 0.12)) ** 2);
    const knee = smooth(0.59, 0.61, v) * (1 - smooth(0.83, 0.86, v));
    const rib = lerp(0.62 + 0.38 * abs(cos(u * ribs * PI)) ** 0.5, 0.66 + 0.5 * roll(v) ** 0.7, knee);
    const k = lerp(0.064, 0.092, smooth(0, 0.7, v)) + 0.03 * ends * rib - 0.026 * top;
    return [sin(a) * k, (v - fall) * len * 1.28, cos(a) * k];
  }, paint, { move: DOWN, exact: true, tone: (u, j) => {
    const v = rows[Math.round(j * (rows.length - 1))];
    const g = v < 0.59 ? lerp(0.72, 1, abs(cos(u * ribs * PI)) ** 0.6) : v < 0.84 ? lerp(0.74, 1, roll(v) ** 0.6) : 1;
    return [g, g, g];
  } });
  c.grid(10, 3, (u, v) => { const a = v * TAU; const r = 0.083 - cos(a) * 0.009; return [sin(u * TAU) * r, len * 0.72 - sin(a) * 0.014, cos(u * TAU) * r]; }, strap, { round: true, move: DOWN });
}

/** A shoe, a boot or a paw: half as wide, as high, as long. Its bottom is flat and lies on the stand. */
export function shoe(c: Clay, paint: Paint, o: { w?: number; h?: number; l?: number; sole?: Paint; toe?: Paint; seg?: number } = {}) {
  const { w = 0.078, h = 0.085, l = 0.13, sole, toe, seg = 12 } = o;
  const low = sole ? 0.016 : 0;
  c.grid(seg, 6, (u, v) => {
    const b = v * PI;
    const y = -cos(b);
    const z = cos(u * TAU) * sin(b);
    // Higher at the heel than at the toes.
    return [sin(u * TAU) * sin(b) * w * (1 + 0.1 * z), -0.0985 + low + 0.25 * h + h * (y < -0.25 ? -0.25 - (y + 0.25) * 0.04 : y) * (y > 0 ? 1 - 0.22 * z : 1), 0.045 + z * l];
  }, paint, { round: true });
  if (sole) c.grid(seg, 3, (u, v) => {
    const k = [0.94, 1.06, 1.05, 0.9][Math.round(v * 3)];
    const y = [-0.0995, -0.095, -0.076, -0.07][Math.round(v * 3)];
    const z = cos(u * TAU);
    return [sin(u * TAU) * w * k * (1 + 0.1 * z), y, 0.045 + z * l * k];
  }, sole, { round: true, exact: true });
  if (toe) c.grid(8, 4, (u, v) => {
    const a = (u * 2 - 1) * 1.1;
    const b = lerp(0.25, 0.72, v) * PI * 0.72 + 0.35;
    return [sin(a) * sin(b) * w * 1.05, -0.0985 + low + 0.25 * h - cos(b) * h * 0.8, 0.047 + cos(a) * sin(b) * l * 1.03];
  }, toe);
}

/** A leaf, an ear, a feather: flat, pointed or round, a little hollow. Its root is at 0, it goes up y and looks to z. */
export function leaf(c: Clay, w: number, h: number, paint: Paint, o: { thick?: number; seg?: number; rows?: number; tip?: number; hollow?: number; form?(v: number): number } = {}) {
  const { thick = 0.02, seg = 12, rows = 7, tip = 0.5, hollow = 0, form } = o;
  c.grid(seg, rows, (u, v) => {
    const a = u * TAU;
    const r = form ? form(v) : sin(PI * min(1, (v * 0.9 + 0.1) ** 1)) ** tip;
    const z = cos(a);
    return [sin(a) * w * r, v * h, z * thick * r ** 0.7 - (z > 0 ? hollow * z * r * 2 : 0)];
  }, paint, { round: true });
}
/** A tail, a horn, a ribbon's knot: a round thing along a line, as thick as `r` says (0 = its root, 1 = its tip). */
export function tube(c: Clay, line: readonly P3[], r: (k: number) => number, rows: number, sides: number, paint: Paint, tone?: (u: number, v: number) => P3) {
  const way = new T.CatmullRomCurve3(line.map((p) => new T.Vector3(...p)), false, "centripetal");
  const f = way.computeFrenetFrames(rows, false);
  const skinOf = (u: number, v: number): P3 => {
    const i = Math.round(v * rows);
    const p = way.getPointAt(i / rows);
    const [s, k] = [sin(u * TAU) * r(i / rows), cos(u * TAU) * r(i / rows)];
    const [a, b] = [f.normals[i], f.binormals[i]];
    return [p.x + a.x * k + b.x * s, p.y + a.y * k + b.y * s, p.z + a.z * k + b.z * s];
  };
  c.grid(sides, rows, skinOf, paint, { round: true, exact: true, tone });
}
/** A cuff, a belt, a stripe: a round edge that goes round a turned thing. */
export const belt = (c: Clay, s: Turned, y: number, r: number, paint: Paint, seg = 20, sides = 3, k = 1.01) =>
  void c.grid(seg, sides, (u, v) => { const a = v * TAU; const p = s.at(u * TAU, y); const q = k - (cos(a) * r) / max(0.02, Math.hypot(...s.at(PI / 2, y).filter((_, i) => i !== 1))); return [p[0] * q, y - sin(a) * r, p[2] * q]; }, paint, { round: true, exact: true });
/** A ring of the same thing round a shape. */
export const around = (n: number, f: (a: number, i: number) => void, from = 0) => { for (let i = 0; i < n; i++) f(from + (i / n) * TAU, i); };
