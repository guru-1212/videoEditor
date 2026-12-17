/**
 * Camera moves of a reference reel: how the picture zooms, pans, turns and shakes inside each shot,
 * measured on the phone from small grey frames (no server, no paid service).
 *
 * 1. estimateStep: between two frames, match small blocks (coarse-to-fine, brightness-proof) and
 *    fit one zoom + turn + shift to them, ignoring blocks that disagree (people moving, captions).
 * 2. trackShot: chain the steps of one shot into a path, split off the shake (the fast jitter),
 *    and simplify the smooth part into a few keyframes, each with the easing that fits it best.
 * 3. buildCopiedMove (motion.ts) replays the path on the user's photo: aimed at its subject and
 *    always zoomed in enough that no empty edge shows.
 *
 * All pure: tests feed it frames drawn with known moves.
 */
import { EASINGS } from "./easing";
import type { EasingName } from "./types";

/** One frame's move relative to the previous frame (content moves this way). */
export interface CamStep {
  /** Zoom ratio (1.02: 2% bigger). */
  s: number;
  /** Turn, degrees (positive: clockwise on screen). */
  r: number;
  /** Shift as a fraction of the frame width / height (positive: right / down). */
  x: number;
  y: number;
  /** 0..1: how sure the match is (0: couldn't be measured). */
  c: number;
  /** Time of the frame this step starts from (frames in between weren't measured for motion). */
  from?: number;
}

/** The step stored when a frame pair couldn't be matched. */
export const NO_STEP: CamStep = { s: 1, r: 0, x: 0, y: 0, c: 0 };

/** A keyframe of a copied move; p is 0..1 through the shot, values relative to the shot's first frame. */
export interface PathKey {
  p: number;
  /** Zoom (1 = as at the start). */
  s: number;
  x: number;
  y: number;
  r: number;
  /** Easing from this key to the next. */
  e: EasingName;
}

export type MoveTag = "still" | "zoomIn" | "zoomOut" | "punchIn" | "pullOut" | "panLeft" | "panRight" | "panUp" | "panDown" | "rotateCW" | "rotateCCW" | "shake";

/** One shot's camera move. */
export interface ShotMove {
  /** Reference time, s. */
  start: number;
  end: number;
  keys: PathKey[];
  /** 0..1 jitter on top of the smooth move (maps onto the Shake effect). */
  shake: number;
  /** 0..1: how sure the measurement is. */
  conf: number;
  tags: MoveTag[];
  /** Why the move is not sure (missing when it is): too few frames in a short shot, or a picture that could not be tracked. */
  why?: WhyUnsure;
}

export type WhyUnsure = "short" | "unclear";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/* ------------------------------------------------------------------ */
/* Frames                                                              */
/* ------------------------------------------------------------------ */

/** Size of the grey frames used for motion: about 16k pixels, keeping the video's shape. */
export function motionSize(aspect: number): { w: number; h: number } {
  const w = Math.max(32, Math.round(Math.sqrt(16000 * aspect)));
  return { w, h: Math.max(32, Math.round(16000 / w)) };
}

/** Brightness 0..1 from RGBA pixels. */
export function lumaOf(rgba: Uint8ClampedArray | Uint8Array, n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  return out;
}

function halve(img: Float32Array, w: number, h: number): { img: Float32Array; w: number; h: number } {
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++)
    for (let x = 0; x < w2; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * w2 + x] = (img[i] + img[i + 1] + img[i + w] + img[i + w + 1]) / 4;
    }
  return { img: out, w: w2, h: h2 };
}

/** Mean-removed absolute difference between a block of `a` at (ax, ay) and `b` at (bx, by) (top-left corners). */
function zsad(a: Float32Array, b: Float32Array, w: number, ax: number, ay: number, bx: number, by: number, n: number): number {
  let ma = 0;
  let mb = 0;
  for (let y = 0; y < n; y++) {
    const ia = (ay + y) * w + ax;
    const ib = (by + y) * w + bx;
    for (let x = 0; x < n; x++) {
      ma += a[ia + x];
      mb += b[ib + x];
    }
  }
  const off = (mb - ma) / (n * n);
  let s = 0;
  for (let y = 0; y < n; y++) {
    const ia = (ay + y) * w + ax;
    const ib = (by + y) * w + bx;
    for (let x = 0; x < n; x++) s += Math.abs(b[ib + x] - a[ia + x] - off);
  }
  return s / (n * n);
}

