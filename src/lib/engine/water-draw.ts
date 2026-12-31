/**
 * Draws the water of a "Water drops" reel over the finished photo. Everything follows from the time
 * alone (nothing is simulated picture by picture), so the preview, a jump on the timeline and the
 * export show the same rings. The graphics chip does it (client/water-gl); without one, or in tests,
 * the same formulas run here, slower.
 */
import type { Surface } from "./canvas";
import type { RenderEnv } from "./compositor";
import type { Clip } from "./types";
import { waterScene, type WaterDrop } from "./water";

/** Seconds until the last ring of a drop is gone. */
export const DROP_LIFE = 3;
export const MAX_DROPS = 24;
/** Seconds a drop is seen falling. */
const FALL = 0.22;
const TAU = Math.PI * 2;

/** What one picture of the water needs. Lengths are in the shorter side of the frame. */
export interface WaterFrame {
  /** Size of the frame. */
  w: number;
  h: number;
  /** How far the slope of the water bends the picture, and how much light it catches. */
  bend: number;
  shine: number;
  /** 0 = the photo is perfectly still. */
  float: number;
  /** The whole picture's drift. */
  dx: number;
  dy: number;
  /** Share of the picture kept, so the drift never shows its edge. */
  keep: number;
  /** Where the four slow waves of the resting water are. */
  slow: [number, number, number, number];
  /** x, y, age, height, and width, size, for each drop. */
  drops: { x: number; y: number; age: number; p: number; s: number; z: number }[];
}

export interface WaterGL {
  /** The picture under the water; null when it can't be drawn right now (the photo is then shown as it is). */
  draw(photo: CanvasImageSource, f: WaterFrame, best: boolean): CanvasImageSource | null;
}
let gl: WaterGL | null = null;
export const setWaterGL = (g: WaterGL | null) => void (gl = g);
export const waterGL = () => gl;

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Everything about the water at a moment. */
export function waterFrame(clip: Clip, clips: readonly Clip[], t: number, W: number, H: number): WaterFrame {
  const water = clip.fx!.water!;
  const { drops, start, end } = waterScene(clip, clips);
  const m = Math.min(W, H);
  const k = Math.min(1, Math.max(0, water.strength)) * Math.min(1.5, Math.max(0, clip.fx!.intensity));
  const flo = Math.max(0, water.float);
  const length = Math.max(1, end - start);
  /** A slow swing that is back where it started at the end of the reel. */
  const swing = (speed: number) => (TAU * Math.max(1, Math.round((speed * length) / TAU)) * (t - start)) / length;
  // The rings are gone when the reel starts over.
  const calm = water.loop ? step(0, 0.5, end - t) : 1;
  const live = k > 0 ? drops.filter((d) => t > d.t && t - d.t < DROP_LIFE).slice(-MAX_DROPS) : [];
  // Each drop pushes the photo down by a hair.
  let push = 0;
  for (const d of live) push += Math.min(1, d.p) * step(0, 0.05, t - d.t) * Math.exp(-(t - d.t) / 0.2);
  return {
    w: W,
    h: H,
    bend: 0.0465 * k,
    shine: k > 0 ? 0.3 + k : 0,
    float: flo,
    dx: flo * 0.0022 * Math.sin(swing(0.75)),
    dy: flo * (0.003 * Math.sin(swing(0.55)) - 0.0016 * Math.min(1.3, push) * calm),
    keep: 1 - 0.013 * flo,
    slow: [swing(0.9), swing(0.72), swing(0.99), swing(0.63)],
    drops: live.map((d) => ({ x: (d.x * W) / m, y: (d.y * H) / m, age: t - d.t, p: d.p * calm, s: d.s, z: d.z * water.size })),
  };
}

/** The slope of one drop's rings at a distance from it, in its own size. */
export function ringSlope(r: number, age: number, p: number, s: number): number {
  const lam = 0.085 * (0.7 + 0.6 * s);
  const x = r - 0.34 * (0.75 + 0.5 * s) * age;
  const tail = lam * (1.1 + 2.6 * step(0, 0.9, age));
  const env = x > 0 ? Math.exp(-((x / (lam * 0.55)) ** 2)) : Math.exp(-((x / tail) ** 2));
  const a = p * Math.exp(-age * 1.75) * step(0, 0.16, age) * (1 - step(DROP_LIFE - 0.6, DROP_LIFE, age));
  return (((a / Math.sqrt(1 + r * 9)) * step(0, lam * 0.55, r + lam * 0.12) * env * Math.cos((TAU / lam) * x) * TAU) / lam) * 0.055;
}

/** The bend and the light at a place: [bend x, bend y, slope x, slope y]. */
function waterAt(f: WaterFrame, x: number, y: number, out: Float64Array) {
  const [a, b, c, d] = f.slow;
  const [qx, qy] = [x * 6, y * 6];
  let sx = f.float * 0.1 * (Math.cos(qx * 1.1 + a) + 0.7 * Math.cos(qx * 0.6 + qy * 0.9 - b));
  let sy = f.float * 0.1 * (Math.cos(qy - c) + 0.7 * Math.cos(qy * 0.7 - qx * 0.8 + d));
  let [bx, by] = [sx, sy];
  for (const o of f.drops) {
    const [ex, ey] = [x - o.x, y - o.y];
    const r = Math.hypot(ex, ey) + 1e-5;
    const g = ringSlope(r / o.z, o.age, o.p, o.s);
    sx += (ex / r) * g;
    sy += (ey / r) * g;
    bx += (ex / r) * g * o.z;
    by += (ey / r) * g * o.z;
  }
  out[0] = bx;
  out[1] = by;
  out[2] = sx;
  out[3] = sy;
}

