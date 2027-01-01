/**
 * The ball of a "Beat Steps" reel, shaded pixel by pixel like a real sphere: its pattern rolls with it
 * while the light of the room stays where it is. The pattern is worked out once per colour set.
 *
 * Canvas 2D only (no WebGL): the same picture in the preview, the export and the tests.
 */
import type { Ctx, Surface, SurfaceFactory } from "./canvas";
import type { BeatStepsLook, StepsBall } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const step01 = (a: number, b: number, v: number) => {
  const q = clamp((v - a) / (b - a), 0, 1);
  return q * q * (3 - 2 * q);
};

export type Rgb = [number, number, number];
export const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
export function rgb(hex: string): Rgb {
  const v = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const css = (c: Rgb, a = 1) => `rgba(${Math.round(clamp(c[0], 0, 255))},${Math.round(clamp(c[1], 0, 255))},${Math.round(clamp(c[2], 0, 255))},${clamp(a, 0, 1).toFixed(3)})`;

/* ------------------------------------------------------------------ */
/* Noise                                                               */
/* ------------------------------------------------------------------ */

const hash3 = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth random values 0..1 in space. */
export function noise3(x: number, y: number, z: number): number {
  // Plain numbers only: this runs millions of times for one ball.
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const p = x - i;
  const q = y - j;
  const r = z - k;
  const u = p * p * (3 - 2 * p);
  const v = q * q * (3 - 2 * q);
  const w = r * r * (3 - 2 * r);
  const a = hash3(i, j, k);
  const b = hash3(i, j + 1, k);
  const c = hash3(i, j, k + 1);
  const d = hash3(i, j + 1, k + 1);
  const ab = a + (hash3(i + 1, j, k) - a) * u;
  const bb = b + (hash3(i + 1, j + 1, k) - b) * u;
  const cb = c + (hash3(i + 1, j, k + 1) - c) * u;
  const db = d + (hash3(i + 1, j + 1, k + 1) - d) * u;
  const near = ab + (bb - ab) * v;
  return near + (cb + (db - cb) * v - near) * w;
}
const fbm = (x: number, y: number, z: number) => noise3(x, y, z) * 0.55 + noise3(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15;

/* ------------------------------------------------------------------ */
/* Patterns                                                            */
/* ------------------------------------------------------------------ */

const TW = 512;
const TH = 256;

interface Pattern {
  /** The ball's own colours. */
  color: Uint8ClampedArray;
  /** 0..255: bright lines that live (lightning, glowing cracks). */
  lines: Uint8ClampedArray;
}

const patterns = new Map<string, Pattern>();

/** What a pattern is made of, without its colours: worked out once, so another colour comes at once. */
interface Shape {
  /** Per point: how much of each layer of colour. */
  parts: Float32Array;
  lines: Uint8ClampedArray;
}
const shapes = new Map<StepsBall, Shape>();

/** A ribbon `wide` wide on every whole number. */
const band = (n: number, wide: number) => 1 - step01(wide * 0.55, wide, Math.abs((((n % 1) + 1.5) % 1) - 0.5));

function shapeOf(kind: StepsBall): Shape {
  const hit = shapes.get(kind);
  if (hit) return hit;
  const parts = new Float32Array(TW * TH * 4);
  const lines = new Uint8ClampedArray(TW * TH);
  const fire = kind === "fire";
  for (let j = 0; j < TH; j++) {
    const la = ((j + 0.5) / TH) * Math.PI;
    const sy = Math.sin(la);
    const y = Math.cos(la);
    for (let i = 0; i < TW; i++) {
      const lo = (i / TW) * Math.PI * 2;
      const x = sy * Math.cos(lo);
      const z = sy * Math.sin(lo);
      const at = j * TW + i;
      if (kind === "swirl") {
        // Coloured ribbons, bent by slow noise like paint in glass.
        const v = y * 1.5 + x * 0.6 + fbm(x * 1.5 + 3, y * 1.5, z * 1.5) * 4.4;
        const w = z * 1.2 - y * 0.8 + fbm(x * 1.9, y * 1.9 + 9, z * 1.9) * 4.6;
        parts[at * 4] = step01(0.25, 0.75, fbm(x * 2, y * 2, z * 2));
        parts[at * 4 + 1] = band(w * 1.05, 0.13) * 0.95;
        parts[at * 4 + 2] = band(v, 0.14);
        parts[at * 4 + 3] = band(v + 0.09, 0.035) * 0.9;
      } else if (kind === "lightning" || fire) {
        // Thin ridges where two noises meet: branching like lightning, or cracks in lava.
        const f = fire ? 3.0 : 2.1;
        const n = fbm(x * f + 5, y * f, z * f + 2);
        const m = fbm(x * f * 1.4, y * f * 1.4 + 11, z * f * 1.4);
        const ridge = Math.min(Math.abs(n - 0.5), Math.abs(m - 0.5) * 1.3);
        lines[at] = 255 * Math.pow(1 - step01(0, fire ? 0.075 : 0.034, ridge), fire ? 1.1 : 1.7);
        parts[at * 4] = fbm(x * 2.6, y * 2.6 + 4, z * 2.6);
      }
    }
  }
  const s = { parts, lines };
  shapes.set(kind, s);
  return s;
}

/** The pattern wrapped around the ball (longitude × latitude). */
function pattern(kind: StepsBall, colors: BeatStepsLook["ballColors"]): Pattern {
  const key = `${kind}${colors.join()}`;
  const hit = patterns.get(key);
  if (hit) return hit;
  const [A, B, C] = colors.map(rgb);
  const { parts, lines } = shapeOf(kind);
  const color = new Uint8ClampedArray(TW * TH * 3);
  const swirl = kind === "swirl";
  const lively = kind === "lightning" || kind === "fire";
  // From the bottom layer up.
  const low = swirl ? mix(A, BLACK, 0.45) : lively ? mix(A, BLACK, 0.35) : A;
  const high = lively ? mix(A, B, kind === "fire" ? 0.1 : 0.28) : A;
  const bright = mix(B, WHITE, 0.75);
  for (let p = 0; p < TW * TH; p++)
    for (let ch = 0; ch < 3; ch++) {
      let v = low[ch] + (high[ch] - low[ch]) * parts[p * 4];
      if (swirl) {
        v += (C[ch] - v) * parts[p * 4 + 1];
        v += (B[ch] - v) * parts[p * 4 + 2];
        v += (bright[ch] - v) * parts[p * 4 + 3];
      }
      color[p * 3 + ch] = v;
    }
  const p = { color, lines };
  if (patterns.size > 8) patterns.clear();
  patterns.set(key, p);
  return p;
}

/* ------------------------------------------------------------------ */
/* The sphere                                                          */
/* ------------------------------------------------------------------ */

/** For every pixel of a ball this many pixels wide: which way it faces, its edge, and the lights of the room on it. */
interface Sphere {
  n: Float32Array;
  /** Coverage at the edge. */
  a: Float32Array;
  /** Edge-on (0 in the middle, 1 at the edge). */
  rim: Float32Array;
  /** The reflection of a bright window, top left, and a small one, right. */
  shine: Float32Array;
}
const spheres = new Map<number, Sphere>();

const window01 = (x: number, y: number, cx: number, cy: number, w: number, h: number, soft: number) =>
  step01(w + soft, w - soft, Math.abs(x - cx)) * step01(h + soft, h - soft, Math.abs(y - cy));

function sphere(d: number): Sphere {
  const hit = spheres.get(d);
  if (hit) return hit;
  const s: Sphere = { n: new Float32Array(d * d * 3), a: new Float32Array(d * d), rim: new Float32Array(d * d), shine: new Float32Array(d * d) };
  const R = d / 2 - 1;
  for (let j = 0; j < d; j++)
    for (let i = 0; i < d; i++) {
      const at = j * d + i;
      let x = (i + 0.5 - d / 2) / R;
      let y = (d / 2 - j - 0.5) / R;
      const q = Math.hypot(x, y);
      s.a[at] = clamp((1 - q) * R + 0.5, 0, 1);
      if (!s.a[at]) continue;
      if (q > 0.999) {
        x *= 0.999 / q;
        y *= 0.999 / q;
      }
      const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      s.n.set([x, y, z], at * 3);
      s.rim[at] = Math.pow(1 - z, 2.4);
      // What the pixel mirrors (seen from the front).
      const [mx, my] = [2 * z * x, 2 * z * y];
      s.shine[at] = z > 0.05 ? window01(mx, my, -0.62, 0.7, 0.17, 0.2, 0.05) + 0.55 * window01(mx, my, 0.12, 0.93, 0.1, 0.05, 0.05) + 0.35 * window01(mx, my, 0.8, 0.25, 0.05, 0.22, 0.05) : 0;
    }
  if (spheres.size > 6) spheres.clear();
  spheres.set(d, s);
  return s;
}

/** How the ball is turned: it rolls the way it goes and tumbles slowly. */
function turn(roll: number, tumble: number): number[] {
  const [a, b] = [Math.cos(roll), Math.sin(roll)];
  const [c, d] = [Math.cos(tumble), Math.sin(tumble)];
  // Around the line of sight (roll), then around the horizontal (tumble).
  return [a, b, 0, -b * c, a * c, d, b * d, -a * d, c];
}

export interface BallLight {
  /** Colour of the step it just hit, and how brightly that shines on it (0..1). */
  color: Rgb;
  amount: number;
  /** 0..1: how loud the song is now. */
  level: number;
}

/** Paint the ball `d` pixels wide into `s` (a d × d surface). */
export function paintBall(s: Surface, d: number, look: Pick<BeatStepsLook, "ball" | "ballColors">, roll: number, tumble: number, t: number, light: BallLight) {
  const kind = look.ball;
  const sp = sphere(d);
  const m = turn(roll, tumble);
  const img = s.ctx.createImageData(d, d);
  const out = img.data;
  const [A, B, C] = look.ballColors.map(rgb);
  const L = light.color;
  const disco = kind === "disco";
  const pat = disco ? null : pattern(kind, look.ballColors);
  const lively = kind === "lightning" || kind === "fire";
  const wild = kind === "lightning" ? 0.65 + 0.9 * light.level + 0.5 * light.amount : 0.8 + 0.35 * light.level + 0.6 * light.amount;
  const flick = kind === "lightning" ? 0.75 + 0.25 * Math.sin(t * 23) * Math.sin(t * 37 + 1) : 0.92 + 0.08 * Math.sin(t * 9);
  const shift = Math.floor(t * (kind === "lightning" ? 46 : 9));
  const ROWS = 17;
  for (let p = 0; p < d * d; p++) {
    const a = sp.a[p];
    if (!a) continue;
    const nx = sp.n[p * 3];
    const ny = sp.n[p * 3 + 1];
    const nz = sp.n[p * 3 + 2];
    const x = m[0] * nx + m[1] * ny + m[2] * nz;
    const y = m[3] * nx + m[4] * ny + m[5] * nz;
    const z = m[6] * nx + m[7] * ny + m[8] * nz;
    let r: number;
    let g: number;
    let b: number;
    let shine = sp.shine[p];
    const diffuse = 0.42 + 0.58 * clamp(-0.45 * nx + 0.62 * ny + 0.64 * nz, 0, 1);
    const la = Math.acos(clamp(y, -1, 1)) / Math.PI;
    const lo = Math.atan2(z, x) / (Math.PI * 2) + 1;
    if (disco) {
      // Little mirrors in rows: each shows one spot of the room, so the ball twinkles as it turns.
      const row = Math.min(ROWS - 1, Math.floor(la * ROWS));
      const mid = ((row + 0.5) / ROWS) * Math.PI;
      const count = Math.max(4, Math.round(Math.sin(mid) * 34));
      const col = Math.floor((lo % 1) * count);
      const [fu, fv] = [((lo % 1) * count) % 1, (la * ROWS) % 1];
      const gap = Math.min(fu, 1 - fu, fv, 1 - fv);
      const turned = ((col + 0.5) / count) * Math.PI * 2;
      const [tx, ty, tz] = [Math.sin(mid) * Math.cos(turned), Math.cos(mid), Math.sin(mid) * Math.sin(turned)];
      const vx = m[0] * tx + m[3] * ty + m[6] * tz;
      const vy = m[1] * tx + m[4] * ty + m[7] * tz;
      const vz = m[2] * tx + m[5] * ty + m[8] * tz;
      const spot = noise3(vx * vz * 5 + 9, vy * vz * 5 + 4, row * 0.37 + col * 0.11);
      const v = 0.1 + 0.5 * diffuse * spot + 1.5 * step01(0.72, 0.86, spot);
      const grout = step01(0.03, 0.1, gap);
      const c0 = lerp(A[0], B[0], clamp(v, 0, 1));
      const c1 = lerp(A[1], B[1], clamp(v, 0, 1));
      const c2 = lerp(A[2], B[2], clamp(v, 0, 1));
      const hot = clamp(v - 0.85, 0, 1);
      r = lerp(A[0] * 0.5, lerp(c0, C[0], hot), grout);
      g = lerp(A[1] * 0.5, lerp(c1, C[1], hot), grout);
      b = lerp(A[2] * 0.5, lerp(c2, C[2], hot), grout);
      shine *= 0.5;
    } else {
      // Between the four nearest points of the pattern, so it doesn't crawl.
      const u = (lo % 1) * TW;
      const v = clamp(la * TH - 0.5, 0, TH - 1.001);
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [fu, fv] = [u - i, v - j];
      const i1 = (i + 1) % TW;
      const [p00, p10, p01, p11] = [j * TW + (i % TW), j * TW + i1, (j + 1) * TW + (i % TW), (j + 1) * TW + i1];
      const [w00, w10, w01, w11] = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
      const col = pat!.color;
      const q = 0.5 + 0.62 * diffuse;
      r = (col[p00 * 3] * w00 + col[p10 * 3] * w10 + col[p01 * 3] * w01 + col[p11 * 3] * w11) * q;
      g = (col[p00 * 3 + 1] * w00 + col[p10 * 3 + 1] * w10 + col[p01 * 3 + 1] * w01 + col[p11 * 3 + 1] * w11) * q;
      b = (col[p00 * 3 + 2] * w00 + col[p10 * 3 + 2] * w10 + col[p01 * 3 + 2] * w01 + col[p11 * 3 + 2] * w11) * q;
      if (lively) {
        const li = pat!.lines;
        const one = li[p00] * w00 + li[p10] * w10 + li[p01] * w01 + li[p11] * w11;
        // The same lines once more, turning the other way: new forks all the time.
        const two = li[j * TW + ((i * 2 + shift) % TW)];
        const e = clamp(((kind === "fire" ? Math.max(one, two * 0.3) : Math.max(one, two * 0.75)) / 255) * wild * flick, 0, 1.3);
        const hot = clamp(e * 1.6 - 0.75, 0, 1);
        r += (lerp(B[0], C[0], hot) - r * 0.4) * e;
        g += (lerp(B[1], C[1], hot) - g * 0.4) * e;
        b += (lerp(B[2], C[2], hot) - b * 0.4) * e;
      }
    }
    // The edge catches the light around it, the underside the light of the step.
    const rim = sp.rim[p];
    const up = clamp(-ny * 0.9 + 0.1, 0, 1) * light.amount;
    const k = 0.42 * rim;
    r += lerp(B[0], 255, 0.5) * k + L[0] * up * (0.28 + 0.9 * rim) + 235 * shine;
    g += lerp(B[1], 255, 0.5) * k + L[1] * up * (0.28 + 0.9 * rim) + 240 * shine;
    b += lerp(B[2], 255, 0.5) * k + L[2] * up * (0.28 + 0.9 * rim) + 255 * shine;
    out[p * 4] = r;
    out[p * 4 + 1] = g;
    out[p * 4 + 2] = b;
    out[p * 4 + 3] = a * 255;
  }
  s.ctx.putImageData(img, 0, 0);
}

/* ------------------------------------------------------------------ */
/* Ice                                                                 */
/* ------------------------------------------------------------------ */

type V3 = [number, number, number];
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** The 80 faces of a cut ice crystal. */
const FACES: V3[][] = (() => {
  const g = (1 + Math.sqrt(5)) / 2;
  const v = ([[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]] as V3[]).map(unit);
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mid = (a: V3, b: V3) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  return f.flatMap(([a, b, c]) => {
    const [p, q, r] = [v[a], v[b], v[c]];
    const [x, y, z] = [mid(p, q), mid(q, r), mid(r, p)];
    return [[p, x, z], [x, q, y], [z, y, r], [x, y, z]];
  });
})();

/** The ice crystal: flat faces that flash as it turns. */
export function drawIce(ctx: Ctx, x: number, y: number, R: number, look: Pick<BeatStepsLook, "ballColors">, roll: number, tumble: number, light: BallLight) {
  const m = turn(roll, tumble);
  const [A, B, C] = look.ballColors.map(rgb);
  const back = (v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
  ctx.lineJoin = "round";
  FACES.forEach((f, i) => {
    const p = f.map(back);
    const n = unit([p[0][0] + p[1][0] + p[2][0], p[0][1] + p[1][1] + p[2][1], p[0][2] + p[1][2] + p[2][2]]);
    if (n[2] <= 0.02) return;
    const [mx, my] = [2 * n[2] * n[0], 2 * n[2] * n[1]];
    const flash = Math.exp(-((mx + 0.55) ** 2 + (my - 0.6) ** 2) * 5) + 0.6 * Math.exp(-((mx - 0.7) ** 2 + (my + 0.1) ** 2) * 9);
    const v = clamp(0.2 + 0.45 * clamp(-0.4 * n[0] + 0.6 * n[1] + 0.5 * n[2], 0, 1) + 0.22 * hash3(i, 3, 7), 0, 1);
    let c = mix(A, B, v);
    c = mix(c, C, clamp(flash, 0, 1));
    c = mix(c, light.color, clamp(-n[1], 0, 1) * 0.55 * light.amount);
    ctx.beginPath();
    p.forEach((q, k) => (k ? ctx.lineTo(x + q[0] * R, y - q[1] * R) : ctx.moveTo(x + q[0] * R, y - q[1] * R)));
    ctx.closePath();
    ctx.fillStyle = css(c, 1);
    ctx.fill();
    ctx.strokeStyle = css(mix(B, C, 0.6), 0.55);
    ctx.lineWidth = Math.max(0.6, R * 0.014);
    ctx.stroke();
  });
}

/** The colours each ball comes with. */
export const BALL_COLORS: Record<StepsBall, BeatStepsLook["ballColors"]> = {
  swirl: ["#0a35a0", "#38f3e0", "#ff5fb0"],
  lightning: ["#1b0c52", "#7a9bff", "#ffffff"],
  fire: ["#2a0a04", "#ff7a18", "#fff0a0"],
  ice: ["#0c4fb4", "#5cc4ff", "#f2fcff"],
  disco: ["#3a2606", "#f0b040", "#fff6d8"],
  photo: ["#5a1fb0", "#ff3fa4", "#ffffff"],
  chrome: ["#e8ecf4", "#a9c8ff", "#ffffff"],
  gold: ["#ffbe3d", "#ffd98a", "#fff6d8"],
  rainbow: ["#ff3f7e", "#ffd23c", "#38c8ff"],
  bubble: ["#cfeaff", "#8fd0ff", "#ffd0f4"],
  pearl: ["#fff4ee", "#ffd6e6", "#d6e6ff"],
  cricket: ["#8f0f18", "#ff8a6a", "#f4ecdd"],
  gem: ["#c2274a", "#ff6a86", "#ffe3ea"],
};

/** A small round picture of the ball for buttons. */
export function ballThumb(factory: SurfaceFactory, d: number, look: Pick<BeatStepsLook, "ball" | "ballColors">): Surface {
  const s = factory(d, d);
  const light: BallLight = { color: WHITE, amount: 0.2, level: 0.5 };
  if (look.ball === "ice") drawIce(s.ctx, d / 2, d / 2, d / 2 - 1, look, 0.4, 0.5, light);
  else paintBall(s, d, look, 0.5, 0.6, 1, light);
  return s;
}