function blockSpread(a: Float32Array, w: number, ax: number, ay: number, n: number): number {
  let m = 0;
  let m2 = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = a[(ay + y) * w + ax + x];
      m += v;
      m2 += v * v;
    }
  m /= n * n;
  return Math.sqrt(Math.max(0, m2 / (n * n) - m * m));
}

interface Match {
  /** Block centre in the previous frame, pixels from the frame centre. */
  px: number;
  py: number;
  /** Where it went. */
  dx: number;
  dy: number;
  w: number;
}

/** Best whole-pixel offset of a block within ±r, its cost and how much better than its neighbours it is. */
function search(a: Float32Array, b: Float32Array, w: number, h: number, ax: number, ay: number, n: number, cx: number, cy: number, r: number) {
  let best = Infinity;
  let bx = 0;
  let by = 0;
  const costs = new Map<number, number>();
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const x = ax + cx + dx;
      const y = ay + cy + dy;
      if (x < 0 || y < 0 || x + n > w || y + n > h) continue;
      const c = zsad(a, b, w, ax, ay, x, y, n);
      costs.set((cy + dy) * 1000 + (cx + dx), c);
      if (c < best) {
        best = c;
        bx = cx + dx;
        by = cy + dy;
      }
    }
  return { best, bx, by, at: (x: number, y: number) => costs.get(y * 1000 + x) };
}

/** Sub-pixel peak from three costs (parabola). */
const subpix = (l: number | undefined, c: number, r: number | undefined) => {
  if (l == null || r == null) return 0;
  const d = l - 2 * c + r;
  return d > 1e-9 ? clamp((l - r) / (2 * d), -0.5, 0.5) : 0;
};

/**
 * The move between two grey frames of size w×h: one zoom + turn + shift that fits most blocks.
 * Null when too little of the picture can be matched (flat colour, a flash, a cut).
 */
export function estimateStep(prev: Float32Array, cur: Float32Array, w: number, h: number): CamStep | null {
  const B = 12;
  const R = 2;
  const P = halve(prev, w, h);
  const C = halve(cur, w, h);
  const nx = 6;
  const ny = clamp(Math.round((6 * h) / w), 4, 11);
  const margin = 4;
  const matches: Match[] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      // Block centre, full resolution, spread over the frame with a margin for the search.
      const cxF = Math.round(margin + B / 2 + ((w - 2 * margin - B) * (i + 0.5)) / nx);
      const cyF = Math.round(margin + B / 2 + ((h - 2 * margin - B) * (j + 0.5)) / ny);
      const ax = cxF - B / 2;
      const ay = cyF - B / 2;
      const spread = blockSpread(prev, w, ax, ay, B);
      if (spread < 0.025) continue; // flat: can't tell where it went
      // Coarse: half size, ±5 px (±10 px full size).
      const hb = B / 2;
      const hax = (ax >> 1);
      const hay = (ay >> 1);
      const coarse = search(P.img, C.img, P.w, P.h, hax, hay, hb, 0, 0, 5);
      if (!Number.isFinite(coarse.best) || Math.abs(coarse.bx) >= 5 || Math.abs(coarse.by) >= 5) continue;
      // Fine: full size around the coarse answer.
      const fine = search(prev, cur, w, h, ax, ay, B, coarse.bx * 2, coarse.by * 2, R);
      if (!Number.isFinite(fine.best)) continue;
      if (Math.abs(fine.bx - coarse.bx * 2) >= R || Math.abs(fine.by - coarse.by * 2) >= R) continue;
      const l = fine.at(fine.bx - 1, fine.by);
      const r = fine.at(fine.bx + 1, fine.by);
      const u = fine.at(fine.bx, fine.by - 1);
      const d = fine.at(fine.bx, fine.by + 1);
      const around = [l, r, u, d].filter((v): v is number => v != null);
      if (around.length < 4) continue;
      // How sharply the cost rises around this spot (curvature, so a match halfway between two
      // pixels, where two costs tie, still counts), against how textured the block is.
      const sharp = Math.min(l! + r! - 2 * fine.best, u! + d! - 2 * fine.best) / 2 / (spread + 1e-6);
      if (sharp < 0.05 || fine.best > spread * 0.9) continue;
      matches.push({
        px: cxF - w / 2,
        py: cyF - h / 2,
        dx: fine.bx + subpix(l, fine.best, r),
        dy: fine.by + subpix(u, fine.best, d),
        w: clamp(sharp, 0.05, 1) * Math.min(1, spread / 0.08),
      });
    }
  const total = nx * ny;
  if (matches.length < 6) return null;
  const rough = robustSimilarity(matches, w);
  if (!rough) return null;
  const agreed = matches.filter((_, i) => rough.use[i]).map((q) => ({ x: q.px + w / 2, y: q.py + h / 2 }));
  const fine = refine(prev, cur, w, h, rough, agreed, B * 0.75);
  // Keep the polish only when it stays near the block answer (it can slide off on a cut or flash).
  const fit = fine && Math.hypot(fine.tx - rough.tx, fine.ty - rough.ty) < 1.5 && Math.abs(Math.hypot(fine.a, fine.b) - Math.hypot(rough.a, rough.b)) < 0.02 ? { ...rough, ...fine } : rough;
  const s = Math.hypot(fit.a, fit.b);
  const r = (Math.atan2(fit.b, fit.a) * 180) / Math.PI;
  const inlierShare = fit.inliers / matches.length;
  const coverage = Math.min(1, matches.length / (total * 0.4));
  const c = clamp(inlierShare * coverage * (fit.inliers >= 8 ? 1 : fit.inliers / 8) * (1 - Math.min(0.5, fit.rms / 2)), 0, 1);
  if (!Number.isFinite(s) || s < 0.7 || s > 1.4 || Math.abs(r) > 20) return null;
  return { s: r4(s), r: r4(r), x: r4(fit.tx / w), y: r4(fit.ty / h), c: r4(c) };
}

