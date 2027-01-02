/** Pictures painted by code for the 3D "Beat Steps" scene: walls, wood, the patterns of the balls. No files to load. */
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, type Texture } from "three";
import { mix, noise3, rgb, type Rgb } from "@/lib/engine/beat-steps-ball";
import { rnd } from "@/lib/engine/beat-steps-path";
import type { BeatStepsLook } from "@/lib/engine/types";
import { finish, type Work } from "./names/work";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const TAU = Math.PI * 2;

export function canvas2d(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d")!;
}

export function fromCanvas(c: HTMLCanvasElement, color: boolean): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

/** Noise that repeats without a seam: `n` cells over the picture. */
function* tileWork(size: number, n: number, seed: number): Work<Float32Array> {
  const grid = new Float32Array(n * n);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd(seed, i);
  const out = new Float32Array(size * size);
  const at = (x: number, y: number) => grid[(y % n) * n + (x % n)];
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * n;
    const y0 = Math.floor(fy);
    let v = fy - y0;
    v = v * v * (3 - 2 * v);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * n;
      const x0 = Math.floor(fx);
      let u = fx - x0;
      u = u * u * (3 - 2 * u);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * u;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * u;
      out[y * size + x] = a + (b - a) * v;
    }
    if (y % 64 === 63) yield;
  }
  return out;
}

/** Several layers of it, 0..1. */
type Layers = readonly (readonly [number, number])[];
const rough = (size: number, layers: Layers, seed: number): Float32Array => finish(roughWork(size, layers, seed));
function* roughWork(size: number, layers: Layers, seed: number): Work<Float32Array> {
  const out = new Float32Array(size * size);
  for (const [i, [n, a]] of layers.entries()) {
    const t = yield* tileWork(size, n, seed + i);
    for (let k = 0; k < out.length; k++) out[k] += t[k] * a;
  }
  return out;
}

type Dot = (x: number, y: number, i: number) => Rgb | number;
const paint = (size: number, height: number, at: Dot): HTMLCanvasElement => finish(paintWork(size, height, at));
function* paintWork(size: number, height: number, at: Dot): Work<HTMLCanvasElement> {
  const ctx = canvas2d(size, height);
  const img = ctx.createImageData(size, height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < size; x++, i++) {
      const v = at(x, y, i);
      const o = i * 4;
      if (typeof v === "number") img.data[o] = img.data[o + 1] = img.data[o + 2] = v * 255;
      else [img.data[o], img.data[o + 1], img.data[o + 2]] = v;
      img.data[o + 3] = 255;
    }
    if (y % 32 === 31) yield;
  }
  ctx.putImageData(img, 0, 0);
  return ctx.canvas;
}

export interface WallPaper {
  map: Texture | null;
  bump: Texture;
  glow: Texture | null;
  /** World units one tile covers. */
  units: [number, number];
  depth: number;
  roughness: number;
}

const N = 512;

export function plaster(): WallPaper {
  const h = rough(N, [[6, 0.34], [17, 0.26], [47, 0.2], [128, 0.2]], 11);
  return {
    map: fromCanvas(paint(N, N, (_x, _y, i) => 0.86 + (h[i] - 0.5) * 0.24), true),
    bump: fromCanvas(paint(N, N, (_x, _y, i) => clamp(h[i], 0, 1)), false),
    glow: null,
    units: [5, 5],
    depth: 2.2,
    roughness: 0.82,
  };
}

export function bricks(): WallPaper {
  const grain = rough(N, [[9, 0.3], [40, 0.35], [128, 0.35]], 23);
  const [cols, rows] = [5, 14];
  const cell = (x: number, y: number, i: number) => {
    const row = Math.floor((y / N) * rows);
    const u = (x / N) * cols + (row % 2) * 0.5;
    const [fu, fv] = [(u % 1) * (N / cols), (((y / N) * rows) % 1) * (N / rows)];
    const edge = Math.min(fu, N / cols - fu, fv, N / rows - fv) + (grain[i] - 0.5) * 5;
    return { on: clamp((edge - 1.6) / 2.4, 0, 1), one: rnd(77, row, Math.floor(u) % cols) };
  };
  return {
    map: fromCanvas(
      paint(N, N, (x, y, i) => {
        const { on, one } = cell(x, y, i);
        const v = (0.66 + 0.34 * one) * (0.8 + 0.4 * grain[i]);
        const brick: Rgb = [255 * v, 236 * v * (0.93 + 0.07 * one), 225 * v * (0.9 + 0.1 * one)];
        return mix([232 * (0.7 + 0.3 * grain[i]), 226 * (0.7 + 0.3 * grain[i]), 218 * (0.7 + 0.3 * grain[i])], brick, on);
      }),
      true,
    ),
    bump: fromCanvas(paint(N, N, (x, y, i) => clamp(cell(x, y, i).on * 0.7 + grain[i] * 0.3, 0, 1)), false),
    glow: null,
    units: [5.2, 5.4],
    depth: 5,
    roughness: 0.88,
  };
}

