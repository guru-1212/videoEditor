/**
 * Motion tracking: make a text or sticker follow something in a video (or stay glued to a spot
 * on a moving photo).
 *
 * 1. The user taps the thing in the preview. `frameToSource` turns that point into a point of
 *    the video's own picture (undoing the clip's fit, zoom, pan and turn at that moment).
 * 2. `trackPoint` follows it through small grey frames of the video: it matches a patch around
 *    the point (brightness-proof correlation, constant-speed guess, slowly updated patch).
 * 3. `followKeys` maps each tracked point back onto the screen through the clip's transform
 *    at that time (so the clip's own Ken Burns move is included) and turns the path into a few
 *    x/y keyframes for the text, which keeps its offset from the point.
 *
 * All pure: tests feed it frames with a moving square.
 */
import { kfId } from "./keyframes";
import type { Clip, Keyframe, Transform } from "./types";

const rad = (d: number) => (d * Math.PI) / 180;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/* ------------------------------------------------------------------ */
/* 2D matrices (canvas order: x' = a x + c y + e, y' = b x + d y + f)  */
/* ------------------------------------------------------------------ */

export type Mat = [number, number, number, number, number, number];
export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

export function apply(m: Mat, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

export function invert(m: Mat): Mat | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return null;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

/**
 * Where a clip puts a source of sw×sh on a W×H frame (the source drawn at -sw/2, -sh/2): fit,
 * position, turn, 3D turn and zoom. The compositor draws with exactly this matrix.
 */
export function placeMatrix(fitMode: Clip["fit"], tr: Transform, W: number, H: number, sw: number, sh: number): { m: Mat; fit: number } {
  const cover = Math.max(W / sw, H / sh);
  const contain = Math.min(W / sw, H / sh);
  const fit = fitMode === "cover" ? cover : contain;
  let rotCover = 1;
  if (fitMode === "cover" && Math.abs(tr.rotation) > 0.01) {
    // Scale up just enough that a rotated frame never shows empty corners.
    const a = Math.abs(rad(tr.rotation)) % Math.PI;
    const ratio = Math.max(W, H) / Math.min(W, H);
    rotCover = Math.min(Math.abs(Math.cos(a)) + ratio * Math.abs(Math.sin(a)), 2.5);
  }
  let m: Mat = [1, 0, 0, 1, W / 2 + tr.x * W, H / 2 + tr.y * H];
  if (tr.rotation) {
    const r = rad(tr.rotation);
    m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
  }
  if (tr.rotateY) {
    const r = rad(tr.rotateY);
    const c = Math.cos(r);
    // 3D-style: horizontal foreshortening plus a slight shear for perspective.
    m = mul(m, [1, Math.sin(r) * 0.12, 0, 1, 0, 0]);
    m = mul(m, [Math.abs(c) < 0.02 ? 0.02 * Math.sign(c || 1) : c, 0, 0, 1, 0, 0]);
  }
  m = mul(m, [tr.scaleX * fit * rotCover, 0, 0, tr.scaleY * fit * rotCover, 0, 0]);
  return { m, fit };
}

/** Source picture point (u, v in 0..1) to frame position as text offsets (x, y; 0 = centre). */
export function sourceToFrame(fitMode: Clip["fit"], tr: Transform, W: number, H: number, sw: number, sh: number, u: number, v: number) {
  const { m } = placeMatrix(fitMode, tr, W, H, sw, sh);
  const p = apply(m, u * sw - sw / 2, v * sh - sh / 2);
  return { x: p.x / W - 0.5, y: p.y / H - 0.5 };
}

/** Frame point (fx, fy in 0..1 of the frame) to a point of the source picture (0..1), or null. */
export function frameToSource(fitMode: Clip["fit"], tr: Transform, W: number, H: number, sw: number, sh: number, fx: number, fy: number) {
  const inv = invert(placeMatrix(fitMode, tr, W, H, sw, sh).m);
  if (!inv) return null;
  const p = apply(inv, fx * W, fy * H);
  return { u: (p.x + sw / 2) / sw, v: (p.y + sh / 2) / sh };
}

/* ------------------------------------------------------------------ */
/* Point tracker                                                       */
/* ------------------------------------------------------------------ */

export interface TrackPt {
  x: number;
  y: number;
  /** 0..1 how sure the match is. */
  c: number;
}

/** Zero-mean patch around (cx, cy) (radius r), or null near the edge. */
function patchAt(f: Float32Array, w: number, h: number, cx: number, cy: number, r: number): Float32Array | null {
  const x0 = Math.round(cx) - r;
  const y0 = Math.round(cy) - r;
  if (x0 < 0 || y0 < 0 || x0 + 2 * r >= w || y0 + 2 * r >= h) return null;
  const n = 2 * r + 1;
  const out = new Float32Array(n * n);
  let mean = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) mean += out[j * n + i] = f[(y0 + j) * w + x0 + i];
  mean /= n * n;
  for (let k = 0; k < out.length; k++) out[k] -= mean;
  return out;
}

/** Normalized correlation of a zero-mean template with the patch at (x0, y0) (top-left). */
function ncc(f: Float32Array, w: number, x0: number, y0: number, tmpl: Float32Array, n: number, tNorm: number): number {
  let sum = 0;
  let sum2 = 0;
  let cross = 0;
  for (let j = 0; j < n; j++) {
    const row = (y0 + j) * w + x0;
    for (let i = 0; i < n; i++) {
      const v = f[row + i];
      sum += v;
      sum2 += v * v;
      cross += v * tmpl[j * n + i];
    }
  }
  const N = n * n;
  const varI = sum2 - (sum * sum) / N;
  if (varI <= 1e-6 || tNorm <= 1e-6) return 0;
  // the template is zero-mean, so the patch mean drops out of the cross term
  const shape = cross / Math.sqrt(varI * tNorm);
  // Correlation alone ignores contrast: a faint lookalike in the background (a shadow, a tile)
  // can score as high as the real thing. Patches much fainter or much stronger score less.
  const ratio = Math.sqrt(varI / tNorm);
  return shape * Math.sqrt(Math.min(ratio, 1 / ratio));
}