/** Bilinear sample (clamped at the edges). */
function sample(img: Float32Array, w: number, h: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const x0 = clamp(xi, 0, w - 1);
  const x1 = clamp(xi + 1, 0, w - 1);
  const y0 = clamp(yi, 0, h - 1);
  const y1 = clamp(yi + 1, 0, h - 1);
  const a = img[y0 * w + x0] + (img[y0 * w + x1] - img[y0 * w + x0]) * fx;
  const b = img[y1 * w + x0] + (img[y1 * w + x1] - img[y1 * w + x0]) * fx;
  return a + (b - a) * fy;
}

/**
 * Polish a zoom + turn + shift on every pixel (Gauss-Newton on the brightness, with a brightness
 * offset and robust weights so a moving person or a caption pulls less). Block matching gets the
 * move to about a pixel; this gets small turns and slow drifts right, which add up over a shot.
 */
function refine(prev: Float32Array, cur: Float32Array, w: number, h: number, f0: { a: number; b: number; tx: number; ty: number }, areas: { x: number; y: number }[], half: number) {
  let { a, b, tx, ty } = f0;
  let off = 0;
  const cx = w / 2;
  const cy = h / 2;
  const edge = 3;
  // Every other pixel of the blocks that agreed (not captions or people moving their own way),
  // with the previous frame's slopes (fixed, so worked out once).
  const pts: number[] = [];
  const inside = new Uint8Array(w * h);
  for (const c of areas)
    for (let y = Math.max(edge, Math.round(c.y - half)); y < Math.min(h - edge, Math.round(c.y + half)); y++)
      for (let x = Math.max(edge, Math.round(c.x - half)); x < Math.min(w - edge, Math.round(c.x + half)); x++) inside[y * w + x] = 1;
  for (let y = edge; y < h - edge; y += 2)
    for (let x = edge; x < w - edge; x += 2) {
      const i = y * w + x;
      if (!inside[i]) continue;
      const gx = (prev[i + 1] - prev[i - 1]) / 2;
      const gy = (prev[i + w] - prev[i - w]) / 2;
      if (Math.abs(gx) + Math.abs(gy) < 0.004) continue;
      pts.push(x, y, gx, gy);
    }
  if (pts.length < 240) return null;
  for (let it = 0; it < 3; it++) {
    const H = new Float64Array(25);
    const g = new Float64Array(5);
    const J = new Float64Array(5);
    let n = 0;
    for (let q = 0; q < pts.length; q += 4) {
      const x = pts[q];
      const y = pts[q + 1];
      const gx = pts[q + 2];
      const gy = pts[q + 3];
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const X = a * px - b * py + tx + cx - 0.5;
      const Y = b * px + a * py + ty + cy - 0.5;
      if (X < 1 || Y < 1 || X > w - 2 || Y > h - 2) continue;
      const e = sample(cur, w, h, X, Y) - prev[y * w + x] - off;
      n++;
      const wt = Math.abs(e) <= 0.04 ? 1 : 0.04 / Math.abs(e);
      J[0] = gx * px + gy * py;
      J[1] = -gx * py + gy * px;
      J[2] = gx;
      J[3] = gy;
      J[4] = 1;
      for (let r = 0; r < 5; r++) {
        const wj = wt * J[r];
        g[r] += wj * e;
        for (let c = r; c < 5; c++) H[r * 5 + c] += wj * J[c];
      }
    }
    if (n < 100) return null;
    for (let r = 0; r < 5; r++) for (let c = 0; c < r; c++) H[r * 5 + c] = H[c * 5 + r];
    const d = solve5(H, g);
    if (!d) return null;
    // The slopes are the previous frame's, so the step points the other way round.
    a -= d[0];
    b -= d[1];
    tx -= d[2];
    ty -= d[3];
    off += d[4];
    if (Math.abs(d[2]) + Math.abs(d[3]) < 0.005 && Math.abs(d[0]) + Math.abs(d[1]) < 1e-5) break;
  }
  return { a, b, tx, ty };
}