/** Planks for a wall, or one board for a step. */
export const planks = (boards: number): WallPaper => finish(planksWork(boards));
export function* planksWork(boards: number): Work<WallPaper> {
  const fine = yield* roughWork(N, [[4, 0.5], [60, 0.25], [160, 0.25]], 31);
  const wander = yield* tileWork(N, 4, 44);
  const at = (x: number, y: number, i: number) => {
    const b = Math.floor((y / N) * boards);
    const fv = (((y / N) * boards) % 1) * (N / boards);
    const gap = boards > 1 ? clamp(Math.min(fv, N / boards - fv) / 2.5, 0, 1) : 1;
    // The grain: long lines that wander.
    const q = ((y + 34 * wander[i] + b * 57) / 9) % 1;
    const line = 0.5 + 0.5 * Math.sin(q * TAU + 2.2 * fine[i]);
    return { gap, line, one: rnd(5, b) };
  };
  const map = yield* paintWork(N, N, (x, y, i) => {
    const { gap, line, one } = at(x, y, i);
    const v = (0.62 + 0.2 * one + 0.2 * line + 0.12 * (fine[i] - 0.5)) * (0.25 + 0.75 * gap);
    return [255 * v, 238 * v, 216 * v];
  });
  const bump = yield* paintWork(N, N, (x, y, i) => {
    const { gap, line } = at(x, y, i);
    return clamp(gap * 0.75 + line * 0.12 + fine[i] * 0.12, 0, 1);
  });
  return {
    map: fromCanvas(map, true),
    bump: fromCanvas(bump, false),
    glow: null,
    units: [6, 6],
    depth: 3,
    roughness: 0.62,
  };
}

/** Soft colours running into each other, as on a CD. */
export function rainbowMetal(): Texture {
  const [w, h] = [256, 128];
  const t = fromCanvas(
    paint(w, h, (x, y) => {
      const q = (x / w) * TAU + Math.sin((y / h) * TAU) * 0.9 + 0.5 * Math.sin((x / w) * TAU * 2);
      const v = (k: number) => 255 * (0.77 + 0.23 * Math.sin(q + k));
      return [v(0), v(2.1), v(4.2)];
    }),
    true,
  );
  return t;
}

/** Thin glowing lines on black. */
export function neonGrid(): WallPaper {
  const ctx = canvas2d(N, N);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, N, N);
  const lines = 5;
  for (const [w, a] of [[16, 0.05], [9, 0.1], [5, 0.25], [2.2, 1]]) {
    ctx.lineWidth = w;
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    for (let i = 0; i <= lines; i++) {
      const p = (i / lines) * N;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, N);
      ctx.moveTo(0, p);
      ctx.lineTo(N, p);
      ctx.stroke();
    }
  }
  const flat = canvas2d(4, 4);
  flat.fillStyle = "#888";
  flat.fillRect(0, 0, 4, 4);
  return { map: null, bump: fromCanvas(flat.canvas, false), glow: fromCanvas(ctx.canvas, true), units: [4, 4], depth: 0, roughness: 0.35 };
}

export function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.85, y - s * 1.1, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.85, y - s * 1.1, x + s * 1.5, y - s * 0.1, x, y + s * 0.9);
  ctx.closePath();
}

/** Wallpaper with hearts, darker than the wall around them. */
export function hearts(): WallPaper {
  const p = plaster();
  const ctx = canvas2d(N, N);
  ctx.drawImage(p.map!.image as HTMLCanvasElement, 0, 0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const [x, y] = [((i + (j % 2) * 0.5 + 0.25) * N) / 4, ((j + 0.5) * N) / 4];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((rnd(3, i, j) - 0.5) * 0.7);
      heartPath(ctx, 0, 0, 11 + 7 * rnd(4, i, j));
      ctx.fillStyle = `rgba(0,0,0,${0.32 + 0.2 * rnd(6, i, j)})`;
      ctx.fill();
      ctx.restore();
    }
  return { ...p, map: fromCanvas(ctx.canvas, true), units: [7, 7] };
}

/* ------------------------------------------------------------------ */
/* Balls                                                               */
/* ------------------------------------------------------------------ */