/**
 * Follow the point (x, y) of frames[0] through all frames (grey, w×h). Returns one point per
 * frame. A lost point (low match) holds still until it's found again nearby.
 */
export function trackPoint(frames: Float32Array[], w: number, h: number, start: { x: number; y: number }, opts: { radius?: number; search?: number } = {}): TrackPt[] {
  const r = opts.radius ?? Math.max(4, Math.round(Math.min(w, h) * 0.05));
  const S = opts.search ?? Math.max(6, Math.round(Math.min(w, h) * 0.12));
  const n = 2 * r + 1;
  const clampX = (x: number) => Math.min(w - r - 1.001, Math.max(r, x));
  const clampY = (y: number) => Math.min(h - r - 1.001, Math.max(r, y));
  let pos = { x: clampX(start.x), y: clampY(start.y) };
  const out: TrackPt[] = [{ ...pos, c: 1 }];
  const tmpl = patchAt(frames[0], w, h, pos.x, pos.y, r);
  if (!tmpl) return frames.map(() => ({ ...pos, c: 0 }));
  const first = tmpl.slice();
  let vel = { x: 0, y: 0 };
  let lost = 0;
  for (let k = 1; k < frames.length; k++) {
    const f = frames[k];
    const tNorm = tmpl.reduce((s, v) => s + v * v, 0);
    const guess = { x: clampX(pos.x + vel.x), y: clampY(pos.y + vel.y) };
    const reach = Math.round(S * (1 + Math.min(lost, 4) * 0.5));
    const gx = Math.round(guess.x);
    const gy = Math.round(guess.y);
    let best = -2;
    let bx = gx;
    let by = gy;
    const scores = new Map<number, number>();
    for (let dy = -reach; dy <= reach; dy++) {
      const cy = gy + dy;
      if (cy - r < 0 || cy + r >= h) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const cx = gx + dx;
        if (cx - r < 0 || cx + r >= w) continue;
        const s = ncc(f, w, cx - r, cy - r, tmpl, n, tNorm);
        scores.set(cy * w + cx, s);
        if (s > best) {
          best = s;
          bx = cx;
          by = cy;
        }
      }
    }
    if (best < 0.45) {
      // Lost (covered, blurred, out of view): hold, look wider next time.
      lost++;
      vel = { x: vel.x * 0.5, y: vel.y * 0.5 };
      out.push({ ...pos, c: Math.max(0, best) });
      continue;
    }
    lost = 0;
    // Sub-pixel: a parabola through the neighbours.
    const sub = (a: number | undefined, m: number, b: number | undefined) => (a === undefined || b === undefined || a + b - 2 * m >= 0 ? 0 : Math.max(-0.5, Math.min(0.5, (a - b) / (2 * (a + b - 2 * m)))));
    const nx = bx + sub(scores.get(by * w + bx - 1), best, scores.get(by * w + bx + 1));
    const ny = by + sub(scores.get((by - 1) * w + bx), best, scores.get((by + 1) * w + bx));
    vel = { x: 0.6 * (nx - pos.x) + 0.4 * vel.x, y: 0.6 * (ny - pos.y) + 0.4 * vel.y };
    pos = { x: clampX(nx), y: clampY(ny) };
    out.push({ ...pos, c: Math.min(1, best) });
    // Update the template slowly (appearance changes), anchored to the first look.
    const now = patchAt(f, w, h, pos.x, pos.y, r);
    if (now && best > 0.7) for (let i = 0; i < tmpl.length; i++) tmpl[i] = 0.7 * tmpl[i] + 0.2 * now[i] + 0.1 * first[i];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Path to keyframes                                                    */
/* ------------------------------------------------------------------ */

/** Keep the points that matter (Ramer–Douglas–Peucker on x/y over time). */
export function simplify(pts: { t: number; x: number; y: number }[], tol: number): { t: number; x: number; y: number }[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (pts[i].t - pts[a].t) / Math.max(1e-9, pts[b].t - pts[a].t);
      const ex = pts[a].x + (pts[b].x - pts[a].x) * f;
      const ey = pts[a].y + (pts[b].y - pts[a].y) * f;
      const d = Math.hypot(pts[i].x - ex, pts[i].y - ey);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * x/y keyframes (times relative to the text clip) that put the text at `offset` from each
 * on-screen point of the path. The path is smoothed a little and simplified.
 */
export function followKeys(path: { t: number; x: number; y: number }[], offset: { x: number; y: number }, tol = 0.004): { x: Keyframe[]; y: Keyframe[] } {
  const smooth = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    return { t: p.t, x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
  if (smooth.length) {
    smooth[0] = { ...path[0] };
    smooth[smooth.length - 1] = { ...path[path.length - 1] };
  }
  const pts = simplify(smooth, tol);
  const k = (t: number, v: number): Keyframe => ({ id: kfId(), t: r4(t), v: r4(v), easing: "linear" });
  return { x: pts.map((p) => k(p.t, p.x + offset.x)), y: pts.map((p) => k(p.t, p.y + offset.y)) };
}