/** Solve a 5×5 system (Gaussian elimination with pivoting). */
function solve5(H: Float64Array, g: Float64Array): number[] | null {
  const m = Array.from({ length: 5 }, (_, r) => [...Array.from({ length: 5 }, (_, c) => H[r * 5 + c]), g[r]]);
  for (let c = 0; c < 5; c++) {
    let p = c;
    for (let r = c + 1; r < 5; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 5; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= 5; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, r) => row[5] / row[r]);
}

/**
 * Least-squares zoom + turn + shift (x' = a·x − b·y + tx, y' = b·x + a·y + ty), refitted three times
 * without the blocks that disagree. With the matches bunched together, only the shift is trusted.
 */
function robustSimilarity(m: Match[], w: number): { a: number; b: number; tx: number; ty: number; inliers: number; rms: number; use: boolean[] } | null {
  let use = m.map(() => true);
  let fit = { a: 1, b: 0, tx: 0, ty: 0 };
  for (let pass = 0; pass < 4; pass++) {
    const sel = m.filter((_, i) => use[i]);
    if (sel.length < 4) return null;
    // Spread of the matched points: zoom and turn need points far apart.
    let mx = 0;
    let my = 0;
    let sw = 0;
    for (const q of sel) {
      mx += q.px * q.w;
      my += q.py * q.w;
      sw += q.w;
    }
    mx /= sw;
    my /= sw;
    let spread = 0;
    for (const q of sel) spread += q.w * ((q.px - mx) ** 2 + (q.py - my) ** 2);
    spread = Math.sqrt(spread / sw);
    if (spread < w * 0.15) {
      // Translation only.
      let tx = 0;
      let ty = 0;
      for (const q of sel) {
        tx += q.dx * q.w;
        ty += q.dy * q.w;
      }
      fit = { a: 1, b: 0, tx: tx / sw, ty: ty / sw };
    } else {
      // Normal equations about the weighted centre (decouples the shift).
      let sxx = 0;
      let sa = 0;
      let sb = 0;
      let cx2 = 0;
      let cy2 = 0;
      for (const q of sel) {
        const x = q.px - mx;
        const y = q.py - my;
        const X = q.px + q.dx;
        const Y = q.py + q.dy;
        cx2 += q.w * X;
        cy2 += q.w * Y;
        sxx += q.w * (x * x + y * y);
      }
      cx2 /= sw;
      cy2 /= sw;
      for (const q of sel) {
        const x = q.px - mx;
        const y = q.py - my;
        const X = q.px + q.dx - cx2;
        const Y = q.py + q.dy - cy2;
        sa += q.w * (x * X + y * Y);
        sb += q.w * (x * Y - y * X);
      }
      const a = sa / sxx;
      const b = sb / sxx;
      // Shift that maps the centre onto the moved centre: c' = A·c + t.
      fit = { a, b, tx: cx2 - (a * mx - b * my), ty: cy2 - (b * mx + a * my) };
    }
    const res = m.map((q) => {
      const X = fit.a * q.px - fit.b * q.py + fit.tx;
      const Y = fit.b * q.px + fit.a * q.py + fit.ty;
      return Math.hypot(X - (q.px + q.dx), Y - (q.py + q.dy));
    });
    const sorted = res.filter((_, i) => use[i]).sort((x, y) => x - y);
    const med = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const cut = Math.max(0.6, med * 2.5);
    const next = res.map((r) => r <= cut);
    const same = next.every((v, i) => v === use[i]);
    use = next;
    if (same && pass > 0) break;
  }
  const ins = m.map((_, i) => i).filter((i) => use[i]);
  if (ins.length < 4) return null;
  let e = 0;
  for (const i of ins) {
    const q = m[i];
    const X = fit.a * q.px - fit.b * q.py + fit.tx;
    const Y = fit.b * q.px + fit.a * q.py + fit.ty;
    e += (X - (q.px + q.dx)) ** 2 + (Y - (q.py + q.dy)) ** 2;
  }
  return { ...fit, inliers: ins.length, rms: Math.sqrt(e / ins.length), use };
}

