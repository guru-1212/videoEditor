/**
 * Steady a shaky video: the phone measures how the camera moved between frames (camera-motion.ts),
 * the path is smoothed, and every frame is moved by the difference (smooth path minus real path)
 * and zoomed in just enough that no empty edge shows. Slow, deliberate moves (a pan, a push-in)
 * stay; only the quick jitter goes.
 *
 * Pure: the compositor asks for the correction at a source time; tests feed made-up paths.
 */
import { NO_STEP, type CamStep } from "./camera-motion";

/** The camera path of a video, measured once and kept with the asset. */
export interface StabData {
  v: 1;
  /** Source times (s) of the measured frames. */
  t: number[];
  /** Where the picture sat at each of them, relative to the first frame: shift as a fraction of the frame, turn in degrees, ln of the zoom. */
  x: number[];
  y: number[];
  r: number[];
  z: number[];
  /** How shaky the video is: 0 (tripod) and up; see shakeLabel. */
  shake: number;
  /** The measured part ends here (s): a long video is measured up to a limit. */
  upTo: number;
}

/** What to do with a frame to steady it. */
export interface Correction {
  /** Shift as a fraction of the source frame (width / height). */
  x: number;
  y: number;
  /** Turn, degrees. */
  r: number;
  /** Scale: the crop that hides the edges, times the zoom correction. */
  s: number;
}

export const NO_CORRECTION: Correction = { x: 0, y: 0, r: 0, s: 1 };

/** Seconds the path is smoothed over: shake faster than this goes, slower moves stay. */
const SIGMA = 0.4;
/** Most the picture is moved (fraction of the frame, degrees, ln zoom): this sets how far it is zoomed in. */
const MAX_SHIFT = 0.035;
const MAX_TURN = 2;
const MAX_ZOOM = 0.035;
/** Auto steadies a video from this shake level. */
export const AUTO_SHAKE = 0.0035;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Chain the measured steps (each relative to the frame before) into a path. */
export function buildStab(samples: { t: number; step: CamStep }[], upTo?: number): StabData {
  const t: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const r: number[] = [];
  const z: number[] = [];
  let px = 0;
  let py = 0;
  let pr = 0;
  let pz = 0;
  for (const { t: time, step: raw } of samples) {
    // A step that couldn't be measured (or is wildly off: a cut or a flash) leaves the path where it was.
    const step = raw.c >= 0.25 && Math.abs(raw.x) < 0.12 && Math.abs(raw.y) < 0.12 ? raw : NO_STEP;
    px += step.x;
    py += step.y;
    pr += step.r;
    pz += Math.log(step.s || 1);
    t.push(Math.round(time * 1000) / 1000);
    x.push(r4(px));
    y.push(r4(py));
    r.push(r4(pr));
    z.push(r4(pz));
  }
  const data: StabData = { v: 1, t, x, y, r, z, shake: 0, upTo: upTo ?? (t.length ? t[t.length - 1] : 0) };
  data.shake = shakeOf(data);
  return data;
}

/** The path with its ends carried on in the same direction, so smoothing there doesn't pull sideways. */
function padded(t: number[], v: number[], pad: number): { t: number[]; v: number[] } {
  const n = t.length;
  const pt: number[] = [];
  const pv: number[] = [];
  for (let i = n - 1; i >= 1; i--) {
    if (t[i] - t[0] > pad) continue;
    pt.push(2 * t[0] - t[i]);
    pv.push(2 * v[0] - v[i]);
  }
  pt.push(...t);
  pv.push(...v);
  for (let i = n - 2; i >= 0; i--) {
    if (t[n - 1] - t[i] > pad) break;
    pt.push(2 * t[n - 1] - t[i]);
    pv.push(2 * v[n - 1] - v[i]);
  }
  return { t: pt, v: pv };
}

/** Gaussian smoothing over time at the measured times. */
function smooth(t: number[], v: number[], sigma: number): number[] {
  const n = t.length;
  if (n < 3) return v.slice();
  const p = padded(t, v, sigma * 3);
  const out: number[] = new Array(n);
  let lo = 0;
  for (let i = 0; i < n; i++) {
    while (p.t[lo] < t[i] - sigma * 3) lo++;
    let sw = 0;
    let sv = 0;
    for (let k = lo; k < p.t.length && p.t[k] <= t[i] + sigma * 3; k++) {
      const d = (p.t[k] - t[i]) / sigma;
      const w = Math.exp(-0.5 * d * d);
      sw += w;
      sv += w * p.v[k];
    }
    out[i] = sw > 0 ? sv / sw : v[i];
  }
  return out;
}