const SEAM: Rgb = [40, 6, 8];
const LEATHER: Rgb = [26, 2, 5];
const THREAD: Rgb = [150, 120, 100];
/** Heights of the rows of stitches beside the join, in radians. */
const ROWS = [0.062, 0.128, 0.194];
/** A real cricket ball: grained leather in the first colour, and around it a raised seam with three rows of stitches on each side in the third. */
export const cricketSkin = (look: Pick<BeatStepsLook, "ballColors">): { map: Texture; bump: Texture } => finish(cricketWork(look));
export function* cricketWork(look: Pick<BeatStepsLook, "ballColors">): Work<{ map: Texture; bump: Texture }> {
  const [A, , C] = look.ballColors.map(rgb);
  const [w, h] = [1024, 512];
  const [map, bump] = [canvas2d(w, h), canvas2d(w, h)];
  const [color, high] = [map.createImageData(w, h), bump.createImageData(w, h)];
  const dark = mix(A, LEATHER, 0.3);
  const stitches = 86;
  for (let y = 0, i = 0; y < h; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / h) * Math.PI;
    const far = Math.abs(lat);
    const band = clamp((0.235 - far) / 0.02, 0, 1);
    const join = clamp((0.016 - far) / 0.007, 0, 1);
    for (let x = 0; x < w; x++, i++) {
      const lon = ((x + 0.5) / w) * TAU;
      const [px, py, pz] = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
      const grain = noise3(px * 46, py * 46, pz * 46) - 0.5;
      const worn = noise3(px * 3 + 2, py * 3, pz * 3) - 0.35;
      const vein = noise3(px * 15, py * 15 + 5, pz * 15) - 0.5;
      let c = mix(A, LEATHER, clamp(0.1 + 0.34 * worn + 0.24 * grain + 0.14 * vein, 0, 0.6));
      let z = 0.45 + 0.16 * grain + 0.1 * vein + 0.12 * band - 0.3 * join;
      if (band > 0) c = mix(c, dark, band * 0.6);
      if (join > 0) c = mix(c, SEAM, join * 0.9);
      for (let n = 0; n < ROWS.length; n++) {
        const d = (far - ROWS[n]) / 0.03;
        if (Math.abs(d) > 1.1) continue;
        // Each stitch leans a little, and the rows are out of step.
        const s = (((lon / TAU) * stitches + Math.sign(lat) * d * 0.16 + n * 0.5) % 1 + 1) % 1;
        const q = Math.hypot(Math.max(0, Math.abs(s - 0.5) - 0.2) / 0.17, Math.max(0, Math.abs(d) - 0.35) / 0.55);
        const k = clamp((1 - q) * 3.2, 0, 1);
        if (k > 0) c = mix(c, mix(C, THREAD, clamp(q - 0.25, 0, 1) * 0.7), k);
        z += 0.36 * k;
      }
      const o = i * 4;
      [color.data[o], color.data[o + 1], color.data[o + 2]] = c;
      high.data[o] = high.data[o + 1] = high.data[o + 2] = clamp(z, 0, 1) * 255;
      color.data[o + 3] = high.data[o + 3] = 255;
    }
    if (y % 4 === 3) yield;
  }
  map.putImageData(color, 0, 0);
  bump.putImageData(high, 0, 0);
  return { map: fromCanvas(map.canvas, true), bump: fromCanvas(bump.canvas, false) };
}