/* ------------------------------------------------------------------ */
/* Shots                                                               */
/* ------------------------------------------------------------------ */

/** Units for "close enough" when simplifying: 2.5% zoom, 1.2% shift, 0.8°. */
const TOL = { s: 0.025, x: 0.012, y: 0.012, r: 0.8 };
const EASES: EasingName[] = ["linear", "easeOut", "easeInOut", "easeIn", "sharp", "backOut"];
const MAX_KEYS = 8;

interface Sample {
  t: number;
  ls: number;
  x: number;
  y: number;
  r: number;
}

/**
 * The camera move of one shot from its frames' steps. `frames` are the reference's measured frames
 * (each with its step from the frame before, when it could be measured).
 */
export function trackShot(frames: { t: number; cam?: CamStep | null }[], start: number, end: number, aspect = 9 / 16): ShotMove {
  const still: ShotMove = { start, end, keys: [key(0), key(1)], shake: 0, conf: 0, tags: ["still"], why: "short" };
  // Frames with a step (or a failed one); frames skipped for motion have none and are left out.
  const inShot: { t: number; cam: CamStep | null; prevT: number }[] = [];
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    if (f.cam === undefined) continue;
    const prevT = f.cam?.from ?? frames[i - 1].t;
    if (prevT >= start - 1e-4 && f.t <= end + 1e-4) inShot.push({ t: f.t, cam: f.cam, prevT });
  }
  if (inShot.length < 3 || end - start < 0.12) return end - start < 0.5 ? still : { ...still, why: "unclear" };

  // Chain the steps (complex numbers: z' = α·z + β, α = a + ib).
  let ar = 1;
  let ai = 0;
  let br = 0;
  let bi = 0;
  const samples: Sample[] = [{ t: inShot[0].prevT, ls: 0, x: 0, y: 0, r: 0 }];
  let good = 0;
  let confSum = 0;
  // Clear steps as speeds (per second). An unclear frame (flash, blur, a busy phone) is bridged
  // with the average speed of the clear steps around it (before or after, within a quarter second):
  // on a smooth move that is the move, on a shaky one about zero (not the last jolt).
  const speeds = inShot.map((f) => {
    const dt = Math.max(1e-3, f.t - f.prevT);
    return f.cam && f.cam.c >= 0.3 ? { t: f.t, ls: Math.log(f.cam.s) / dt, r: f.cam.r / dt, x: f.cam.x / dt, y: f.cam.y / dt } : null;
  });
  for (let i = 0; i < inShot.length; i++) {
    const f = inShot[i];
    const dt = Math.max(1e-3, f.t - f.prevT);
    let step = f.cam && f.cam.c >= 0.3 ? f.cam : null;
    if (step) {
      good += dt;
      confSum += step.c * dt;
    } else {
      const near = speeds.filter((v): v is NonNullable<typeof v> => !!v && Math.abs(v.t - f.t) <= 0.25);
      if (near.length) {
        const m = (k: "ls" | "r" | "x" | "y") => (near.reduce((a, q) => a + q[k], 0) / near.length) * dt;
        step = { s: Math.exp(m("ls")), r: m("r"), x: m("x"), y: m("y"), c: 0 };
      }
    }
    if (step) {
      const th = (step.r * Math.PI) / 180;
      const sr = step.s * Math.cos(th);
      const si = step.s * Math.sin(th);
      // Chained in frame widths (y converted), so turning mixes x and y correctly on a tall frame.
      const nar = sr * ar - si * ai;
      const nai = sr * ai + si * ar;
      const nbr = sr * br - si * bi + step.x;
      const nbi = sr * bi + si * br + step.y / aspect;
      ar = nar;
      ai = nai;
      br = nbr;
      bi = nbi;
    }
    samples.push({ t: f.t, ls: Math.log(Math.hypot(ar, ai)), x: br, y: bi * aspect, r: (Math.atan2(ai, ar) * 180) / Math.PI });
  }
  const span = Math.max(1e-3, samples[samples.length - 1].t - samples[0].t);
  const goodShare = clamp(good / span, 0, 1);
  const conf = clamp((good > 0 ? confSum / good : 0) * goodShare * Math.min(1, inShot.length / 6), 0, 1);

  // Smooth part (camera move) and the jitter left over (shake).
  const smooth = smoothSamples(samples, 0.15);
  let jx = 0;
  let jy = 0;
  for (let i = 0; i < samples.length; i++) {
    jx += (samples[i].x - smooth[i].x) ** 2;
    jy += (samples[i].y - smooth[i].y) ** 2;
  }
  const jitter = Math.sqrt((jx + jy) / (2 * samples.length));
  // The Shake effect moves up to ±3% of the width (uniform, so its RMS is 3%/√3).
  const shake = jitter < 0.002 ? 0 : clamp((jitter * Math.sqrt(3)) / 0.03, 0, 1);

  // Through the shot, 0..1, with the shot's own start and end.
  const pts = smooth.map((s) => ({ ...s, p: clamp((s.t - start) / (end - start), 0, 1) }));
  if (pts[0].p > 0) pts.unshift({ ...pts[0], p: 0 });
  if (pts[pts.length - 1].p < 1) pts.push({ ...pts[pts.length - 1], p: 1 });

  const range = (f: (s: Sample) => number, unit: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of pts) {
      lo = Math.min(lo, f(s));
      hi = Math.max(hi, f(s));
    }
    return (hi - lo) / unit;
  };
  // A shaky shot's smooth part still wanders a little: judge it more loosely, so the keys follow
  // the real move and the shake stays in the Shake effect.
  const loose = Math.max(1, (jitter * 2.5) / TOL.x);
  const moving = range((s) => s.ls, TOL.s) > loose || range((s) => s.x, TOL.x) > loose || range((s) => s.y, TOL.y) > loose || range((s) => s.r, TOL.r) > loose;
  const keys = moving ? simplify(pts, loose) : [key(0), key(1)];
  return { start, end, keys, shake: r4(shake), conf: r4(conf), tags: tagsOf(keys, shake), ...(conf < SURE ? { why: (end - start < 0.5 ? "short" : "unclear") as WhyUnsure } : {}) };
}