/** How shaky: the typical distance (fraction of the frame) between the real path and the smooth one. */
function shakeOf(d: Pick<StabData, "t" | "x" | "y" | "r">): number {
  if (d.t.length < 8) return 0;
  const sx = smooth(d.t, d.x, SIGMA);
  const sy = smooth(d.t, d.y, SIGMA);
  const sr = smooth(d.t, d.r, SIGMA);
  let sum = 0;
  for (let i = 0; i < d.t.length; i++) sum += (d.x[i] - sx[i]) ** 2 + (d.y[i] - sy[i]) ** 2 + (0.004 * (d.r[i] - sr[i])) ** 2;
  return r4(Math.sqrt(sum / d.t.length));
}

export function shakeLabel(shake: number): string {
  return shake < AUTO_SHAKE ? "Steady" : shake < 0.012 ? "A little shaky" : shake < 0.025 ? "Shaky" : "Very shaky";
}

interface Plan {
  t: number[];
  x: number[];
  y: number[];
  r: number[];
  s: number[];
}

const plans = new WeakMap<StabData, Plan>();

/** The correction at every measured time (worked out once per video). */
function planOf(d: StabData): Plan {
  const hit = plans.get(d);
  if (hit) return hit;
  const n = d.t.length;
  const sx = smooth(d.t, d.x, SIGMA);
  const sy = smooth(d.t, d.y, SIGMA);
  const sr = smooth(d.t, d.r, SIGMA);
  const sz = smooth(d.t, d.z, SIGMA);
  const cx: number[] = [];
  const cy: number[] = [];
  const cr: number[] = [];
  const cz: number[] = [];
  const need: number[] = [];
  for (let i = 0; i < n; i++) {
    cx.push(clamp(sx[i] - d.x[i], -MAX_SHIFT, MAX_SHIFT));
    cy.push(clamp(sy[i] - d.y[i], -MAX_SHIFT, MAX_SHIFT));
    cr.push(clamp(sr[i] - d.r[i], -MAX_TURN, MAX_TURN));
    cz.push(clamp(sz[i] - d.z[i], -MAX_ZOOM, MAX_ZOOM));
    // Zoom that keeps the edges out of view for this correction (a turn needs more on a tall frame).
    need.push((1 + 2 * Math.max(Math.abs(cx[i]), Math.abs(cy[i])) + rad(Math.abs(cr[i])) * 1.8) * Math.exp(Math.max(0, -cz[i])));
  }
  // The crop follows what is needed, a little ahead and behind, and changes gently.
  const ahead = need.map((_, i) => {
    let m = need[i];
    for (let k = i - 1; k >= 0 && d.t[i] - d.t[k] <= 0.6; k--) m = Math.max(m, need[k]);
    for (let k = i + 1; k < n && d.t[k] - d.t[i] <= 0.6; k++) m = Math.max(m, need[k]);
    return m;
  });
  const crop = smooth(d.t, ahead, 0.25).map((v, i) => Math.max(v, need[i]));
  const plan: Plan = { t: d.t, x: cx, y: cy, r: cr, s: crop.map((c, i) => c * Math.exp(cz[i])) };
  plans.set(d, plan);
  return plan;
}

/** How to move a frame at source time t so the video looks steady. */
export function correctionAt(d: StabData, t: number): Correction {
  const n = d.t.length;
  if (n < 3) return NO_CORRECTION;
  const p = planOf(d);
  if (t <= p.t[0]) return { x: p.x[0], y: p.y[0], r: p.r[0], s: p.s[0] };
  if (t >= p.t[n - 1]) return { x: p.x[n - 1], y: p.y[n - 1], r: p.r[n - 1], s: p.s[n - 1] };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p.t[m] <= t) lo = m;
    else hi = m;
  }
  const f = (t - p.t[lo]) / Math.max(1e-6, p.t[hi] - p.t[lo]);
  const mix = (a: number[]) => a[lo] + (a[hi] - a[lo]) * f;
  return { x: mix(p.x), y: mix(p.y), r: mix(p.r), s: mix(p.s) };
}

/** Is a clip steadied: "off" never, "on" whenever its video was measured, auto when it is shaky enough. */
export function steadyOn(mode: "auto" | "on" | "off" | undefined, d: StabData | undefined): d is StabData {
  if (!d || mode === "off" || d.t.length < 3) return false;
  return mode === "on" || d.shake >= AUTO_SHAKE;
}