const L = (() => {
  const n = Math.hypot(-0.55, -0.75, 0.62);
  return [-0.55 / n, -0.75 / n, 0.62 / n];
})();
const HALF = (() => {
  const n = Math.hypot(L[0], L[1], L[2] + 1);
  return [L[0] / n, L[1] / n, (L[2] + 1) / n];
})();
const REST = HALF[2] ** 60;

/** The same picture as the graphics chip makes, worked out here. */
export function drawWaterFlat(target: Surface, f: WaterFrame) {
  const { ctx, width: W, height: H } = target;
  const from = ctx.getImageData(0, 0, W, H);
  const src = from.data;
  const to = ctx.createImageData(W, H);
  const dst = to.data;
  const m = Math.min(W, H);
  const at = new Float64Array(4);
  const mirror = (i: number, n: number) => {
    const j = ((i % (2 * n)) + 2 * n) % (2 * n);
    return j < n ? j : 2 * n - 1 - j;
  };
  const pick = (x: number, y: number, c: number) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - x0, y - y0];
    const p = (i: number, j: number) => src[(mirror(j, H) * W + mirror(i, W)) * 4 + c];
    return (p(x0, y0) * (1 - u) + p(x0 + 1, y0) * u) * (1 - v) + (p(x0, y0 + 1) * (1 - u) + p(x0 + 1, y0 + 1) * u) * v;
  };
  for (let j = 0, i = 0; j < H; j++)
    for (let k = 0; k < W; k++, i += 4) {
      const [x, y] = [(k + 0.5) / m, (j + 0.5) / m];
      waterAt(f, x, y, at);
      const [ox, oy] = [-at[0] * f.bend, -at[1] * f.bend];
      const px = ((x + f.dx + ox) * m - W / 2) * f.keep + W / 2 - 0.5;
      const py = ((y + f.dy + oy) * m - H / 2) * f.keep + H / 2 - 0.5;
      const [cx, cy] = [ox * m * 0.1, oy * m * 0.1];
      let r = pick(px + cx, py + cy, 0) / 255;
      let g = pick(px, py, 1) / 255;
      let b = pick(px - cx, py - cy, 2) / 255;
      const [nx, ny] = [-at[2] * f.bend * 41.7, -at[3] * f.bend * 41.7];
      const n = Math.hypot(nx, ny, 1);
      const lit = 1 + ((nx * L[0] + ny * L[1] + L[2]) / n - L[2]) * 0.55 * f.shine;
      const sp = Math.max(0, Math.max(0, (nx * HALF[0] + ny * HALF[1] + HALF[2]) / n) ** 60 - REST);
      [r, g, b] = [r * lit, g * lit, b * lit];
      const add = sp * (0.8 - 0.5 * step(0.25, 0.9, r * 0.3 + g * 0.59 + b * 0.11)) * f.shine;
      dst[i] = (r + add) * 255 + 0.5;
      dst[i + 1] = (g + add) * 255 + 0.5;
      dst[i + 2] = (b + add) * 255 + 0.5;
      dst[i + 3] = 255;
    }
  ctx.putImageData(to, 0, 0);
}

/** The clear drop in the moment before it touches: it gets smaller as it falls away from the viewer. */
function drawFalling(target: Surface, photo: Surface, d: WaterDrop, t: number, size: number) {
  const { ctx, width: W, height: H } = target;
  const m = Math.min(W, H);
  const f = (d.t - t) / FALL;
  const r = m * (0.0096 + 0.024 * f) * (0.7 + 0.5 * Math.min(1, d.p)) * size;
  const [x, y] = [d.x * W, d.y * H - f * f * m * 0.09];
  ctx.save();
  ctx.globalAlpha = Math.min(1, (1 - f) * 3);
  // Its shadow comes closer to it until both meet.
  const [sx, sy] = [x + r * (0.35 + 0.8 * f), y + r * (0.8 + 2 * f)];
  const shade = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 1.35);
  shade.addColorStop(0, "rgba(0,0,0,.26)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(sx - r * 1.4, sy - r * 1.4, r * 2.8, r * 2.8);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.save();
  ctx.clip();
  // A drop shows what is behind it upside down.
  ctx.translate(x, y);
  ctx.scale(-0.55, -0.55);
  ctx.drawImage(photo.canvas, -x, -y, W, H);
  ctx.restore();
  const g = ctx.createRadialGradient(x - r * 0.1, y - r * 0.1, r * 0.3, x, y, r);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.8, "rgba(10,20,30,.22)");
  g.addColorStop(1, "rgba(255,255,255,.55)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.95)";
  ctx.beginPath();
  ctx.ellipse(x - r * 0.36, y - r * 0.42, r * 0.24, r * 0.15, -0.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function renderWater(target: Surface, clip: Clip, t: number, env: RenderEnv, clips: readonly Clip[]) {
  const water = clip.fx?.water;
  if (!water) return;
  const { ctx, width: W, height: H } = target;
  const f = waterFrame(clip, clips, t, W, H);
  const falling = f.shine > 0 ? waterScene(clip, clips).drops.filter((d) => d.fall && d.t >= t && d.t - t < FALL) : [];
  // Nothing moves: the photo stays exactly as it is.
  if (!f.float && !f.drops.length && !falling.length) return;
  let photo: Surface | null = null;
  if (falling.length) {
    photo = env.pool.acquire();
    photo.ctx.drawImage(target.canvas, 0, 0);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  if (f.float || f.drops.length) {
    if (gl) {
      const picture = gl.draw(target.canvas, f, env.quality === "export");
      if (picture) ctx.drawImage(picture, 0, 0, W, H);
    } else drawWaterFlat(target, f);
  }
  for (const d of falling) drawFalling(target, photo!, d, t, water.size);
  ctx.restore();
}