function key(p: number, s = 1, x = 0, y = 0, r = 0, e: EasingName = "linear"): PathKey {
  return { p: r4(p), s: r4(s), x: r4(x), y: r4(y), r: r4(r), e };
}

/**
 * Smooth path: at each sample, a straight line fitted to the samples within ±half seconds (one-sided
 * at the shot's ends, where a plain average would keep the last jitter or lag behind the move).
 */
function smoothSamples(s: Sample[], half: number): Sample[] {
  return s.map((c, i) => {
    let lo = i;
    let hi = i;
    while (lo > 0 && c.t - s[lo - 1].t <= half) lo--;
    while (hi < s.length - 1 && s[hi + 1].t - c.t <= half) hi++;
    const n = hi - lo + 1;
    if (n < 3) return c;
    let st = 0;
    let stt = 0;
    for (let j = lo; j <= hi; j++) {
      const d = s[j].t - c.t;
      st += d;
      stt += d * d;
    }
    const den = n * stt - st * st;
    const fit = (f: (q: Sample) => number) => {
      let sv = 0;
      let stv = 0;
      for (let j = lo; j <= hi; j++) {
        const d = s[j].t - c.t;
        sv += f(s[j]);
        stv += d * f(s[j]);
      }
      // Value of the fitted line at this sample's time.
      return Math.abs(den) < 1e-12 ? sv / n : (sv * stt - st * stv) / den;
    };
    return { t: c.t, ls: fit((q) => q.ls), x: fit((q) => q.x), y: fit((q) => q.y), r: fit((q) => q.r) };
  });
}