/** The pattern that runs around a ball, and how much of it glows by itself. */
export function ballSkin(look: Pick<BeatStepsLook, "ball" | "ballColors">): { map: Texture; glow: Texture } {
  const [A, B, C] = look.ballColors.map(rgb);
  const [w, h] = [384, 192];
  const map: Rgb[] = new Array(w * h);
  const light: Rgb[] = new Array(w * h);
  const K: Rgb = [0, 0, 0];
  // Cut stone: every point belongs to the closest of these.
  const cuts = look.ball === "gem" ? Array.from({ length: 150 }, (_, i) => {
    // Evenly over the ball, a little out of line.
    const q = clamp(1 - (2 * (i + 0.5)) / 150 + 0.02 * (rnd(9, 1, i) - 0.5), -1, 1);
    const a = i * 2.39996 + 0.35 * rnd(9, 2, i);
    const s = Math.sqrt(1 - q * q);
    return [s * Math.cos(a), q, s * Math.sin(a), rnd(9, 3, i)];
  }) : [];
  for (let y = 0, i = 0; y < h; y++) {
    const lat = (y / h) * Math.PI;
    for (let x = 0; x < w; x++, i++) {
      const lon = (x / w) * TAU;
      const [px, py, pz] = [Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
      if (look.ball === "rainbow") {
        // Bands of all colours, from one pole to the other.
        const list = [A, mix(A, B, 0.5), B, mix(B, C, 0.5), C, mix(C, A, 0.5)];
        const q = ((py * 0.5 + 0.5) * 6 + 0.12 * Math.sin(lon * 3) + 6) % 6;
        const k = Math.floor(q);
        map[i] = mix(list[k % 6], list[(k + 1) % 6], clamp((q - k - 0.82) / 0.18, 0, 1));
        light[i] = mix(K, map[i], 0.2);
        continue;
      }
      if (look.ball === "gem") {
        // With a light stripe around its middle.
        let [best, tone] = [-2, 0];
        for (const s of cuts) {
          const d = s[0] * px + s[1] * py + s[2] * pz;
          if (d > best) [best, tone] = [d, s[3]];
        }
        const line = clamp((0.17 - Math.abs(py)) / 0.02, 0, 1);
        map[i] = mix(mix(mix(A, K, 0.35), B, tone ** 1.5), C, line);
        light[i] = mix(K, map[i], 0.34 + 0.2 * line);
        continue;
      }
      const wx = noise3(px * 1.7 + 4, py * 1.7, pz * 1.7) - 0.5;
      const wy = noise3(px * 1.7, py * 1.7 + 9, pz * 1.7) - 0.5;
      if (look.ball === "lightning") {
        const v = Math.abs(noise3(px * 3.1 + wx * 3, py * 3.1 + wy * 3, pz * 3.1) - 0.5) + 0.35 * Math.abs(noise3(px * 7, py * 7, pz * 7) - 0.5);
        const k = Math.pow(clamp(1 - v * 6.5, 0, 1), 2);
        map[i] = mix(mix(A, K, 0.45), B, k);
        light[i] = mix(K, mix(B, C, k), k);
      } else if (look.ball === "fire") {
        const v = clamp((noise3(px * 2.4 + wx * 2.6, py * 2.4 + wy * 2.6, pz * 2.4) * 0.7 + noise3(px * 6, py * 6, pz * 6) * 0.3 - 0.36) * 3.4, 0, 1);
        map[i] = mix(A, B, v);
        light[i] = mix(mix(K, B, v * 0.9), C, Math.pow(v, 3) * 0.7);
      } else {
        // Glass with two colours swirled into it.
        const v = Math.sin((px * 1.4 + py * 2.4 + wx * 4.6 + wy * 3) * 3.4) * 0.5 + 0.5;
        const v2 = Math.sin((pz * 2.2 - py * 1.6 + wy * 5) * 3.1) * 0.5 + 0.5;
        const [k, k2] = [Math.pow(v, 5), Math.pow(v2, 9)];
        map[i] = mix(mix(A, B, k), C, k2 * 0.9);
        light[i] = mix(K, map[i], 0.12 + 0.55 * Math.max(k, k2));
      }
    }
  }
  return { map: fromCanvas(paintList(w, h, map), true), glow: fromCanvas(paintList(w, h, light), true) };
}

const paintList = (w: number, h: number, list: Rgb[]) => paint(w, h, (_x, _y, i) => list[i]);

/** A row of brightness values along a rail, changed for every picture. */
export function lightRow(n: number): DataTexture {
  const t = new DataTexture(new Uint8Array(n * 4).fill(255), n, 1, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A soft round light on black (it is added to what is behind it). */
export function softDot(): Texture {
  const ctx = canvas2d(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 10; i++) {
    const v = Math.round(255 * Math.pow(1 - i / 10, 1.5));
    g.addColorStop(i / 10, `rgb(${v},${v},${v})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return fromCanvas(ctx.canvas, true);
}

/** The view through a window in the wall: a night with a moon, or a sunny day. */
export function windowView(night: boolean, seed: number): Texture {
  const ctx = canvas2d(192, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  if (night) [["#0b1440", 0], ["#27408f", 0.6], ["#6a63b8", 1]].forEach(([c, k]) => g.addColorStop(k as number, c as string));
  else [["#3aa6ff", 0], ["#a8e2ff", 0.65], ["#fff3cf", 1]].forEach(([c, k]) => g.addColorStop(k as number, c as string));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 192, 256);
  if (night) {
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.7 * rnd(seed, 1, i)})`;
      ctx.fillRect(rnd(seed, 2, i) * 192, rnd(seed, 3, i) * 170, 2, 2);
    }
    ctx.fillStyle = "#fff6d8";
    ctx.beginPath();
    ctx.arc(135, 62, 22, 0, TAU);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    for (const [x, y, r] of [[50, 70, 20], [74, 62, 26], [100, 72, 18], [140, 118, 14], [156, 112, 18]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }
  // Hills.
  ctx.fillStyle = night ? "#101a3c" : "#5dbb63";
  ctx.beginPath();
  ctx.moveTo(0, 256);
  for (let x = 0; x <= 192; x += 6) ctx.lineTo(x, 214 + 14 * Math.sin(x / 34 + seed) + 6 * Math.sin(x / 13));
  ctx.lineTo(192, 256);
  ctx.fill();
  return fromCanvas(ctx.canvas, true);
}