type Pt = Sample & { p: number };

/** How far a point is from where the eased segment a→b puts it, in TOL units (largest channel). */
function deviation(a: Pt, b: Pt, q: Pt, e: EasingName): number {
  const u = clamp((q.p - a.p) / Math.max(1e-6, b.p - a.p), 0, 1);
  const k = EASINGS[e as Exclude<EasingName, "custom">](u);
  return Math.max(
    Math.abs(a.ls + (b.ls - a.ls) * k - q.ls) / TOL.s,
    Math.abs(a.x + (b.x - a.x) * k - q.x) / TOL.x,
    Math.abs(a.y + (b.y - a.y) * k - q.y) / TOL.y,
    Math.abs(a.r + (b.r - a.r) * k - q.r) / TOL.r,
  );
}

/** Best easing for the points between i and j, and the worst point under it. */
function bestEase(pts: Pt[], i: number, j: number): { e: EasingName; err: number; at: number; mean: number } {
  let best = { e: "linear" as EasingName, err: Infinity, at: -1, mean: Infinity };
  for (const e of EASES) {
    let err = 0;
    let at = -1;
    let sum = 0;
    for (let k = i + 1; k < j; k++) {
      const d = deviation(pts[i], pts[j], pts[k], e);
      sum += d;
      if (d > err) {
        err = d;
        at = k;
      }
    }
    const mean = j - i > 1 ? sum / (j - i - 1) : 0;
    // Prefer the plainer easing unless another fits clearly better.
    if (mean < best.mean * 0.85 || (best.err === Infinity && mean <= best.mean)) best = { e, err, at, mean };
  }
  return best;
}

/** Fewest keyframes (with easing) that stay within TOL of the smooth path. */
function simplify(pts: Pt[], tol = 1): PathKey[] {
  const cuts = new Set<number>([0, pts.length - 1]);
  const ease = new Map<number, EasingName>();
  const queue: [number, number][] = [[0, pts.length - 1]];
  while (queue.length) {
    const [i, j] = queue.shift()!;
    const b = bestEase(pts, i, j);
    if (b.err <= tol || j - i < 3 || cuts.size >= MAX_KEYS || b.at < 0) {
      ease.set(i, b.e);
      continue;
    }
    cuts.add(b.at);
    queue.push([i, b.at], [b.at, j]);
  }
  const idx = [...cuts].sort((a, b) => a - b);
  // Segments whose split was refused still need an easing.
  for (let k = 0; k + 1 < idx.length; k++) if (!ease.has(idx[k])) ease.set(idx[k], bestEase(pts, idx[k], idx[k + 1]).e);
  return idx.map((i, k) => key(pts[i].p, Math.exp(pts[i].ls), pts[i].x, pts[i].y, pts[i].r, k + 1 < idx.length ? (ease.get(i) ?? "linear") : "linear"));
}

/** Zoom along the keys at p (with each segment's easing). */
function zoomAt(keys: PathKey[], p: number): number {
  for (let k = 0; k + 1 < keys.length; k++) {
    const a = keys[k];
    const b = keys[k + 1];
    if (p <= b.p) {
      const u = clamp((p - a.p) / Math.max(1e-6, b.p - a.p), 0, 1);
      return a.s * Math.pow(b.s / a.s, EASINGS[a.e as Exclude<EasingName, "custom">](u));
    }
  }
  return keys[keys.length - 1].s;
}

/** Words for a move, for the template report and the clip's Motion panel. */
export function tagsOf(keys: PathKey[], shake: number): MoveTag[] {
  const a = keys[0];
  const b = keys[keys.length - 1];
  const tags: MoveTag[] = [];
  const dz = Math.log(b.s / a.s);
  if (Math.abs(dz) >= 0.04) {
    // Nearly all of the zoom done a quarter of the way in: a punch.
    const q = Math.log(zoomAt(keys, 0.25) / a.s);
    const quick = q / dz >= 0.85;
    tags.push(dz > 0 ? (quick ? "punchIn" : "zoomIn") : quick ? "pullOut" : "zoomOut");
  }
  // The picture sliding right means the camera turned left. On a shaky shot, only a slide clearly
  // bigger than the shake counts.
  const jitter = (shake * 0.03) / Math.sqrt(3);
  const slide = Math.max(0.02, jitter * 4);
  if (Math.abs(b.x - a.x) >= slide) tags.push(b.x > a.x ? "panLeft" : "panRight");
  if (Math.abs(b.y - a.y) >= slide) tags.push(b.y > a.y ? "panUp" : "panDown");
  if (Math.abs(b.r - a.r) >= 1.5) tags.push(b.r > a.r ? "rotateCW" : "rotateCCW");
  if (shake >= 0.15) tags.push("shake");
  return tags.length ? tags : ["still"];
}

export const MOVE_LABELS: Record<MoveTag, string> = {
  still: "still",
  zoomIn: "zoom in",
  zoomOut: "zoom out",
  punchIn: "quick punch in",
  pullOut: "quick pull out",
  panLeft: "pan left",
  panRight: "pan right",
  panUp: "tilt up",
  panDown: "tilt down",
  rotateCW: "turn clockwise",
  rotateCCW: "turn anticlockwise",
  shake: "shake",
};

export const moveText = (tags: MoveTag[]) => tags.map((t) => MOVE_LABELS[t]).join(" + ");

/** Below this a shot's move isn't copied: the clip gets a similar move instead. */
export const SURE = 0.35;

/** A shot's move as a template keeps it. */
export interface CamShot {
  /** Shot length in the reference, s. */
  len: number;
  keys: PathKey[];
  shake: number;
  conf: number;
  tags: MoveTag[];
  why?: WhyUnsure;
  /** Set by hand: copied as it is, even when still. */
  set?: boolean;
}

/** The camera moves of a reference reel, shot by shot (same order as its shots). */
export interface CameraTrack {
  shots: CamShot[];
  /** Index of the first shot from the reveal (null: no reveal). */
  reveal: number | null;
}

export function toCamShot(m: ShotMove): CamShot {
  return { len: r4(m.end - m.start), keys: m.keys, shake: m.shake, conf: m.conf, tags: m.tags, ...(m.why ? { why: m.why } : {}) };
}

/** A plain version of a move, for a shot the user corrects by hand. */
export function moveShot(move: MoveTag, len: number, byHand = true): CamShot {
  const to: Partial<Record<MoveTag, Partial<PathKey>>> = {
    zoomIn: { s: 1.18 },
    zoomOut: { s: 1 / 1.18 },
    punchIn: { s: 1.16 },
    pullOut: { s: 1 / 1.16 },
    panLeft: { x: 0.1 },
    panRight: { x: -0.1 },
    panUp: { y: 0.07 },
    panDown: { y: -0.07 },
    rotateCW: { r: 8 },
    rotateCCW: { r: -8 },
  };
  const end = to[move] ?? {};
  const quick = move === "punchIn" || move === "pullOut";
  const keys = [key(0, 1, 0, 0, 0, quick ? "sharp" : "easeOut"), ...(quick ? [key(0.25, end.s, end.x, end.y, end.r)] : []), key(1, end.s, end.x, end.y, end.r)];
  return { len: r4(len), keys, shake: move === "shake" ? 0.7 : 0, conf: byHand ? 1 : 0, tags: [move], ...(byHand ? { set: true } : {}) };
}

/** How many shots have each kind of move (sure ones only), for the report. */
export function moveCounts(shots: CamShot[]): { sure: number; total: number; tags: Partial<Record<MoveTag, number>> } {
  const tags: Partial<Record<MoveTag, number>> = {};
  let sure = 0;
  for (const s of shots) {
    if (s.conf < SURE) continue;
    sure++;
    for (const t of s.tags) tags[t] = (tags[t] ?? 0) + 1;
  }
  return { sure, total: shots.length, tags };
}
