/**
 * Draws a "Beat Steps" reel: the wall and the light on it, the steps, the ball and what every hit does.
 *
 * Everything follows from the time alone (a spark is worked out from the hit it was born at), so a frame
 * looks the same in the preview, after a jump and in the export. Canvas 2D, no blur filters: soft light
 * is drawn with gradients, and the light on the wall is one small picture multiplied over it.
 *
 * With the look's style "3d" the wall, the steps, the rails and the ball come from a real 3D scene
 * (beat-steps-3d.ts) and only what the hits throw around is drawn here, seen through the same camera.
 */
import { artAt } from "./beat-steps-art";
import { bandOf, dot3, flatLook, inBand, steps3D, WALL3, type Art3, type Band, type Block3, type Frame3, type Light3, type Panel3, type Rail3, type Sign3, type Slab3, type Toy3, type Toys3, type V3, type View3 } from "./beat-steps-3d";
import { seenAt } from "./beat-steps-camera";
import { stepsScene, type StepsScene } from "./beat-steps-scene";
import { signAt, signOf } from "./beat-steps-signs";
import { css, drawIce, mix, paintBall, rgb, WHITE, type Rgb } from "./beat-steps-ball";
import { drawnLook, toysOf } from "./beat-steps-figures";
import { goesUp, ballAt, cameraAt, lastStepAt, lastStepOf, lines, missAt, railLight, railSpan, rnd, slowTime, smooth, type Ending, type Step, STEP_H, type StepsLayout, WORD_H, zoomOf } from "./beat-steps-path";
import { glowAt, lightAt, lookAt } from "./beat-steps-toy-pose";
import { TILE_H } from "./beat-steps-throw";
import { cropTo, floorOf, hiddenOf, pairOf, piecesAt, placeOf, secondLook, stepColors } from "./beat-steps-story";
import { placesIn } from "./beat-steps-place";
import { resetCtx, sideSurface, type Ctx, type Surface, type SurfaceFactory } from "./canvas";
import type { RenderEnv } from "./compositor";
import { fontStack } from "./fonts";
import { lightEnvelope } from "./lights";
import { hashString } from "./random";
import type { BeatStepsLook, Clip, StepsKind } from "./types";

/** The words on the steps, for document.fonts.load (they must be there before the first frame). */
export const STEPS_FONT = '800 48px "Montserrat"';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const TAU = Math.PI * 2;
const BLACK: Rgb = [0, 0, 0];

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

/** Looks at the wall from a little above, so the tops of the steps are seen. */
interface Eye {
  W: number;
  H: number;
  /** Pixels per unit on the wall, in the middle of the picture. */
  unit: number;
  px(x: number, y: number, z?: number): [number, number];
  /** Pixels per unit at this place. */
  scale(x: number, y: number, z?: number): number;
  /** Where the wall is. */
  wall: number;
}

/** How far the wall is behind the ball's way. */
const WALL = -1.05;
/** The light comes from the upper right: a shadow on the wall lies this far off for each unit in front of it. */
const SHADE: [number, number] = [-0.95, -0.72];

/** The same eye for something that leans: what is given straight up is turned around (cx, cy) first. */
function leaning(eye: Eye, cx: number, cy: number, tilt: number): Eye {
  if (!tilt) return eye;
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  const turn = (x: number, y: number): [number, number] => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  return {
    ...eye,
    px: (x, y, z) => eye.px(...turn(x, y), z),
    scale: (x, y, z) => eye.scale(...turn(x, y), z),
  };
}

function eyeAt(cam: { x: number; y: number; view: number }, W: number, H: number): Eye {
  const dist = cam.view * 1.866;
  const above = cam.view * 0.4;
  const far = Math.hypot(dist, above);
  const [s, c] = [above / far, dist / far];
  const F = (H / cam.view) * far;
  const depth = (y: number, z: number) => far - (y - cam.y) * s - z * c;
  return {
    W,
    H,
    unit: H / cam.view,
    px(x, y, z = 0) {
      const k = F / Math.max(0.5, depth(y, z));
      return [W / 2 + (x - cam.x) * k, H / 2 - ((y - cam.y) * c - z * s) * k];
    },
    scale: (_x, y, z = 0) => F / Math.max(0.5, depth(y, z)),
    wall: WALL,
  };
}

/** The same eye as the camera of the 3D scene. */
function eyeOf(v: View3, view: number, W: number, H: number): Eye {
  const F = H / 2 / Math.tan(v.fov / 2);
  const to = (x: number, y: number, z: number): V3 => [x - v.pos[0], y - v.pos[1], z - v.pos[2]];
  return {
    W,
    H,
    unit: H / view,
    px(x, y, z = 0) {
      const p = to(x, y, z);
      const k = F / Math.max(0.5, dot3(p, v.fwd));
      return [W / 2 + dot3(p, v.right) * k, H / 2 - dot3(p, v.up) * k];
    },
    scale: (x, y, z = 0) => F / Math.max(0.5, dot3(to(x, y, z), v.fwd)),
    wall: WALL3,
  };
}

/* ------------------------------------------------------------------ */
/* Soft light                                                          */
/* ------------------------------------------------------------------ */

function glow(ctx: Ctx, x: number, y: number, rx: number, ry: number, c: Rgb, a: number) {
  if (a <= 0.004 || rx < 1 || ry < 1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, css(c, a));
  g.addColorStop(0.22, css(c, a * 0.62));
  g.addColorStop(0.5, css(c, a * 0.22));
  g.addColorStop(0.78, css(c, a * 0.05));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}

/** One soft puff per colour, drawn many times (powder). */
const puffs = new Map<string, Surface>();
function puff(factory: SurfaceFactory, c: Rgb): Surface {
  const key = css(c);
  let s = puffs.get(key);
  if (!s) {
    if (puffs.size > 24) puffs.clear();
    s = factory(96, 96);
    const g = s.ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, css(c, Math.pow(1 - i / 8, 1.7)));
    s.ctx.fillStyle = g;
    s.ctx.fillRect(0, 0, 96, 96);
    puffs.set(key, s);
  }
  return s;
}

/** A line of light: a wide faint one, a brighter one, and a white middle. The path is already set. */
function lightLine(ctx: Ctx, width: number, c: Rgb, a: number, core = 0.75) {
  for (const [w, al, col] of [
    [width * 5.5, 0.1, c],
    [width * 2.6, 0.32, c],
    [width, 1, mix(c, WHITE, core)],
  ] as const) {
    ctx.lineWidth = Math.max(0.5, w);
    ctx.strokeStyle = css(col, al * a);
    ctx.stroke();
  }
}

function boltPath(x0: number, y0: number, x1: number, y1: number, rand: (i: number) => number): number[] {
  let pts = [x0, y0, x1, y1];
  let n = 0;
  for (let k = 0; k < 4; k++) {
    const next = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) {
      const [ax, ay, bx, by] = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1]];
      const o = (rand(n++) - 0.5) * 0.5;
      next.push((ax + bx) / 2 - (by - ay) * o, (ay + by) / 2 + (bx - ax) * o, bx, by);
    }
    pts = next;
  }
  return pts;
}
function trace(ctx: Ctx, pts: number[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
}

/* ------------------------------------------------------------------ */
/* The wall                                                            */
/* ------------------------------------------------------------------ */

const TILE = 640;
/** World units one tile is wide. */
const TILE_UNITS = 6;
const tiles = new Map<string, Surface>();

/** Adds smooth random values that repeat after `n` cells to an N × N picture, `amount` strong. */
function addNoise(out: Float32Array, N: number, n: number, seed: number, amount: number) {
  const v = Float32Array.from({ length: n * n }, (_, i) => rnd(seed, i));
  // The same for every row and column: cell, next cell, and how far between them.
  const cell = new Int32Array(N);
  const next = new Int32Array(N);
  const part = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const at = (i / N) * n;
    cell[i] = Math.floor(at);
    next[i] = (cell[i] + 1) % n;
    const q = at - cell[i];
    part[i] = q * q * (3 - 2 * q);
  }
  for (let y = 0; y < N; y++) {
    const top = cell[y] * n;
    const low = next[y] * n;
    const w = part[y];
    for (let x = 0; x < N; x++) {
      const u = part[x];
      const a = v[top + cell[x]] + (v[top + next[x]] - v[top + cell[x]]) * u;
      const b = v[low + cell[x]] + (v[low + next[x]] - v[low + cell[x]]) * u;
      out[y * N + x] += (a + (b - a) * w) * amount;
    }
  }
}

/** Plaster or bricks in light grey, lit from the top left; it repeats in both directions. */
function wallTile(factory: SurfaceFactory, brick: boolean): Surface {
  const key = brick ? "brick" : "plaster";
  const hit = tiles.get(key);
  if (hit) return hit;
  const N = TILE;
  const height = new Float32Array(N * N);
  const tone = new Float32Array(N * N);
  const rough = new Float32Array(N * N);
  ([[5, 0.4], [13, 0.27], [37, 0.17], [103, 0.1], [211, 0.06]] as const).forEach(([n, a], i) => addNoise(rough, N, n, 40 + i, a));
  const [cols, rows] = [8, 24];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const at = y * N + x;
      const v = rough[at];
      if (brick) {
        const row = Math.floor((y / N) * rows);
        const u = (x / N) * cols + (row % 2) * 0.5;
        const fu = (u % 1) * (N / cols);
        const fv = (((y / N) * rows) % 1) * (N / rows);
        const edge = Math.min(fu, N / cols - fu, fv, N / rows - fv) + (v - 0.5) * 3;
        const on = clamp((edge - 1.4) / 1.8, 0, 1);
        const one = rnd(77, row, Math.floor(u) % cols);
        height[at] = on * 0.5 + v * 0.45;
        tone[at] = lerp(0.42, 0.72 + 0.3 * one, on) + (v - 0.5) * 0.35;
      } else {
        height[at] = v;
        tone[at] = 0.8 + (v - 0.5) * 0.55;
      }
    }
  const s = factory(N, N);
  const img = s.ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const at = y * N + x;
      const down = height[((y + 1) % N) * N + ((x + 1) % N)];
      const grain = (rnd(91, at) - 0.5) * 0.07;
      const v = clamp((tone[at] + (height[at] - down) * (brick ? 0.9 : 2.2) + grain) * 255, 0, 255);
      img.data[at * 4] = img.data[at * 4 + 1] = img.data[at * 4 + 2] = v;
      img.data[at * 4 + 3] = 255;
    }
  s.ctx.putImageData(img, 0, 0);
  tiles.set(key, s);
  return s;
}

interface Light {
  x: number;
  y: number;
  /** Radius in units. */
  r: number;
  c: Rgb;
  a: number;
}

/** Bright spots of a mirror ball wandering over the wall. */
function discoSpots(ctx: Ctx, eye: Eye, bx: number, by: number, t: number, c: Rgb, a: number, seed: number) {
  for (let i = 0; i < 54; i++) {
    const row = rnd(seed, 61, i) * 2 - 1;
    const turn = rnd(seed, 62, i) * TAU + t * 0.55;
    if (Math.cos(turn) < 0.12) continue;
    const x = bx + Math.tan(Math.asin(clamp(Math.sin(turn), -0.94, 0.94))) * 2.5;
    const y = by + row * 5.4;
    const [px, py] = eye.px(x, y, eye.wall);
    if (px < -40 || px > eye.W + 40 || py < -40 || py > eye.H + 40) continue;
    const q = 0.4 + 0.6 * rnd(seed, 63, i);
    glow(ctx, px, py, eye.unit * 0.3 * q, eye.unit * 0.24 * q, c, a * q * Math.cos(turn));
  }
}

function drawWall(target: Surface, env: RenderEnv, eye: Eye, look: BeatStepsLook, cam: { x: number; y: number }, lights: Light[], ambient: Rgb, t: number, level: number, seed: number) {
  const { ctx, width: W, height: H } = target;
  const u = eye.unit;
  resetCtx(ctx);
  if (look.wall === "sky") {
    const base = rgb(look.wallColor);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const b = 0.35 + look.bright * 1.1;
    g.addColorStop(0, css(mix(BLACK, mix(base, [10, 20, 60], 0.6), 0.32 * b)));
    g.addColorStop(0.6, css(mix(BLACK, base, 0.42 * b)));
    g.addColorStop(1, css(mix(BLACK, mix(base, [255, 90, 160], 0.22), 0.6 * b)));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Stars far away: they move much slower than the steps, and twinkle with the song.
    const span = 14;
    for (let i = 0; i < 210; i++) {
      const size = 0.35 + 0.65 * Math.pow(rnd(seed, 53, i), 3);
      const slow = 0.12 + 0.16 * size;
      const y = (((rnd(seed, 51, i) * span - cam.y * slow) % span) + span) % span;
      const [x, sy] = [(rnd(seed, 52, i) * 1.04 - 0.02) * W, (y / span) * H * 1.1 - H * 0.05];
      const tw = 0.45 + 0.55 * Math.sin(t * (1.2 + 3 * rnd(seed, 54, i)) + i) ** 2;
      ctx.fillStyle = css([WHITE, [207, 224, 255], [255, 231, 196]][i % 3] as Rgb, (0.25 + 0.75 * size) * tw * (0.55 + 0.6 * level));
      const r = size * u * 0.021;
      ctx.beginPath();
      ctx.arc(x, sy, Math.max(0.6, r), 0, TAU);
      ctx.fill();
      if (size > 0.8) glow(ctx, x, sy, r * 7, r * 7, WHITE, 0.3 * tw * (0.4 + level));
    }
    ctx.globalCompositeOperation = "lighter";
    for (const l of lights) {
      const [x, y] = eye.px(l.x, l.y, eye.wall);
      glow(ctx, x, y, l.r * u, l.r * u, l.c, l.a * 0.34);
    }
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  if (look.wall !== "video") {
    const tile = wallTile(env.factory, look.wall === "brick");
    const deep = eye.scale(cam.x, cam.y, eye.wall);
    const size = TILE_UNITS * deep;
    const ox = (((-cam.x * deep + W / 2) % size) - size) % size;
    const oy = (((cam.y * deep) % size) - size) % size;
    for (let y = oy; y < H; y += size) for (let x = ox; x < W; x += size) if (x + size > 0 && y + size > 0) ctx.drawImage(tile.canvas, Math.floor(x), Math.floor(y), Math.ceil(size) + 1, Math.ceil(size) + 1);
  }
  // The light: a small picture, multiplied over the wall (or over the own video).
  const w = Math.max(8, Math.round(W / 5));
  const h = Math.max(8, Math.round(H / 5));
  const map = sideSurface(env.pool, env.factory, w, h);
  map.ctx.fillStyle = css(ambient);
  map.ctx.fillRect(0, 0, w, h);
  map.ctx.globalCompositeOperation = "lighter";
  for (const l of lights) {
    const [x, y] = eye.px(l.x, l.y, eye.wall);
    glow(map.ctx, (x / W) * w, (y / H) * h, l.r * u * (w / W), l.r * u * (h / H), l.c, l.a);
  }
  // Darker towards the edges, so the eye stays with the ball.
  map.ctx.globalCompositeOperation = "source-over";
  const v = map.ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.45, Math.hypot(w, h) * 0.6);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.5)");
  map.ctx.fillStyle = v;
  map.ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(map.canvas, 0, 0, w, h, 0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
}

/* ------------------------------------------------------------------ */
/* The steps                                                           */
/* ------------------------------------------------------------------ */

interface Block {
  x: number;
  y: number;
  len: number;
  h: number;
  d: number;
  c: Rgb;
  /** 0 = asleep, 1 = just hit. */
  lit: number;
  a: number;
  word?: string;
  /** How far it leans (radians). */
  tilt?: number;
  /** It stands on pins, in front of the wall. */
  pins?: boolean;
  /** Seconds since it was hit (negative before). */
  since: number;
  seed: number;
}

const quad = (ctx: Ctx, p: [number, number][]) => {
  ctx.beginPath();
  p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
};

/** A glossy box: its front, its top and the side that is seen. */
function box(ctx: Ctx, eye: Eye, b: { x: number; y: number; z?: number; len: number; h: number; d: number }, front: Rgb, top: Rgb, edge: Rgb, edgeA: number, a: number) {
  const [l, r, t, o] = [b.x - b.len / 2, b.x + b.len / 2, b.y + b.h / 2, b.y - b.h / 2];
  const z = b.z ?? 0;
  const [n, f] = [z + b.d / 2, z - b.d / 2];
  const F = [eye.px(l, t, n), eye.px(r, t, n), eye.px(r, o, n), eye.px(l, o, n)];
  const [bl, br] = [eye.px(l, t, f), eye.px(r, t, f)];
  const line = Math.max(0.7, eye.unit * 0.011);
  ctx.lineJoin = "round";
  // The side towards the middle of the picture.
  const [ex, ey] = [F[1][0] - F[0][0], F[1][1] - F[0][1]];
  const wide = Math.hypot(ex, ey) || 1;
  const right = ((br[0] - F[1][0]) * ex + (br[1] - F[1][1]) * ey) / wide > 0.5;
  const left = ((bl[0] - F[0][0]) * ex + (bl[1] - F[0][1]) * ey) / wide < -0.5;
  if (right || left) {
    const S = right ? [F[1], br, eye.px(r, o, f), F[2]] : [F[0], bl, eye.px(l, o, f), F[3]];
    quad(ctx, S);
    ctx.fillStyle = css(mix(front, BLACK, 0.35), a);
    ctx.fill();
    ctx.strokeStyle = css(edge, edgeA * 0.5 * a);
    ctx.lineWidth = line;
    ctx.stroke();
  }
  quad(ctx, [bl, br, F[1], F[0]]);
  const g = ctx.createLinearGradient(0, bl[1], 0, F[0][1]);
  g.addColorStop(0, css(mix(top, BLACK, 0.12), a));
  g.addColorStop(1, css(mix(top, WHITE, 0.1), a));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = css(edge, edgeA * 0.65 * a);
  ctx.lineWidth = line;
  ctx.stroke();
  quad(ctx, F as [number, number][]);
  const q = ctx.createLinearGradient(0, F[0][1], 0, F[3][1]);
  q.addColorStop(0, css(mix(front, WHITE, 0.2), a));
  q.addColorStop(0.18, css(front, a));
  q.addColorStop(1, css(mix(front, BLACK, 0.22), a));
  ctx.fillStyle = q;
  ctx.fill();
  ctx.strokeStyle = css(edge, edgeA * a);
  ctx.stroke();
  // The front upper edge catches the most light.
  ctx.beginPath();
  ctx.moveTo(F[0][0], F[0][1]);
  ctx.lineTo(F[1][0], F[1][1]);
  ctx.strokeStyle = css(mix(edge, WHITE, 0.5), Math.min(1, edgeA * 1.5) * a);
  ctx.lineWidth = line * 1.5;
  ctx.stroke();
  return F;
}

/** Words on the front of a step, following its slant. `back`: the colour behind them. */
function stepWords(ctx: Ctx, F: [number, number][], word: string, bright: number, a: number, c: Rgb, back: Rgb, rows = lines(word)) {
  const w = Math.hypot(F[1][0] - F[0][0], F[1][1] - F[0][1]);
  const h = F[3][1] - F[0][1];
  if (w < 6 || h < 4) return;
  ctx.save();
  ctx.transform((F[1][0] - F[0][0]) / w, (F[1][1] - F[0][1]) / w, (F[3][0] - F[0][0]) / h, 1, F[0][0], F[0][1]);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = (h / rows.length) * (rows.length > 1 ? 0.78 : 0.62);
  ctx.font = `800 ${size}px ${fontStack("Montserrat")}`;
  const wide = Math.max(...rows.map((r) => ctx.measureText(r).width));
  if (wide > w * 0.9) {
    size *= (w * 0.9) / wide;
    ctx.font = `800 ${size}px ${fontStack("Montserrat")}`;
  }
  rows.forEach((r, i) => {
    const y = (h * (i + 0.5)) / rows.length + size * 0.04;
    ctx.fillStyle = css(mix(back, BLACK, 0.75), 0.55 * a * bright);
    ctx.fillText(r, w / 2 + size * 0.04, y + size * 0.06);
    ctx.fillStyle = css(c, a * (0.5 + 0.5 * bright));
    ctx.fillText(r, w / 2, y);
  });
  ctx.restore();
}

/** The step's shadow on the wall: long and to the lower left, softer at its rim. */
function blockShadow(ctx: Ctx, eye: Eye, b: Block, a: number) {
  const [c, s] = [Math.cos(b.tilt ?? 0), Math.sin(b.tilt ?? 0)];
  const far = -WALL;
  const at = (x: number, y: number, z: number): [number, number] => {
    const d = far + z;
    return eye.px(b.x + x * c - y * s + SHADE[0] * d, b.y + x * s + y * c + SHADE[1] * d, WALL);
  };
  for (const [grow, al] of [[0.2, 0.09], [0.11, 0.13], [0.03, 0.18], [-0.05, 0.2]] as const) {
    const [hx, hy, hz] = [b.len / 2 + grow, b.h / 2 + grow * 0.8, b.d / 2];
    // The outline of the box: its near and far face, joined.
    const pts = [at(-hx, -hy, hz), at(hx, -hy, hz), at(hx, hy, hz), at(-hx, hy, hz), at(-hx, -hy, -hz), at(hx, -hy, -hz), at(hx, hy, -hz), at(-hx, hy, -hz)];
    quad(ctx, hull(pts));
    ctx.fillStyle = css(BLACK, al * a);
    ctx.fill();
  }
}

/** The outer points of a cloud of points, in order. */
function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length > 1) {
        const [o, m] = [out[out.length - 2], out[out.length - 1]];
        if ((m[0] - o[0]) * (q[1] - o[1]) - (m[1] - o[1]) * (q[0] - o[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

const STEEL: Rgb = [150, 152, 172];

/** A metal pin from a thing to the wall, with a small round head there. */
function pin(ctx: Ctx, from: [number, number], to: [number, number], u: number, c: Rgb, a: number) {
  ctx.lineCap = "round";
  for (const [w, col] of [[0.055, mix(STEEL, BLACK, 0.72)], [0.026, mix(STEEL, c, 0.25)]] as const) {
    trace(ctx, [...from, ...to]);
    ctx.lineWidth = Math.max(0.7, u * w);
    ctx.strokeStyle = css(col, a);
    ctx.stroke();
  }
  ctx.beginPath();
  const r = Math.max(0.8, u * 0.042);
  ctx.arc(to[0], to[1], r, 0, TAU);
  ctx.fillStyle = css(mix(STEEL, BLACK, 0.35), a);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(to[0] + r * 0.25, to[1] - r * 0.25, r * 0.55, 0, TAU);
  ctx.fillStyle = css(mix(STEEL, WHITE, 0.5), a);
  ctx.fill();
}

/** A bright streak over the top of a glass step, and its two screws. */
function shine(ctx: Ctx, eye: Eye, b: Block, lit: number, a: number) {
  const y = b.y + b.h / 2;
  const at = (k: number, z: number) => eye.px(b.x + k * b.len, y, z * b.d);
  quad(ctx, [at(-0.44, -0.4), at(0.1, -0.4), at(-0.06, 0.02), at(-0.44, 0.02)]);
  ctx.fillStyle = css(WHITE, a * (0.09 + 0.2 * lit));
  ctx.fill();
  if (b.len < 1.1) return;
  for (const k of [-0.27, 0.27]) {
    const [x, sy] = at(k, 0.05);
    ctx.beginPath();
    ctx.ellipse(x, sy, eye.unit * 0.05, eye.unit * 0.03, b.tilt ? -b.tilt : 0, 0, TAU);
    ctx.fillStyle = css(mix(STEEL, WHITE, 0.3), a * 0.85);
    ctx.fill();
  }
}

function drawBlock(ctx: Ctx, base: Eye, kind: StepsKind, b: Block, strength: number) {
  const { c, a } = b;
  const lit = clamp(b.lit, 0, 1);
  if (a <= 0.01) return;
  const [cx, cy] = base.px(b.x, b.y, 0);
  const reach = b.len * base.unit;
  if (cx < -reach || cx > base.W + reach * 2 || cy < -base.unit * 2.6 || cy > base.H + base.unit * 1.2) return;
  const eye = leaning(base, b.x, b.y, b.tilt ?? 0);
  const small = b.d < 0.7;
  // Its shadow on the wall and what it stands on, then its own light around it.
  if (b.pins) {
    blockShadow(ctx, base, b, a * (kind === "laser" || kind === "neon" ? 0.35 : 0.85) * (1 - 0.35 * lit));
    const [tc, ts] = [Math.cos(b.tilt ?? 0), Math.sin(b.tilt ?? 0)];
    for (const sx of b.len > 1.1 ? [-0.27, 0.27] : [0]) {
      const [x, y] = [b.x + sx * b.len * tc, b.y + sx * b.len * ts];
      pin(ctx, base.px(x, y, -b.d * 0.4), base.px(x, y + 0.14, WALL), base.unit, c, a);
    }
  } else if (!small) {
    const [sx, sy] = base.px(b.x + 0.1, b.y - 0.45, -0.5);
    glow(ctx, sx, sy, b.len * base.unit * 0.8, base.unit * 0.55, BLACK, 0.5 * a * (1 - 0.5 * lit));
  }
  const halo = lit * strength * a;
  if (halo > 0.01) {
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, cx, cy, (b.len * 0.75 + (small ? 0.16 : 0.75)) * eye.unit, (small ? 0.3 : 1.15) * eye.unit, c, (small ? 0.3 : 0.55) * halo);
    ctx.globalCompositeOperation = "source-over";
  }
  const u = eye.unit;
  if (b.word && kind !== "glass") {
    // The words hang under the step.
    const high = lines(b.word).length > 1 ? WORD_H * 1.35 : WORD_H;
    const top = b.y - b.h / 2 - (kind === "crystal" ? 0.34 : 0.06);
    const z = b.d * (kind === "piano" ? 0.6 : 0.5);
    const at = (sx: number, y: number) => eye.px(b.x + sx * Math.max(b.len, 1.5) * 0.5, y, z);
    const F = [at(-1, top), at(1, top), at(1, top - high), at(-1, top - high)] as [number, number][];
    if (halo > 0.02) {
      ctx.globalCompositeOperation = "lighter";
      glow(ctx, (F[0][0] + F[1][0]) / 2, (F[0][1] + F[3][1]) / 2, b.len * u * 0.7, high * u * 0.8, c, 0.4 * halo);
      ctx.globalCompositeOperation = "source-over";
    }
    stepWords(ctx, F, b.word, 0.3 + 0.7 * lit, a, mix(c, WHITE, 0.55 + 0.45 * lit), c);
  }
  if (kind === "glass") {
    // Dark glass with a hint of its colour, until the ball wakes it up.
    const front = mix(mix(mix(c, [40, 38, 54], 0.55), BLACK, 0.3), mix(c, WHITE, 0.3), Math.pow(lit, 0.75));
    const top = mix(mix(mix(c, [120, 116, 140], 0.6), BLACK, 0.38), mix(c, WHITE, 0.62), Math.pow(lit, 0.75));
    const F = box(ctx, eye, b, front, top, mix(c, WHITE, 0.3 + 0.5 * lit), 0.5 + 0.5 * lit, a * 0.97);
    if (b.pins) shine(ctx, eye, b, lit, a);
    if (b.word) stepWords(ctx, F, b.word, 0.35 + 0.65 * lit, a, WHITE, c);
    return;
  }
  if (kind === "neon") {
    // A tube bent into a flat frame.
    const [hx, hz] = [b.len / 2, b.d / 2];
    const k = Math.min(hx, hz) * 0.32;
    const pts: number[] = [];
    for (const [sx, sz, q] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
      for (let i = 0; i <= 5; i++) {
        const r = ((q + i / 5) * Math.PI) / 2;
        pts.push(...eye.px(b.x + sx * (hx - k) + Math.cos(r) * k, b.y + b.h / 2, sz * (hz - k) + Math.sin(r) * k));
      }
    trace(ctx, pts);
    ctx.closePath();
    ctx.fillStyle = css(c, a * (0.1 + 0.4 * lit));
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    lightLine(ctx, u * (small ? 0.03 : 0.05), c, a * (0.6 + 0.4 * lit), 0.25 + 0.6 * lit);
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  if (kind === "piano") {
    const n = small ? 1 : Math.max(3, Math.round(b.len / 0.4));
    const w = b.len / n;
    const on = Math.floor(n / 2);
    const down = b.since >= 0 ? Math.exp(-b.since * 3.2) : 0;
    const ivory: Rgb = [205, 208, 224];
    for (let i = 0; i < n; i++) {
      const hot = i === on ? lit : lit * 0.18;
      const face = mix(mix(ivory, c, 0.1 + 0.25 * lit), mix(c, WHITE, 0.25), hot);
      box(ctx, eye, { x: b.x + (i - (n - 1) / 2) * w, y: b.y - (i === on ? 0.08 * down : 0), len: w * 0.94, h: b.h, d: b.d * 1.15 }, mix(face, BLACK, 0.25 * (1 - hot)), mix(face, WHITE, 0.25), WHITE, 0.4 + 0.4 * hot, a);
    }
    for (let i = 0; i < n - 1; i++) box(ctx, eye, { x: b.x + (i - (n - 1) / 2 + 0.5) * w, y: b.y + b.h * 0.8, z: -b.d * 0.24, len: w * 0.5, h: b.h * 0.8, d: b.d * 0.62 }, [16, 14, 24], [46, 42, 60], mix(c, WHITE, 0.3), 0.35, a);
    const [y, z] = [b.y - b.h / 2 - 0.04, b.d * 0.58];
    trace(ctx, [...eye.px(b.x - b.len / 2, y, z), ...eye.px(b.x + b.len / 2, y, z)]);
    ctx.globalCompositeOperation = "lighter";
    lightLine(ctx, u * 0.028, c, a * (0.6 + 0.4 * lit), 0.2 + 0.5 * lit);
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  if (kind === "disc") {
    const R = b.len * 0.47;
    const y = b.y + b.h / 2;
    const [mx, my] = eye.px(b.x, y, 0);
    // How open it looks: from straight above more than from the side.
    const ry = (base.px(b.x, b.y, R)[1] - base.px(b.x, b.y, -R)[1]) / 2;
    const rx = R * eye.scale(b.x, y, 0);
    const ring = (k: number, drop = 0) => {
      ctx.beginPath();
      ctx.ellipse(mx, my + drop, Math.max(0.5, rx * k), Math.max(0.5, ry * k), -(b.tilt ?? 0), 0, TAU);
    };
    ring(1, u * 0.09);
    ctx.fillStyle = css(mix(c, BLACK, 0.45 - 0.2 * lit), a);
    ctx.fill();
    ring(1);
    ctx.fillStyle = css(mix(mix(c, [70, 62, 84], 0.62), mix(c, WHITE, 0.45), lit), a);
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    ring(1);
    lightLine(ctx, u * (small ? 0.02 : 0.045), c, a * (0.65 + 0.35 * lit), 0.2 + 0.6 * lit);
    // Rings run outwards from where the ball landed.
    for (let i = 0; i < 2 && !small; i++) {
      const run = b.since >= 0 && b.since < 1.4 ? (b.since * 1.5 + i * 0.5) % 1 : (i + 1) / 3;
      ring(run);
      lightLine(ctx, u * 0.014, c, a * (0.3 + 0.7 * lit) * (1 - run * 0.4), 0.2);
    }
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  if (kind === "laser") {
    const y = b.y + b.h / 2;
    const z = 0;
    const [x0, y0] = eye.px(b.x - b.len / 2, y, z);
    const [x1, y1] = eye.px(b.x + b.len / 2, y, z);
    ctx.globalCompositeOperation = "lighter";
    const fall = (small ? 0.2 : 1.55) * u;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + fall);
    g.addColorStop(0, css(c, a * (0.3 + 0.5 * lit)));
    g.addColorStop(0.5, css(c, a * (0.1 + 0.2 * lit)));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    quad(ctx, [[x0, y0], [x1, y1], [x1 - (x1 - x0) * 0.02, y1 + fall], [x0 + (x1 - x0) * 0.02, y0 + fall]]);
    ctx.fill();
    ctx.lineCap = "round";
    trace(ctx, [x0, y0, x1, y1]);
    lightLine(ctx, u * (small ? 0.035 : 0.06), c, a * (0.7 + 0.3 * lit), 0.35 + 0.65 * lit);
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  // Crystals: a row of cut stones.
  const n = small ? 1 : Math.max(5, Math.round(b.len * 5.4));
  for (let i = 0; i < n; i++) {
    const k = n > 1 ? i / (n - 1) - 0.5 : 0;
    const r = (q: number) => rnd(b.seed, q, i);
    const wide = small ? b.len * 0.5 : 0.13 + 0.1 * r(1);
    const high = small ? b.h * 0.75 : wide * (1.25 + 0.75 * r(2));
    const top = b.y + b.h / 2;
    const [x, y] = eye.px(b.x + k * b.len * 0.92, small ? b.y : top - high * (0.78 + 0.2 * r(3)), (r(4) - 0.5) * 0.5 * b.d);
    const s = eye.scale(b.x, b.y);
    const turn = small ? 0 : (r(5) - 0.5) * 0.9;
    const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
    const at = (px: number, py: number): [number, number] => [x + (px * cs - py * sn) * s, y + (px * sn + py * cs) * s];
    const mid = (r(6) - 0.5) * wide * 0.8;
    const [T, R, B, L, M] = [at(0, -high), at(wide, 0), at(0, high), at(-wide, 0), at(mid, high * 0.12)];
    [[T, L, M], [T, R, M], [B, L, M], [B, R, M]].forEach((f, j) => {
      const v = [0.62, 0.95, 0.3, 0.5][j] + (r(7 + j) - 0.5) * 0.35;
      const face = mix(mix(c, BLACK, clamp(0.72 - v * 0.55, 0, 1)), mix(c, WHITE, clamp(v * 0.75, 0, 0.85)), lit * 0.85 + 0.08);
      quad(ctx, f as [number, number][]);
      ctx.fillStyle = css(face, a);
      ctx.fill();
      ctx.strokeStyle = css(mix(c, WHITE, 0.6), a * (0.25 + 0.5 * lit));
      ctx.lineWidth = Math.max(0.5, u * 0.006);
      ctx.stroke();
    });
  }
}

/* ------------------------------------------------------------------ */
/* A frame                                                             */
/* ------------------------------------------------------------------ */

/** How long the light of a hit stays on its step (seconds until about a third). */
const FADE = 0.36;
/** What stays of it: the way the ball took glows on. */
const STAYS = 0.36;
/** Seconds before its beat at which a step comes out of the wall. */
const AHEAD = 2.4;

/** Plates and tiles are there long before: the way goes past them, up and down. */
const aheadOf = (kind: StepsKind) => (kind === "tile" || kind === "plate" ? 6 : AHEAD);

/** How far each ball is pressed flat by a landing. */
const SOFT: Record<BeatStepsLook["ball"], number> = { swirl: 0.1, lightning: 0.15, fire: 0.16, ice: 0.04, disco: 0.04, photo: 0.05, chrome: 0.05, gold: 0.05, rainbow: 0.13, bubble: 0.17, pearl: 0.07, gem: 0.05, cricket: 0.03 };

/** The ball bursts at the drop and is back after this many seconds. */
const REBORN = 0.42;

/** The last one with figures that was shown of each reel. */
const shown = new Map<string, StepsScene>();
/** While the figures of a live picture are still being placed the ones before stay, or there is only the wall. */
function sceneNow(clip: Clip, clips: Clip[], ratio: number, live: boolean): StepsScene {
  const id = clip.gen?.seed ?? clip.id;
  const scene = stepsScene(clip, clips, ratio, live);
  if (scene) {
    if (live && scene.layout.toys) {
      if (shown.size > 3) shown.delete(shown.keys().next().value!);
      shown.set(id, scene);
    }
    return scene;
  }
  const last = shown.get(id);
  if (last && Math.abs(last.layout.end - clip.start - clip.duration) < 30) return last;
  const steps = clip.fx!.steps!;
  return stepsScene({ ...clip, fx: { ...clip.fx!, steps: { ...steps, sign: null, art: null, song: { ...steps.song, hits: [], drop: null } } } }, clips, ratio);
}

export function renderSteps(target: Surface, clip: Clip, t: number, env: RenderEnv, clips: Clip[]) {
  if (!clip.fx?.steps) return;
  const look = drawnLook(clip.fx.steps);
  const on = clamp((clip.fx.opacity ?? 1) * lightEnvelope(clip, t - clip.start), 0, 1);
  if (on <= 0.003) return;
  const { ctx, width: W, height: H } = target;
  const scene = sceneNow(clip, clips, W / H, env.quality !== "export");
  if (on < 0.997) {
    // Fading in or out: over what was there before.
    const layer = env.pool.acquire();
    layer.ctx.drawImage(target.canvas, 0, 0);
    drawScene(layer, scene, look, clip, t, env);
    ctx.save();
    resetCtx(ctx);
    ctx.globalAlpha = on;
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
    return;
  }
  ctx.save();
  drawScene(target, scene, look, clip, t, env);
  ctx.restore();
}

/** A step that breaks is gone this long after its hit. */
const BREAKS = 0.03;

/** The last landing on this step: the ball can land on one several times before the big moment. */
function felt(l: StepsLayout, i: number, t: number): Step {
  let s = l.steps[i];
  for (let k = i + 1; l.steps[k]?.on === i && l.steps[k].at <= t; k++) s = l.steps[k];
  return s;
}
/** What is written on a step now. */
function wordOn(l: StepsLayout, i: number, t: number): string | undefined {
  let { word } = l.steps[i];
  for (let k = i + 1; l.steps[k]?.on === i && l.steps[k].at <= t + 0.05; k++) word = l.steps[k].word ?? word;
  return word;
}

/** How bright a step is, 0..1: it wakes up when the ball comes, flashes, and glows on. */
function glowOf(l: StepsLayout, i: number, t: number, strength: number): number {
  const s = felt(l, i, t);
  const since = t - s.at;
  // A tube (or a plate, or a tile) is dark until its beat, and then it stays on.
  if (s.round || s.tile) return since < 0 ? 0 : Math.min(1, (0.66 + 0.34 * Math.exp(-since / FADE)) * (0.5 + 0.5 * strength));
  const lit = since >= 0 ? (0.62 + 0.38 * s.p) * Math.exp(-since / FADE) + STAYS : 0.16 * smooth(1 + since / 0.3);
  return Math.min(1, lit * (0.55 + 0.45 * strength));
}
/** Where the ball needs something flat (two balls, the shape at the end, the edge it hangs on) there is glass instead of a tube. */
// (Curved plates are wide enough for two balls as well.)
const boardOf = (kind: StepsKind, s?: Step): StepsKind => ((kind === "tube" || (kind === "plate" && s?.who == null)) && !s?.round ? "glass" : kind);
/** How much of the big light of the drop is seen: all of it at full strength, less when the hits are set softer. */
const soften = (look: BeatStepsLook, power: number) => (look.soft ? Math.min(1, 0.35 + 0.65 * power) : 1);
/** It gives way under the ball and swings back. */
const dipOf = (s: Step, since: number) => (since >= 0 && !s.round ? -0.13 * (0.5 + s.p) * Math.sin(since * 20) * Math.exp(-since * 8) : 0);

const PLATE_METAL: Rgb = [21, 21, 26];
const TILE_METAL: Rgb = [142, 153, 179];
const INK: Rgb = [16, 18, 26];
const tones = new WeakMap<BeatStepsLook, { dark: Rgb[]; shine?: Rgb; metal: Rgb }>();
/** The colours of the tiles besides their own: as the look says, or made from the steps' colours. */
function tileTones(look: BeatStepsLook) {
  let t = tones.get(look);
  if (!t) {
    // (Of two balls each has its own colour.)
    const own = pairOf(look) ? null : look.tile;
    t = own?.dark.length ? { dark: own.dark.map(rgb), shine: rgb(own.shine), metal: rgb(own.metal) } : { dark: [...stepColors(look).map((c) => mix(rgb(c), INK, 0.78)), INK], metal: TILE_METAL };
    tones.set(look, t);
  }
  return t;
}

/** The figures that are seen now: how they stand, where they look, and how their bats glow. */
function toysNow(l: StepsLayout, look: BeatStepsLook, t: number, band: Band | undefined, cam: { y: number; view: number }, colors: Rgb[], strength: number): Toys3 | null {
  const crew = l.toys && toysOf(look);
  if (!crew) return null;
  const e = l.ending && t >= l.ending.from ? l.ending : null;
  const list: Toy3[] = [];
  const ball = lookAt((x) => ballAt(l, clamp(x, l.start, l.end)), t);
  l.toys!.list.forEach((toy, n) => {
    if (band ? !inBand(band, toy.body.low, toy.swing.high) : Math.abs(toy.at[1] + 0.8 * toy.scale - cam.y) > cam.view * 0.8) return;
    // When the shape at the end comes together they go, the last one after its swing.
    const size = e ? smooth(1 - (t - e.from - (toy.hits.some((h) => h.t > e.from - 0.3) ? 0.16 : 0.04)) / 0.4) : 1;
    if (size < 0.02) return;
    // (Those who only watch take the next colour in turn.)
    let i = toy.own[0] ?? n;
    for (const k of toy.own) if ((l.steps[k]?.at ?? Infinity) <= t) i = k;
    list.push({ toy, n, c: colors[((toy.own.length ? l.steps[i]?.color : null) ?? i) % colors.length], lit: glowAt(toy, t, strength), size, ball });
  });
  return { figure: crew.figure.id, wear: crew.wear, list, t };
}

/** Everything the 3D scene shows at this moment. */
function solidFrame(scene: StepsScene, look: BeatStepsLook, clip: Clip, t: number, env: RenderEnv, W: number, H: number, view: View3, cam: { x: number; y: number; view: number }, level: number, colors: Rgb[], seed: number, cur: number): Frame3 {
  const l = scene.layout;
  const strength = clamp(look.glow, 0, 1.5);
  const e = l.ending && t >= l.ending.from ? l.ending : null;
  const colorOf = (s: { color: number }) => colors[s.color % colors.length];
  const blocks: Block3[] = [];
  const tile = look.step === "tile" ? tileTones(look) : null;
  const ahead = goesUp(look) ? 6 : aheadOf(look.step);
  const zoom = zoomOf(look);
  const band = look.there || zoom !== 1 ? bandOf(view, W / H) : undefined;
  if (!l.place && (!e || t < e.from + 0.5))
    for (let i = 0; i < l.steps.length; i++) {
      const s = l.steps[i];
      if (s.on != null || s.toy != null || (band ? !inBand(band, s.y) : Math.abs(s.y - cam.y) > cam.view * 1.1)) continue;
      const since = t - s.at;
      const out = band || s.at - ahead < l.start ? 1 : smooth((since + ahead) / 0.5);
      if (out <= 0 || (since > BREAKS && s.strong && look.hits.includes("break"))) continue;
      const going = e ? clamp(1 - (t - e.from) / 0.35, 0, 1) : 1;
      const last = felt(l, i, t);
      const dip = dipOf(last, t - last.at);
      blocks.push({ kind: boardOf(look.step, s), out, x: s.x + Math.sin(s.tilt) * -dip, y: s.y + Math.cos(s.tilt) * dip, z: (1 - out) * (WALL3 - 0.4), len: s.len, h: s.h, d: tile || s.up ? s.len : 1, tilt: s.tilt, ...(s.up && { up: true }), c: colorOf(s), ...(tile && { dark: tile.dark[(i * 7 + (i >> 2)) % tile.dark.length], shine: tile.shine, metal: tile.metal }), lit: glowOf(l, i, t, strength), size: going * (0.4 + 0.6 * out), arms: !l.mosaic, words: !s.up && !!wordOn(l, i, t) && BOARDS.has(boardOf(look.step, s)), small: false, n: i });
    }
  // (Out of the compact steps of "up and down" the pieces start just as small.)
  const piece = look.step === "toy" ? "wood" : look.step === "band" || look.step === "guitar" ? "drum" : boardOf(look.step);
  const first = goesUp(look) ? { h: piece === "drum" || piece === "crystal" ? 0.21 : TILE_H, d: 0.68 } : undefined;
  if (e) endingBlocks(e, colors, t, 1, seed, first).forEach((b, n) => blocks.push({ kind: piece, x: b.x, y: b.y, z: 0, len: b.len, h: b.h, d: b.d, tilt: 0, c: b.c, lit: b.lit * (0.55 + 0.45 * strength), size: l.toys ? smooth((t - e.pieces[n].go) / 0.24) : 1, arms: false, words: false, small: b.d < 0.7, n }));

  const rails: Rail3[] = [];
  const fade = e ? 1 - smooth((t - e.from) / 0.5) : 1;
  for (const r of l.rails) {
    if (band ? !inBand(band, railSpan(r).low, railSpan(r).high) : t <= r.from - AHEAD || t >= r.to + 3) continue;
    const here = band ? railLight(r, t) : r.k(t);
    const first = Math.abs(Math.round(r.from * 7 + seed));
    r.parts.forEach((p, part) => {
      const out = band ? fade : fade * smooth((t - (r.time(p.a) - AHEAD + 0.4)) / 0.5);
      if (out <= 0.01) return;
      const lit = (k: number) => {
        const gone = (here - k) * r.length;
        return Math.min(1, (gone >= 0 ? 0.25 + 0.75 * Math.exp(-gone / 1.1) : Math.exp(gone / 0.22) * 0.9) * (0.5 + 0.5 * strength));
      };
      rails.push({ rail: r, part, out, ...(band && { dark: true }), c: colors[(r.color ?? first + part) % colors.length], lit });
    });
  }

  const power = clamp(look.power, 0, 1.5) * clamp(clip.fx!.intensity, 0, 1.5) * (look.hits.includes("light") ? 1 : 0.18);
  const lights: Light3[] = [];
  /** Of a figure that hits again and again only the newest hit counts. */
  const shone = new Set<number>();
  for (let i = cur; i >= 0 && t - l.steps[i].at < 1.2; i--) {
    const s = l.steps[i];
    // Two lights next to each other when they meet: the faces must stay visible.
    const q = Math.exp(-(t - s.at) * (s.p > 0.7 ? 3 : 4)) * (0.35 + 0.75 * s.p) * power * (l.legs2 ? (s.at === l.drop ? 0.4 : 0.7) : 1);
    if (s.toy != null) {
      const toy = l.toys!.list[s.toy];
      const shine = shone.has(s.toy) ? null : lightAt(toy, t, power * 1.5);
      shone.add(s.toy);
      if (shine) lights.push({ ...shine, c: mix(colorOf(s), WHITE, 0.12) });
      continue;
    }
    // (A tube lights the wall it comes out of.)
    if (q > 0.01) lights.push(s.tile ? { x: s.x - Math.sin(s.tilt) * 0.8, y: s.y + Math.cos(s.tilt) * 0.8, z: -0.5, c: tile?.shine ?? colorOf(s), power: 0.2 * q, reach: 5 } : s.round ? { x: s.x, y: s.y - 0.45, z: -0.75, c: colorOf(s), power: 0.4 * q, reach: 5 } : s.up ? { x: s.x - Math.sin(s.tilt) * 0.75, y: s.y + Math.cos(s.tilt) * 0.75, z: 0, c: mix(colorOf(s), WHITE, 0.12), power: 0.55 * q, reach: 6 } : { x: s.x, y: s.y + 0.75, z: 0.2, c: mix(colorOf(s), WHITE, 0.12), power: q, reach: 7 });
  }
  if (e) for (const b of e.beats) if (t >= b.at && t - b.at < 1.5) lights.push({ x: 0, y: e.y - (l.legs2 ? 2 : 0), z: 1, c: l.legs2 ? mix(colors[0], colors[1], 0.5) : colors[0], power: (l.legs2 ? 0.5 : 1.2) * Math.exp(-(t - b.at) * 3.4) * (0.4 + 0.6 * b.p) * power, reach: 11 });
  const sinceDrop = look.burst && l.drop != null && t >= l.drop ? t - l.drop : -1;
  const flood = sinceDrop >= 0 ? Math.exp(-sinceDrop * 1.15) * soften(look, clamp(look.power, 0, 1.5) * clamp(clip.fx!.intensity, 0, 1.5)) : 0;
  if (flood > 0.02)
    for (const [x, y, k] of [[-2.4, 3, 1], [2.4, -2.6, 2], [0, 0.4, 0]]) lights.push({ x: cam.x + x, y: cam.y + y, z: 1.6, c: colors[k % colors.length], power: 2 * flood, reach: 13 });
  lights.sort((a, b) => b.power - a.power);

  const pair = pairOf(look);
  const gone = !pair && sinceDrop >= 0 && sinceDrop < REBORN;
  const size = gone ? smooth((sinceDrop - 0.1) / (REBORN - 0.1)) : 1;
  /** One ball as it is now, and where it just was. */
  const one = (look: BeatStepsLook, who: 0 | 1): { ball: Frame3["ball"]; trail: Frame3["trail"] } => {
    const at = ballAt(l, t, who);
    const trail: Frame3["trail"] = [];
    if (!at || size <= 0.02) return { ball: null, trail };
    const asset = look.ball === "photo" && look.photo ? env.assets[look.photo] : undefined;
    const pic = asset ? env.getFrame(clip, asset, 0) : null;
    const ball: Frame3["ball"] = {
      x: at.x,
      y: at.y,
      r: l.r * size,
      flat: at.since < 0.15 ? SOFT[look.ball] * (0.5 + 0.5 * at.p) * Math.sin((1 - at.since / 0.15) * Math.PI * 0.5) : 0,
      hot: at.since < 1 ? Math.exp(-at.since * 6) * (0.4 + 0.6 * at.p) : 0,
      roll: at.x / l.r,
      tumble: 0.6 + (slowTime(l, t) - l.start) * 1.5,
      swing: Math.sin(t * 1.9 + who) * 0.5,
      kind: look.ball,
      photo: pic ? (pic.image as CanvasImageSource) : null,
      photoKey: `${look.photo}${look.ballColors}`,
    };
    // Where the ball just was, but no further than its last two landings.
    const long = 0.32 * clamp(look.trail, 0, 1.5);
    if (long > 0.03 && !gone) {
      const last = who || pair ? lastStepOf(l, t, who) : cur;
      const before = pair && last > 0 ? lastStepOf(l, l.steps[last].at - 1e-4, who) : last - 1;
      const from = Math.max(l.start, t - long, before >= 0 ? l.steps[before].at : l.start, !pair && sinceDrop >= 0 ? l.drop! + REBORN : 0);
      const n = Math.max(2, Math.round((t - from) / 0.014));
      for (let i = 0; i <= n; i++) {
        const p = ballAt(l, lerp(from, t, i / n), who);
        if (p) trail.push({ x: p.x, y: p.y, a: 1 });
      }
    }
    return { ball, trail };
  };
  const { ball, trail } = one(look, 0);
  const other = pair ? secondLook(look, pair) : null;
  const after = sinceDrop >= 0 ? smooth(sinceDrop / 0.5) : 0;
  const wall = COLOURED.has(look.wall) ? mix(rgb(look.wallColor), rgb(look.dropColor), after) : rgb(look.wallColor);
  return { W, H, r: l.r, look: l.place ? { ...look, wall: "video", decor: false } : look, place: l.place, colors, wall, view, cam, band, zoom, t: t - l.start, level, ...(tile ? { metal: tile.metal } : look.step === "plate" && { metal: PLATE_METAL }), blocks, rails, ...(l.toys && { toys: toysNow(l, look, t, band, cam, colors, strength) }), panel: panelAt(l, look, clip, t, env, cam), slabs: slabsAt(l, t, level, colors), art: pictures(l, clip, t, env, cam, band, zoom), ...(l.signs && { sign: signNow(l, look, t, level), signs: l.signs }), lights, ball, trail, second: other && { look: other, ...one(other, 1) }, flood, end: e ? smooth((t - e.from) / 0.6) : 0, seed, best: env.quality === "export" };
}
/** The name on the wall, lit by the song and by every landing. */
function signNow(l: StepsLayout, look: BeatStepsLook, t: number, level: number): Sign3 | null {
  const [sign, at] = [signOf(look), signAt(l, t)];
  if (!sign || !at) return null;
  let beat = 0;
  const hit = (s: { at: number; p: number }) => {
    if (t >= s.at && t - s.at < 1.2) beat = Math.max(beat, Math.exp(-(t - s.at) * 4.5) * (0.5 + 0.5 * s.p));
  };
  for (let i = lastStepAt(l, t); i >= 0 && t - l.steps[i].at < 1.2; i--) hit(l.steps[i]);
  l.ending?.beats.forEach(hit);
  const { spot, shown } = at;
  return { text: sign.text.trim(), style: sign.style, ...(sign.color && { color: sign.color }), x: spot.x, y: spot.y, w: spot.w, h: spot.h, shown, light: Math.min(1, 0.25 + 0.35 * level + 0.5 * beat) };
}
/** What hangs on the wall now, with the user's own photos. */
function pictures(l: StepsLayout, clip: Clip, t: number, env: RenderEnv, cam: { y: number; view: number }, band: Band | undefined, zoom: number): Art3[] {
  return artAt(l, t, cam, band, zoom).map(({ photo, ...a }) => {
    if (!photo) return a;
    const asset = env.assets[a.key];
    return { ...a, pic: (asset && (env.getFrame(clip, asset, 0) as Art3["pic"])) || null };
  });
}
const LIT = new Float32Array(2 * 200);
/** The hidden picture as it is now: behind the ball it goes along with the camera, at the end it comes forward into its frame. */
function panelAt(l: StepsLayout, look: BeatStepsLook, clip: Clip, t: number, env: RenderEnv, cam: { x: number; y: number }): Panel3 | null {
  const m = l.mosaic;
  const hidden = hiddenOf(look);
  if (!m || !hidden) return null;
  const asset = env.assets[hidden.photo];
  const pic = asset ? env.getFrame(clip, asset, 0) : null;
  const e = l.ending;
  const k = e ? smooth((t - e.from) / (e.done - e.from)) : 0;
  const all = smooth((t - m.shown) / 0.25);
  const { cols, rows } = m;
  // As the file really is, so it is never stretched.
  const crop = pic ? cropTo(m.crop.ratio, pic.width / pic.height, hidden.x, hidden.y) : m.crop;
  return {
    pic: pic ? (pic.image as CanvasImageSource) : null,
    picW: pic?.width ?? 1,
    picH: pic?.height ?? 1,
    key: `${hidden.photo}|${crop.x}|${crop.y}|${crop.w}|${crop.h}`,
    crop,
    cols,
    rows,
    lit: piecesAt(m, l.steps, t, clamp(look.power, 0, 1.5), LIT),
    // Quieter while the ball plays in front of it.
    bright: lerp(0.42, 0.94, all) + (e ? 0.12 * e.beats.reduce((v, b) => (t >= b.at ? Math.max(v, Math.exp(-(t - b.at) * 4)) : v), 0) : 0),
    x: lerp(cam.x, 0, k),
    y: lerp(cam.y, e?.y ?? 0, k),
    z: lerp(WALL3 + 0.05, -0.32, k),
    // (Further away it still covers the wall.)
    w: lerp(m.big.w / Math.min(1, zoomOf(look)), m.small.w, k),
    h: lerp(m.big.h / Math.min(1, zoomOf(look)), m.small.h, k),
  };
}

/** The ground and the ceiling of this floor: they light up with the music, and when the ball goes through. */
function slabsAt(l: StepsLayout, t: number, level: number, colors: Rgb[]): Slab3[] {
  return l.slabs.map((s) => {
    const b = ballAt(l, t);
    const near = b ? Math.exp(-(((b.y - s.y) / 1.1) ** 2)) : 0;
    return { ...s, c: colors[s.up ? 0 : 1 % colors.length], lit: clamp(0.35 * level + 0.75 * near, 0, 1) };
  });
}

/** Steps with a flat front, where words can be written. */
const BOARDS = new Set<StepsKind>(["glass", "chrome", "rainbow", "wood"]);
/** Walls that take another colour at the big moment. */
const COLOURED = new Set<BeatStepsLook["wall"]>(["color", "hearts", "grid"]);

/** The song's words on a step of the 3D scene, or hanging under one without a front. */
function solidWords(ctx: Ctx, base: Eye, kind: StepsKind, s: Step, c: Rgb, lit: number, a: number, cam: { x: number }) {
  if (a < 0.02) return;
  if (s.round && !s.up) {
    // Under the open end of the tube, and inside the picture.
    const [wide, high, z] = [1.55, lines(s.word!).length > 1 ? WORD_H * 1.35 : WORD_H, 1.3];
    const room = Math.max(0, base.W / base.unit / 2 / 1.16 - wide / 2 - 0.06);
    const x = clamp(s.x, cam.x - room, cam.x + room);
    const top = s.y - s.h / 2 - 0.1;
    const at = (k: number, y: number) => base.px(x + (k * wide) / 2, y, z);
    stepWords(ctx, [at(-1, top), at(1, top), at(1, top - high), at(-1, top - high)], s.word!, 0.45 + 0.55 * lit, a, mix(c, WHITE, 0.6 + 0.4 * lit), c);
    return;
  }
  if (s.tile || s.up) {
    // Upright on the side the ball doesn't come from: it can face down.
    const high = lines(s.word!).length > 1 ? WORD_H * 1.35 : WORD_H;
    const top = Math.cos(s.tilt) < 0 ? s.y + 0.5 + high : s.y - 0.5;
    const at = (k: number, y: number) => base.px(s.x + k * 0.75, y, 0.5);
    stepWords(ctx, [at(-1, top), at(1, top), at(1, top - high), at(-1, top - high)], s.word!, 0.45 + 0.55 * lit, a, mix(c, WHITE, 0.6 + 0.4 * lit), c);
    return;
  }
  const on = BOARDS.has(kind);
  const eye = leaning(base, s.x, s.y, s.tilt);
  const wide = on ? s.len : Math.max(s.len, 1.5);
  const high = on ? s.h : lines(s.word!).length > 1 ? WORD_H * 1.35 : WORD_H;
  const top = on ? s.y + s.h / 2 : s.y - s.h / 2 - 0.4;
  const z = on ? 0.44 : 0.5;
  const at = (k: number, y: number) => eye.px(s.x + (k * wide) / 2, y, z);
  stepWords(ctx, [at(-1, top), at(1, top), at(1, top - high), at(-1, top - high)], s.word!, 0.45 + 0.55 * lit, a, on ? WHITE : mix(c, WHITE, 0.6 + 0.4 * lit), c);
}

/** What is bright shines over its edges: a small copy of the picture, dark parts taken out, laid over it. */
function bloom(target: Surface, env: RenderEnv, strength: number) {
  if (strength < 0.05) return;
  const { ctx, width: W, height: H } = target;
  const [w, h] = [Math.max(8, Math.round(W / 9)), Math.max(8, Math.round(H / 9))];
  const small = sideSurface(env.pool, env.factory, w, h);
  small.ctx.drawImage(target.canvas, 0, 0, w, h);
  small.ctx.globalCompositeOperation = "multiply";
  small.ctx.drawImage(small.canvas, 0, 0);
  small.ctx.drawImage(small.canvas, 0, 0);
  small.ctx.drawImage(small.canvas, 0, 0);
  small.ctx.globalCompositeOperation = "source-over";
  const less = sideSurface(env.pool, env.factory, Math.max(4, w >> 2), Math.max(4, h >> 2));
  less.ctx.drawImage(small.canvas, 0, 0, less.width, less.height);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = Math.min(1, 0.26 * strength);
  ctx.drawImage(small.canvas, 0, 0, W, H);
  ctx.globalAlpha = Math.min(1, 0.34 * strength);
  ctx.drawImage(less.canvas, 0, 0, W, H);
  ctx.restore();
}

/** Music notes that fly off a step when it is hit. */
function flyingNotes(ctx: Ctx, eye: Eye, s: Step, since: number, c: Rgb, seed: number, power: number) {
  const n = s.p > 0.7 ? 3 : s.p > 0.35 ? 2 : 1;
  const before = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < n; i++) {
    const r = (k: number) => rnd(seed + Math.round(s.at * 983), 90 + k, i);
    const life = 0.95 + 0.6 * r(1);
    const q = since / life;
    if (q >= 1 || q < 0) continue;
    const go = 1 - (1 - q) ** 2;
    const [x, y] = eye.px(s.x + (r(2) - 0.5) * s.len + (r(3) - 0.5) * 1.9 * go + 0.14 * Math.sin(q * 7 + i * 2), s.y + 0.35 + (1 + 1.1 * r(4)) * go, 0.7);
    const size = eye.unit * (0.15 + 0.1 * r(5)) * smooth(Math.min(1, since / 0.12)) * (0.7 + 0.3 * power);
    const a = Math.min(1, (1 - q) * 2.2);
    const two = r(6) > 0.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.3 * Math.sin(q * 6 + i) - 0.1);
    const draw = (fill: string, off: number, grow: number) => {
      ctx.fillStyle = ctx.strokeStyle = fill;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.lineWidth = size * 0.2 + grow;
      const heads = two ? [-0.55, 0.65] : [0];
      ctx.beginPath();
      for (const hx of heads) {
        ctx.moveTo((hx + 0.36) * size + off, off);
        ctx.lineTo((hx + 0.36) * size + off, -1.75 * size + off);
      }
      if (two) ctx.lineTo((heads[0] + 0.36) * size + off, -1.55 * size + off);
      else ctx.quadraticCurveTo(0.5 * size + off, -1.1 * size + off, 0.95 * size + off, -0.95 * size + off);
      ctx.stroke();
      for (const hx of heads) {
        ctx.beginPath();
        ctx.ellipse(hx * size + off, off, size * 0.42 + grow / 2, size * 0.31 + grow / 2, -0.35, 0, TAU);
        ctx.fill();
      }
    };
    draw(css(BLACK, 0.35 * a), size * 0.09, 0);
    draw(css(mix(c, WHITE, 0.55), a), 0, 0);
    ctx.restore();
  }
  ctx.globalCompositeOperation = before;
}

/** Snow, petals and the like, near and far, falling through the picture. They stay where they are while the camera moves past. */
function drawMood(ctx: Ctx, eye: Eye, mood: NonNullable<BeatStepsLook["mood"]>, cam: { x: number; y: number }, t: number, colors: Rgb[], seed: number, much: number) {
  const { W, H, unit: u } = eye;
  const kind = { none: [0, 0, 0], snow: [150, 0.9, 0.035], petals: [64, 1, 0.16], dust: [110, -0.12, 0.034], confetti: [120, 1.7, 0.105], rain: [170, 11, 0.02], bubbles: [42, -0.8, 0.19] }[mood];
  const [n, fall, size] = kind;
  ctx.save();
  ctx.globalCompositeOperation = mood === "dust" || mood === "rain" || mood === "bubbles" ? "lighter" : "source-over";
  ctx.lineCap = "round";
  const count = Math.round(n * (0.5 + 0.5 * much));
  for (let i = 0; i < count; i++) {
    const r = (k: number) => rnd(seed, 200 + k, i);
    // Near ones are bigger, faster and fewer.
    const near = 0.55 + 1.7 * r(1) ** 3;
    const span = H * 1.2;
    const y0 = r(2) * span + (cam.y + fall * t * (0.8 + 0.4 * r(3))) * u * near;
    const y = (((y0 % span) + span) % span) - H * 0.1;
    const sway = mood === "rain" ? 0 : (0.25 + 0.3 * r(4)) * Math.sin(t * (0.6 + r(5)) + i);
    const wide = W * 1.2;
    const x = (((r(6) * wide + (sway - cam.x) * u * near) % wide) + wide) % wide - W * 0.1;
    const s = Math.max(0.8, size * u * near * (0.7 + 0.6 * r(7)));
    const soft = near > 1.5 ? 0.5 : 0.9;
    if (mood === "snow" || mood === "dust") {
      const a = mood === "snow" ? soft : 0.3 + 0.7 * Math.sin(t * (1 + r(8)) + i) ** 2;
      const c: Rgb = mood === "snow" ? WHITE : [255, 214, 130];
      if (mood === "dust") {
        ctx.fillStyle = css([255, 170, 60], 0.22 * a);
        ctx.beginPath();
        ctx.arc(x, y, s * 2.6, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = css(c, a);
      ctx.beginPath();
      ctx.arc(x, y, s, 0, TAU);
      ctx.fill();
    } else if (mood === "rain") {
      ctx.strokeStyle = css([190, 215, 255], 0.5 * soft);
      ctx.lineWidth = s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - u * 0.03, y + u * 0.42 * near);
      ctx.stroke();
    } else if (mood === "bubbles") {
      ctx.strokeStyle = css(mix(WHITE, colors[i % colors.length], 0.35), 0.72);
      ctx.lineWidth = Math.max(0.8, s * 0.09);
      ctx.beginPath();
      ctx.arc(x, y, s, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, s * 0.72, Math.PI * 1.08, Math.PI * 1.42);
      ctx.stroke();
    } else {
      // Petals and paper turn as they fall.
      const turn = t * (1.2 + 2 * r(8)) + r(9) * TAU;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn * 0.7);
      ctx.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(turn)));
      if (mood === "petals") {
        ctx.fillStyle = css(mix([255, 150, 185], [255, 214, 226], r(10)), soft);
        ctx.beginPath();
        ctx.moveTo(-s, 0);
        ctx.quadraticCurveTo(-s * 0.2, -s * 0.95, s, -s * 0.1);
        ctx.quadraticCurveTo(-s * 0.1, s * 0.75, -s, 0);
        ctx.fill();
      } else {
        ctx.fillStyle = css(mix(colors[i % colors.length], WHITE, 0.15), soft);
        ctx.fillRect(-s * 0.7, -s * 0.4, s * 1.4, s * 0.8);
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawScene(target: Surface, scene: StepsScene, asked: BeatStepsLook, clip: Clip, t: number, env: RenderEnv) {
  const world = asked.style === "3d" ? steps3D() : null;
  const { ctx, width: W, height: H } = target;
  const l = scene.layout;
  const seed = hashString(`${clip.gen?.seed ?? clip.id}-look`);
  const zoom = l.place ? 1 : zoomOf(asked);
  const there = !!asked.there || zoom !== 1;
  const { cam, seen } = seenAt(l, asked, t, W / H, !!world);
  const level = scene.level(t);
  const power = clamp(asked.power, 0, 1.5) * clamp(clip.fx!.intensity, 0, 1.5);
  const much = env.quality === "export" ? 1 : 0.6;
  const colors: Rgb[] = stepColors(asked).map(rgb);
  const [ballA, ballB, ballC] = asked.ballColors.map(rgb);
  const ball = ballAt(l, t);
  // The second of two balls, drawn like the first one but with its own picture and colour.
  const pair = pairOf(asked);
  const ball2 = pair ? ballAt(l, t, 1) : null;
  const has = (k: BeatStepsLook["hits"][number]) => power > 0.01 && look.hits.includes(k);
  const cur = lastStepAt(l, t);
  const picture = world?.draw(solidFrame(scene, asked, clip, t, env, W, H, seen, cam, level, colors, seed, cur)) ?? null;
  // Without 3D (or on a phone that can't) everything is drawn flat.
  const look = picture ? asked : flatLook(asked);
  const eye = picture || l.place ? eyeOf(seen, cam.view, W, H) : eyeAt(cam, W, H);
  const u = eye.unit;
  // Steps hit in the last seconds: what their hits set off is still there.
  const recent: Step[] = [];
  for (let i = cur; i >= 0 && t - l.steps[i].at < 1.7; i--) recent.push(l.steps[i]);
  const colorOf = (s: { color: number }) => colors[s.color % colors.length];
  const e = l.ending && t >= l.ending.from ? l.ending : null;
  const sinceDrop = look.burst && l.drop != null && t >= l.drop ? t - l.drop : -1;
  const flood = sinceDrop >= 0 ? Math.exp(-sinceDrop * 1.15) : 0;
  // On a floor of the tower the next reel starts where the ball leaves: nothing goes dark there.
  const floor = floorOf(look);
  const fades = look.loop && !floor && !l.place;
  const closing = fades ? clamp((l.end - t) / 0.45, 0, 1) : 1;
  // It starts as it ended, with the dark wall alone, and the steps come in at once.
  // (A name at the start is there in the very first picture.)
  const opening = fades && l.signs?.[0]?.k !== "start" ? smooth((t - l.start) / 0.3) : 1;
  const hold = missAt(l, t);

  /* The wall and all the light on it */
  const lights: Light[] = [];
  const beatLight = has("light");
  for (const s of recent) {
    const q = Math.exp(-(t - s.at) * (s.p > 0.7 ? 3 : 4)) * (0.35 + 0.75 * s.p);
    lights.push({ x: s.x, y: s.y + 0.3, r: 2.1, c: colorOf(s), a: 0.34 * q * clamp(look.glow, 0, 1.5) });
    if (beatLight) lights.push({ x: s.x, y: s.y + 0.5, r: 3.4 + 2.2 * s.p, c: mix(colorOf(s), WHITE, 0.16), a: Math.min(1, 0.78 * q * power) });
  }
  if (e) for (const b of e.beats) if (t >= b.at && t - b.at < 1.5) lights.push({ x: 0, y: e.y, r: 4.6, c: mix(colors[0], WHITE, 0.15), a: (beatLight ? 0.55 : 0.25) * Math.exp(-(t - b.at) * 3.4) * (0.4 + 0.6 * b.p) * Math.max(0.4, power) });
  if (ball) lights.push({ x: ball.x, y: ball.y, r: 1.9, c: ballB, a: 0.2 * look.ballGlow * (0.8 + 0.4 * level) });
  if (ball2) lights.push({ x: ball2.x, y: ball2.y, r: 1.9, c: colors[1], a: 0.2 * look.ballGlow * (0.8 + 0.4 * level) });
  if (flood > 0.01) {
    const at = l.steps[lastStepAt(l, l.drop!)];
    const a = flood * soften(look, power);
    lights.push({ x: pair ? 0 : at.x, y: at.y + 0.5, r: 7.5, c: mix(colors[0], WHITE, 0.12), a });
    lights.push({ x: -2.2, y: cam.y + 3, r: 5.5, c: colors[1 % colors.length], a: 0.85 * a });
    lights.push({ x: 2.2, y: cam.y - 3, r: 5.5, c: colors[2 % colors.length], a: 0.85 * a });
  }
  const after = sinceDrop >= 0 ? smooth(sinceDrop / 0.5) : 0;
  const wallC = look.wall === "video" ? WHITE : look.wall === "color" ? mix(rgb(look.wallColor), rgb(look.dropColor), after) : rgb(look.wallColor);
  // A coloured wall gives back its own colour.
  const most = Math.max(...wallC, 1);
  for (const x of lights) {
    if (look.wall !== "sky") x.c = x.c.map((v, i) => v * (0.5 + (0.5 * wallC[i]) / most)) as Rgb;
    x.a *= closing;
  }
  const dim = clamp(look.bright, 0, 1) * (look.wall === "video" ? 0.9 : look.wall === "color" ? 1.1 : 0.62) * (0.94 + 0.12 * level);
  if (l.place) drawPlace(target, env, eye, l, look, clip, t, recent, colors, power, flood, level);
  else if (!picture || look.wall === "sky" || look.wall === "video") drawWall(target, env, eye, look, cam, lights, mix(BLACK, wallC, dim), t, level, seed);
  if (picture) {
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(picture, 0, 0, W, H);
    bloom(target, env, clamp(look.glow, 0, 1.5) * (l.place ? 0.45 : 1) * (zoom < 1 ? 0.4 + 0.6 * zoom : 1));
    // Darker towards the edges, so the eye stays with the ball.
    const v = ctx.createRadialGradient(W / 2, H * 0.44, H * 0.22, W / 2, H * 0.46, H * 0.68);
    v.addColorStop(0, "rgba(4,3,14,0)");
    v.addColorStop(1, `rgba(4,3,14,${look.bright > 0.6 ? 0.3 : 0.5})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  const panel = picture ? null : panelAt(l, look, clip, t, env, cam);
  if (panel && !e) flatPanel(ctx, eye, panel, colors, opening);

  /* On the wall */
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if ((look.ball === "disco" || look.ball === "gold") && ball) discoSpots(ctx, eye, ball.x, ball.y, t, ballC, 0.34 * (0.5 + 0.6 * level) * closing * look.ballGlow, seed);
  if (has("waves"))
    for (const s of recent) {
      if (!s.bass && s.p < 0.5) continue;
      waves(ctx, eye, s.x, s.y, t - s.at, colorOf(s), 3 + 2.6 * s.p, power * (0.5 + 0.5 * s.p), 0.46);
    }

  /* The rails and the steps */
  ctx.globalCompositeOperation = "source-over";
  // A song that ends softly: the rail goes as the steps become the shape.
  // (What stands there already comes out of the dark with the wall.)
  const coming = there ? 1 : opening;
  const rails = coming * closing * (e ? 1 - smooth((t - e.from) / 0.5) : 1);
  if (rails > 0.01 && !picture) for (const r of l.rails) if (there || (t > r.from - AHEAD && t < r.to + 3)) drawRail(ctx, eye, r, t, l, level, colors, seed, rails, there);
  const glowBy = clamp(look.glow, 0, 1.5);
  if (!l.place && (!e || t < e.from + 0.5)) {
    // Tiles stand close, above and below: each word is seen only around its own beat.
    const up = goesUp(look);
    for (let i = 0; i < l.steps.length; i++) {
      const s = l.steps[i];
      if (s.on != null || Math.abs(s.y - cam.y) > cam.view) continue;
      const since = t - s.at;
      const near = s.at - AHEAD < l.start ? 1 : smooth((since + AHEAD) / 0.5);
      const out = there ? 1 : near;
      if (out <= 0) continue;
      if (since > BREAKS && s.strong && has("break")) {
        if (since < 1.3) shards(ctx, eye, s, since, colorOf(s), seed + i, much);
        continue;
      }
      if (picture) {
        const word = wordOn(l, i, t);
        // What hangs under a step comes with its beat; what is written on one stands there with it.
        if (word) solidWords(ctx, eye, boardOf(look.step, s), { ...s, word }, colorOf(s), glowOf(l, i, t, glowBy), (!s.up && BOARDS.has(boardOf(look.step, s)) ? out : near) * (e ? clamp(1 - (t - e.from) / 0.35, 0, 1) : 1) * (up ? smooth((since + 0.45) / 0.3) * (1 - smooth((since - 1.1) / 0.5)) : 1), cam);
        continue;
      }
      // Pieces of the last shape take over from here.
      const going = e ? clamp(1 - (t - e.from) / 0.35, 0, 1) * (i === l.steps.length - 1 ? 1 : 0.8) : 1;
      const last = felt(l, i, t);
      const dip = dipOf(last, t - last.at);
      // Without 3D a tube is a round plate there where the ball hits it.
      const off = s.round ? (s.h - STEP_H) / 2 : dip;
      drawBlock(ctx, eye, look.step, { x: s.x + Math.sin(s.tilt) * -off, y: s.y + Math.cos(s.tilt) * off, len: s.len * out, h: s.round ? STEP_H : s.h, d: 1 * out, c: colorOf(s), lit: glowOf(l, i, t, glowBy), a: out * going * coming * closing, word: wordOn(l, i, t), tilt: s.tilt, pins: !l.mosaic, since, seed: seed + i }, glowBy);
    }
  }
  if (panel && e) flatPanel(ctx, eye, panel, colors, closing);
  if (e && !picture) for (const b of endingBlocks(e, colors, t, closing, seed)) drawBlock(ctx, eye, look.step, b, glowBy);

  if (!picture) for (const s of slabsAt(l, t, level, colors)) flatSlab(ctx, eye, s, zoom < 1);

  /* Colour powder, behind the ball */
  if (has("powder")) for (const s of recent) if (s.p > 0.3) powder(ctx, eye, env.factory, s, t - s.at, colors, seed, power, much);

  /* The ball */
  // (Two of them don't burst: they meet.)
  const gone = !pair && sinceDrop >= 0 && sinceDrop < REBORN;
  const size = gone ? smooth((sinceDrop - 0.1) / (REBORN - 0.1)) : 1;
  const both = [{ ball, look, who: 0 as const }, ...(pair ? [{ ball: ball2, look: secondLook(look, pair), who: 1 as const }] : [])];
  for (const { ball, look, who } of both) {
    if (!ball || size <= 0.02 || picture) continue;
    const d = -WALL + 0.1;
    const [sx, sy] = eye.px(ball.x + SHADE[0] * d, ball.y + SHADE[1] * d, WALL);
    ctx.globalCompositeOperation = "source-over";
    // (Over the user's own photo there is no wall behind it.)
    if (!l.place) glow(ctx, sx, sy, l.r * u * 1.7 * size, l.r * u * 1.7 * size, BLACK, 0.62 * closing);
    ctx.globalCompositeOperation = "lighter";
    if (!gone) trails(ctx, eye, l, t, closing < 1 ? { ...look, trail: look.trail * closing } : look, ballA, who ? colors[1] : ballB, who);
    drawBall(target, scene, look, clip, t, env, eye, ball, size, level, colors, who || pair ? lastStepOf(l, t, who) : cur, seed, who);
  }

  if (hold > 0.01) holdBreath(ctx, eye, l, t, hold, ball, colors, seed);
  signs(ctx, eye, l, look, t, colors, level);

  /* Light in front */
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  if (has("sparks"))
    for (const s of recent) sparks(ctx, eye, ...touch(s), t - s.at, Math.round((14 + 64 * s.p * s.p + (s.p > 0.75 ? 34 : 0)) * power * much), 1.1 + 1.6 * s.p, 1.5, [WHITE, colorOf(s), mix(colorOf(s), WHITE, 0.5), ballB], seed + Math.round(s.at * 997), 1.05, s.tilt);
  if (e && has("sparks")) for (const b of e.beats) {
    // From where the ball lands on the shape.
    const at = !b.air && t >= b.at && t - b.at < 1.1 && b.at < l.end - 0.5 ? ballAt(l, b.at) : null;
    if (at) sparks(ctx, eye, at.x, at.y - l.r, t - b.at, Math.round(40 * power * much * b.p), 2.2, 1.7, [WHITE, ...colors], seed + Math.round(b.at * 991));
    if (at && pair) sparks(ctx, eye, -at.x, at.y - l.r, t - b.at, Math.round(40 * power * much * b.p), 2.2, 1.7, [WHITE, ...colors], seed + Math.round(b.at * 993));
  }
  if (has("notes")) for (const s of recent) flyingNotes(ctx, eye, s, t - s.at, colorOf(s), seed, power);
  if (has("lightning"))
    for (const s of recent) {
      const since = t - s.at;
      const life = 0.13 + 0.16 * s.p;
      if (since >= life || s.p < 0.25) continue;
      const jump = Math.floor(since * 24);
      const a = Math.pow(1 - since / life, 0.6) * Math.min(1, 0.5 + 0.5 * power);
      const next = l.steps[l.steps.indexOf(s) + 1];
      const from = eye.px(s.x, s.y + s.h / 2, 0.3);
      const id = seed + Math.round(s.at * 991);
      const ends: [number, number][] = next && next.at - s.at < 1.5 ? [eye.px(next.x, next.y + next.h / 2, 0.3)] : [];
      for (let i = 0; i < Math.round(3 * s.p * power); i++) {
        const q = rnd(id, 5, i) * TAU;
        const far = 1.4 + 2 * rnd(id, 6, i);
        ends.push(eye.px(s.x + Math.cos(q) * far, s.y + Math.sin(q) * far));
      }
      ends.forEach((to, i) => {
        trace(ctx, boltPath(from[0], from[1], to[0], to[1], (n) => rnd(id + jump * 31 + i, n)));
        lightLine(ctx, u * (i ? 0.018 : 0.032), mix(colorOf(s), [120, 160, 255], 0.5), a, 0.85);
      });
      if (next && ends.length) glow(ctx, ends[0][0], ends[0][1], u, u * 0.7, colorOf(next), 0.4 * a);
    }
  if (sinceDrop >= 0 && sinceDrop < 1.9) {
    // The drop: the ball bursts.
    const at = l.steps[lastStepAt(l, l.drop!)];
    const { x: ax, y } = ballAt(l, at.at)!;
    const bx = pair ? 0 : ax;
    const [x, sy] = eye.px(bx, y, 0.2);
    const p = Math.max(0.5, power);
    glow(ctx, x, sy, u * (2 + 4 * smooth(sinceDrop / 0.25)), u * (2 + 4 * smooth(sinceDrop / 0.25)), mix(pair ? colors[1] : ballB, WHITE, 0.4), (pair ? 0.3 : 0.85) * soften(look, power) * Math.exp(-sinceDrop * 5.5));
    waves(ctx, eye, bx, y, sinceDrop, mix(ballB, WHITE, 0.4), 6.2, 1.2 * p, 1);
    waves(ctx, eye, bx, y, sinceDrop - 0.12, colorOf(at), 5, p, 1);
    sparks(ctx, eye, bx, y, sinceDrop, Math.round(330 * Math.min(1.2, p) * much), 4.6, Math.PI, [WHITE, ballB, ballC, ...colors], seed + 5, 1.8);
  }
  if (look.mood && look.mood !== "none") drawMood(ctx, eye, look.mood, cam, slowTime(l, t) - l.start, colors, seed, much);
  const dark = 1 - Math.min(opening, closing);
  if ((picture || (there && !l.place)) && dark > 0.003) {
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = css(BLACK, dark);
    ctx.fillRect(0, 0, W, H);
  }
  resetCtx(ctx);
}

/** The user's own photo: dark like a room in the evening, and every hit lights up what it lands on. */
function drawPlace(target: Surface, env: RenderEnv, eye: Eye, l: StepsLayout, look: BeatStepsLook, clip: Clip, t: number, recent: Step[], colors: Rgb[], power: number, flood: number, level: number) {
  const { ctx, width: W, height: H } = target;
  const place = placeOf(look)!;
  resetCtx(ctx);
  const asset = env.assets[place.photo];
  const pic = asset ? env.getFrame(clip, asset, 0) : null;
  ctx.fillStyle = "rgb(20,20,30)";
  ctx.fillRect(0, 0, W, H);
  if (pic) {
    const { crop } = placesIn(place, W / H, pic.width / pic.height);
    if (crop.w > 1.001 || crop.h > 1.001) {
      // The whole width (or height) of the photo is needed: the rest is the photo again, soft and dark.
      const full = cropTo(W / H, pic.width / pic.height, 0.5, 0.5);
      const [bw, bh] = [Math.max(4, Math.round(W / 40)), Math.max(4, Math.round(H / 40))];
      const back = sideSurface(env.pool, env.factory, bw, bh);
      resetCtx(back.ctx);
      back.ctx.drawImage(pic.image, full.x * pic.width, full.y * pic.height, full.w * pic.width, full.h * pic.height, 0, 0, bw, bh);
      back.ctx.fillStyle = "rgba(8,8,16,0.45)";
      back.ctx.fillRect(0, 0, bw, bh);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(back.canvas, 0, 0, W, H);
    }
    const [x0, y0, x1, y1] = [Math.max(0, crop.x), Math.max(0, crop.y), Math.min(1, crop.x + crop.w), Math.min(1, crop.y + crop.h)];
    ctx.drawImage(pic.image, x0 * pic.width, y0 * pic.height, (x1 - x0) * pic.width, (y1 - y0) * pic.height, ((x0 - crop.x) / crop.w) * W, ((y0 - crop.y) / crop.h) * H, ((x1 - x0) / crop.w) * W, ((y1 - y0) / crop.h) * H);
  }
  // Small and drawn large: it is all soft light.
  const [w, h] = [Math.max(8, Math.round(W / 8)), Math.max(8, Math.round(H / 8))];
  const spot = (g: Ctx, s: Step, far: number, c: Rgb, a: number) => {
    const [x, y] = eye.px(s.x, s.y);
    glow(g, (x / W) * w, (y / H) * h, (far * eye.unit * w) / W, (far * eye.unit * h) / H, c, Math.min(1, a));
  };
  const hit = (s: Step) => Math.exp(-(t - s.at) * (s.p > 0.7 ? 2.6 : 3.4)) * (0.45 + 0.65 * s.p) * power * (look.hits.includes("light") ? 1 : 0.3);
  const first = l.steps[0];
  // Before the first beat it is the photo as it is, when there is time for that.
  const evening = !first ? 0 : first.at - l.start < 1.2 ? 1 : smooth((t - first.at + 0.7) / 0.7);
  const dark = clamp(0.86 - 0.72 * look.bright - 0.08 * level, 0.08, 0.86) * evening * (1 - 0.75 * flood);
  const shade = sideSurface(env.pool, env.factory, w, h);
  resetCtx(shade.ctx);
  shade.ctx.clearRect(0, 0, w, h);
  shade.ctx.fillStyle = css([7, 6, 18], dark);
  shade.ctx.fillRect(0, 0, w, h);
  shade.ctx.globalCompositeOperation = "destination-out";
  for (const s of recent) spot(shade.ctx, s, 3.1 + 1.6 * s.p, WHITE, 1.15 * hit(s));
  resetCtx(shade.ctx);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(shade.canvas, 0, 0, W, H);
  // The light has the colour of the thing's turn.
  shade.ctx.clearRect(0, 0, w, h);
  shade.ctx.globalCompositeOperation = "lighter";
  for (const s of recent) spot(shade.ctx, s, 2.5 + 1.2 * s.p, colors[s.color % colors.length], 0.8 * hit(s) * clamp(look.glow, 0, 1.5));
  resetCtx(shade.ctx);
  ctx.globalCompositeOperation = "overlay";
  ctx.drawImage(shade.canvas, 0, 0, W, H);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.28;
  ctx.drawImage(shade.canvas, 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  // Its shadow on what it stands on or comes down to: small and dark when it touches.
  const ball = ballAt(l, t);
  if (!ball) return;
  const i = lastStepAt(l, t);
  const near = [l.steps[i], l.steps[i + 1]].filter(Boolean);
  near.forEach((s, k) => {
    if (k && near[0].x === s.x && near[0].y === s.y) return;
    const gap = ball.y - l.r - s.y;
    const up = Math.max(0, gap);
    // (None on a thing that is above the ball.)
    const a = 0.6 * Math.exp(-up * 1.5 + Math.min(0, gap) * 8) * Math.exp(-(((ball.x - s.x) / 0.8) ** 2));
    const [x, y] = eye.px(ball.x, s.y);
    glow(ctx, x, y + eye.unit * 0.03, eye.unit * l.r * (1.05 + 0.5 * up), eye.unit * l.r * (0.32 + 0.14 * up), BLACK, a);
  });
}

/** The hidden picture without 3D. */
function flatPanel(ctx: Ctx, eye: Eye, p: Panel3, colors: Rgb[], a: number) {
  if (a < 0.01) return;
  const at = (i: number, j: number) => eye.px(p.x + (i / p.cols - 0.5) * p.w, p.y + (0.5 - j / p.rows) * p.h, p.z);
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = a;
  quad(ctx, [at(0, 0), at(p.cols, 0), at(p.cols, p.rows), at(0, p.rows)]);
  ctx.fillStyle = "rgb(16,17,27)";
  ctx.fill();
  const [cw, ch] = [(p.crop.w * p.picW) / p.cols, (p.crop.h * p.picH) / p.rows];
  for (let r = 0; r < p.rows; r++)
    for (let c = 0; c < p.cols; c++) {
      const i = r * p.cols + c;
      const seen = p.lit[i * 2];
      const g = 0.02;
      const [A, B, D] = [at(c + g, r + g), at(c + 1 - g, r + g), at(c + g, r + 1 - g)];
      const E = at(c + 1 - g, r + 1 - g);
      if (Math.min(A[0], D[0]) > eye.W || Math.max(B[0], E[0]) < 0 || A[1] > eye.H || E[1] < 0) continue;
      if (seen < 0.02) {
        quad(ctx, [A, B, E, D]);
        ctx.fillStyle = "rgb(27,29,44)";
        ctx.fill();
        continue;
      }
      const v = p.bright + p.lit[i * 2 + 1];
      ctx.save();
      quad(ctx, [A, B, E, D]);
      ctx.clip();
      ctx.globalAlpha = a * seen;
      // Its corners as they are on the wall.
      ctx.transform(B[0] - A[0], B[1] - A[1], D[0] - A[0], D[1] - A[1], A[0], A[1]);
      if (p.pic) ctx.drawImage(p.pic, p.crop.x * p.picW + c * cw, p.crop.y * p.picH + r * ch, cw, ch, -0.02, -0.02, 1.04, 1.04);
      else {
        ctx.fillStyle = css(colors[(i * 7) % colors.length]);
        ctx.fillRect(-0.02, -0.02, 1.04, 1.04);
      }
      if (v < 0.98) ctx.fillStyle = css(BLACK, 1 - Math.sqrt(v));
      else ctx.fillStyle = css(WHITE, Math.min(0.5, (v - 0.98) * 0.6));
      ctx.fillRect(-0.02, -0.02, 1.04, 1.04);
      ctx.restore();
    }
  ctx.restore();
}

/** The ground or the ceiling of a floor without 3D: two dark blocks with the hole between them. */
function flatSlab(ctx: Ctx, eye: Eye, s: Slab3, wide: boolean) {
  const [high, far] = wide ? [16, 24] : [6, 9];
  const dir = s.up ? 1 : -1;
  const front = 0.6;
  ctx.globalCompositeOperation = "source-over";
  for (const [a, b] of [[-far, s.x - s.gap], [s.x + s.gap, far]]) {
    const at = (x: number, y: number, z: number) => eye.px(x, s.y + y * dir, z);
    // The top of the ground; under a ceiling the camera doesn't see.
    if (!s.up) {
      quad(ctx, [at(a, 0, WALL), at(b, 0, WALL), at(b, 0, front), at(a, 0, front)]);
      ctx.fillStyle = "rgb(44,46,66)";
      ctx.fill();
    }
    quad(ctx, [at(a, 0, front), at(b, 0, front), at(b, high, front), at(a, high, front)]);
    ctx.fillStyle = "rgb(24,25,38)";
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    trace(ctx, [...at(a, 0, front), ...at(b, 0, front)]);
    lightLine(ctx, eye.unit * 0.06, s.c, 0.55 + 0.45 * s.lit, 0.4 + 0.6 * s.lit);
    ctx.globalCompositeOperation = "source-over";
  }
}

/** While the ball hangs on the edge: all but the ball goes dark, and crumbs fall off the step. */
function holdBreath(ctx: Ctx, eye: Eye, l: StepsLayout, t: number, hold: number, ball: ReturnType<typeof ballAt>, colors: Rgb[], seed: number) {
  const m = l.miss!;
  const u = eye.unit;
  const c = colors[(l.steps.find((s) => s.at === m.from)?.color ?? 0) % colors.length];
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < 26; i++) {
    const born = m.from + 0.2 + ((m.to - m.from) * i) / 26;
    const since = (t - born) * 0.75;
    if (since <= 0 || since > 1.5) continue;
    const r = (k: number) => rnd(seed, 300 + k, i);
    const [x, y] = eye.px(m.x - m.side * 0.12 * r(1) + m.side * 0.25 * since * r(2), m.y - 0.12 - 1.9 * since * since, 0.3 * (r(3) - 0.3));
    const s = u * (0.012 + 0.026 * r(4) ** 2);
    const turn = r(5) * TAU + since * 6;
    ctx.fillStyle = css(mix(mix(c, [150, 145, 150], 0.7), WHITE, 0.3 * r(6)), Math.min(1, 1.6 - since) * hold);
    quad(ctx, [0, 1.9, 3.6].map((a) => [x + Math.cos(turn + a) * s * 1.5, y + Math.sin(turn + a) * s * 1.5] as [number, number]));
    ctx.fill();
  }
  const [x, y] = ball ? eye.px(ball.x, ball.y) : [eye.W / 2, eye.H / 2];
  const g = ctx.createRadialGradient(x, y, u * 0.9, x, y, u * 4.4);
  g.addColorStop(0, css(BLACK, 0));
  g.addColorStop(0.45, css([4, 3, 14], 0.5 * hold));
  g.addColorStop(1, css([4, 3, 14], 0.9 * hold));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, eye.W, eye.H);
}

/** Words that light up in the scene, in a box this wide and high around (x, y). */
function sign(ctx: Ctx, eye: Eye, text: string, x: number, y: number, w: number, h: number, z: number, c: Rgb, a: number) {
  if (a < 0.02 || !text) return;
  // With a camera that looks from the side it still stays inside the picture.
  const [left, right] = [-0.5, 0.5].map((d) => eye.px(x + d * w, y, z)[0]);
  const rim = eye.W * 0.03;
  x += (Math.max(0, rim - left) - Math.max(0, right - (eye.W - rim))) / eye.scale(x, y, z);
  const at = (dx: number, dy: number) => eye.px(x + dx * w, y + dy * h, z);
  const F = [at(-0.5, 0.5), at(0.5, 0.5), at(0.5, -0.5), at(-0.5, -0.5)];
  const [px, py] = at(0, 0);
  if (py < -h * eye.unit || py > eye.H + h * eye.unit) return;
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, px, py, w * 0.62 * eye.unit, h * 0.9 * eye.unit, c, 0.34 * a);
  ctx.globalCompositeOperation = "source-over";
  stepWords(ctx, F, text, 1, a, mix(c, WHITE, 0.82), c, [text]);
}

/** The number of this floor and of the next one, and what stands under the whole picture. */
function signs(ctx: Ctx, eye: Eye, l: StepsLayout, look: BeatStepsLook, t: number, colors: Rgb[], level: number) {
  const floor = floorOf(look);
  // (As wide as without zoom: they belong to the wall.)
  const half = ((eye.W / eye.H) * cameraAt(l, t).view) / 2;
  if (floor) {
    const word = floor.word.trim();
    const name = (n: number) => `${word}${word ? " " : ""}${n}`;
    const pulse = 0.82 + 0.18 * level;
    // Beside the ball's way in, under the ceiling.
    const first = l.steps[0];
    const top = l.slabs.find((s) => s.up);
    const b0 = ballAt(l, l.start);
    if (first && b0) {
      const side = (top ? top.x : b0.x) > 0 ? -1 : 1;
      const w = Math.min(2.2, half * 0.86);
      const mid = (cameraAt(l, l.start).x + cameraAt(l, l.start + 1.2).x) / 2;
      const y = top ? top.y - 0.62 : Math.min(b0.y, first.y + 3.2);
      sign(ctx, eye, name(floor.n), mid + side * (half - w / 2 - 0.05), y, w, 0.72, -0.9, colors[0], pulse * smooth((t - l.start + 0.2) / 0.3) * (1 - smooth((t - l.start - 5) / 0.5)));
    }
    const low = l.slabs.find((s) => !s.up);
    if (low) {
      const side = low.x > 0 ? -1 : 1;
      const w = Math.min(2.4, half + Math.abs(low.x) - low.gap - 0.2);
      sign(ctx, eye, `▼ ${name(floor.n + 1)}`, side * (half - w / 2 - 0.1), low.y - 0.5, w, 0.62, 0.74, colors[1 % colors.length], pulse * smooth((t - (l.end - 3.2)) / 0.5));
    }
  }
  const names = pairOf(look)?.text.trim();
  if (names && l.ending) {
    const a = smooth((t - l.ending.done + 0.15) / 0.4);
    const low = Math.min(...l.ending.pieces.map((p) => p.y));
    sign(ctx, eye, names, 0, low - 0.62, Math.min(half * 1.9, 5) * (1 + 0.14 * (1 - a)), 0.92, 0, mix(colors[0], colors[1], 0.5), a);
  }
  const text = hiddenOf(look)?.text.trim();
  if (l.mosaic && text) {
    const a = smooth((t - l.mosaic.shown - 0.12) / 0.25);
    const grow = 1 + 0.18 * (1 - a);
    // A very short reel has no frame of steps: there it stands in the photo that fills the wall.
    const c = cameraAt(l, t);
    const [x, y] = l.ending ? [0, l.ending.y - l.mosaic.small.h / 2 - (floor ? 0.58 : 0.74)] : [c.x, c.y - l.view * (floor ? 0.22 : 0.32)];
    sign(ctx, eye, text, x, y, Math.min(half * 1.9, 5.4) * grow, (floor ? 0.8 : 1) * grow, 0, colors[0], a);
  }
}

/** Rings of light running out from a hit. `flat`: 1 = round (in the air), less = lying on the wall. */
function waves(ctx: Ctx, eye: Eye, x: number, y: number, since: number, c: Rgb, far: number, a: number, flat: number) {
  if (since < 0) return;
  const [px, py] = eye.px(x, y, 0);
  for (let i = 0; i < 3; i++) {
    const q = (since - i * 0.085) / 0.85;
    if (q <= 0 || q >= 1) continue;
    const r = far * (1 - Math.pow(1 - q, 2.6)) * (1 - i * 0.16) * eye.unit;
    ctx.beginPath();
    ctx.ellipse(px, py, Math.max(1, r), Math.max(1, r * flat), 0, 0, TAU);
    lightLine(ctx, eye.unit * 0.034 * (1 - 0.6 * q), mix(c, WHITE, i ? 0.05 : 0.35), Math.min(1, a) * Math.pow(1 - q, 1.5) * (1 - i * 0.22), 0.5);
  }
}

/** Where the ball touches a step. */
const touch = (s: Step): [number, number] => [s.x - (Math.sin(s.tilt) * s.h) / 2, s.y + (Math.cos(s.tilt) * s.h) / 2];

function sparks(ctx: Ctx, eye: Eye, x: number, y: number, since: number, n: number, far: number, spread: number, cols: Rgb[], seed: number, last = 1.05, tilt = 0) {
  if (since < 0 || since > last) return;
  const u = eye.unit;
  const [ox, oy] = eye.px(x, y, 0.2);
  for (let i = 0; i < n; i++) {
    const life = last * (0.35 + 0.65 * rnd(seed, 31, i));
    const p = since / life;
    if (p >= 1) continue;
    const dir = -Math.PI / 2 - tilt + (rnd(seed, 32, i) + rnd(seed, 33, i) - 1) * spread;
    const fly = far * (0.3 + 0.9 * Math.pow(rnd(seed, 34, i), 1.4));
    const at = (q: number): [number, number] => {
      const d = fly * (1 - Math.pow(1 - q, 2.4)) * u;
      return [ox + Math.cos(dir) * d, oy + Math.sin(dir) * d + 0.75 * u * q * q * life];
    };
    const [x1, y1] = at(p);
    if (x1 < -20 || x1 > eye.W + 20 || y1 < -20 || y1 > eye.H + 20) continue;
    const [x0, y0] = at(Math.max(0, p - 0.1));
    // All of them start at one point: there they would add up to a white blot.
    const fade = Math.pow(1 - p, 1.2) * Math.min(1, 0.22 + since / (0.1 + n * 0.0006));
    const c = cols[i % cols.length];
    const w = u * (0.011 + 0.02 * rnd(seed, 35, i)) * (0.5 + 0.5 * fade);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = w * 3.4;
    ctx.strokeStyle = css(c, 0.2 * fade);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.6, w);
    ctx.strokeStyle = css(mix(c, WHITE, 0.45), fade);
    ctx.stroke();
  }
}

/** A strong hit breaks the step: pieces of glass fly off and fall. */
function shards(ctx: Ctx, eye: Eye, s: Step, since: number, c: Rgb, seed: number, much: number) {
  const n = Math.round(40 * much) + 10;
  const u = eye.unit;
  for (let i = 0; i < n; i++) {
    const r = (q: number) => rnd(seed, 70 + q, i);
    const k = (i + 0.5) / n - 0.5;
    const vx = k * 4.6 + (r(1) - 0.5) * 2.4;
    const vy = 0.4 + 3.2 * r(2);
    const x = s.x + k * s.len + vx * since * (1 - 0.25 * since);
    const y = s.y + (r(3) - 0.5) * s.h + vy * since - 6.4 * since * since;
    const [px, py] = eye.px(x, y, (r(4) - 0.4) * 1.2);
    if (py > eye.H + 30 || px < -30 || px > eye.W + 30) continue;
    const size = u * (0.06 + 0.16 * r(5));
    const spin = r(6) * TAU + since * (r(7) - 0.5) * 16;
    // It turns in space too: it gets thin, and flashes when it faces the light.
    const face = Math.cos(r(8) * TAU + since * (4 + 9 * r(9)));
    const fade = clamp(1.6 - since * 1.35, 0, 1);
    const at = (a: number, d: number): [number, number] => {
      const [ax, ay] = [Math.cos(a) * d * size * (0.25 + 0.75 * Math.abs(face)), Math.sin(a) * d * size];
      return [px + ax * Math.cos(spin) - ay * Math.sin(spin), py + ax * Math.sin(spin) + ay * Math.cos(spin)];
    };
    quad(ctx, [at(0.2 + r(10), 1), at(2 + r(11), 0.8), at(4 + r(12) * 1.2, 0.95)]);
    const hot = face > 0.75 ? 0.9 : 0.25 + 0.3 * Math.abs(face);
    ctx.fillStyle = css(mix(c, WHITE, hot), fade * (0.55 + 0.45 * Math.abs(face)));
    ctx.fill();
    if (face > 0.8 && i % 3 === 0) {
      ctx.globalCompositeOperation = "lighter";
      glow(ctx, px, py, size * 3, size * 3, c, 0.4 * fade);
      ctx.globalCompositeOperation = "source-over";
    }
  }
}

/** Clouds of colour, like powder thrown at Holi. */
function powder(ctx: Ctx, eye: Eye, factory: SurfaceFactory, s: Step, since: number, colors: Rgb[], seed: number, power: number, much: number) {
  if (since < 0 || since > 1.6) return;
  const id = seed + Math.round(s.at * 983);
  const n = Math.round((16 + 30 * s.p) * much);
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < n; i++) {
    const r = (q: number) => rnd(id, 90 + q, i);
    const life = 0.8 + 0.8 * r(1);
    const q = since / life;
    if (q >= 1) continue;
    const dir = -Math.PI / 2 + (r(2) + r(3) - 1) * 1.8;
    const far = (0.4 + 2 * s.p) * Math.sqrt(r(4)) * (1 - Math.pow(1 - q, 3)) * (0.6 + 0.4 * power);
    const [x, y] = eye.px(s.x + Math.cos(dir) * far + 0.12 * Math.sin(since * 2 + i), s.y + s.h / 2 - Math.sin(dir) * far * 0.85 - 0.25 * q * q);
    const R = eye.unit * (0.22 + 0.55 * r(5)) * (0.45 + 0.8 * q);
    ctx.globalAlpha = clamp(0.5 * power * Math.min(1, since / 0.05) * Math.pow(1 - q, 1.3), 0, 0.8);
    ctx.drawImage(puff(factory, colors[(s.color + Math.floor(r(6) * 3)) % colors.length]).canvas, x - R, y - R, R * 2, R * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

/** The rail the ball rolls down while nothing is played: two metal bars with rungs like a ladder, on pins. */
function drawRail(ctx: Ctx, eye: Eye, r: StepsLayout["rails"][number], t: number, l: StepsLayout, level: number, colors: Rgb[], seed: number, alpha: number, there: boolean) {
  const here = there ? railLight(r, t) : r.k(t);
  const u = eye.unit;
  const first = Math.abs(Math.round(r.from * 7 + seed));
  r.parts.forEach((p, n) => {
    // Every piece comes out of the wall a little before the ball gets there.
    const a = there ? alpha : alpha * smooth((t - (r.time(p.a) - AHEAD + 0.4)) / 0.5);
    if (a <= 0.01) return;
    const c = colors[(r.color ?? first + n) % colors.length];
    // The ball rolls on it: it lies under the ball's way, and outside of it in a bend.
    const at = (k: number, z: number, more = 0): [number, number] => {
      const q = r.at(k);
      const off = l.r + 0.035 + more;
      return eye.px(q.x + p.side * q.hy * off, q.y - p.side * q.hx * off, z);
    };
    const [top, low] = [at(p.a, 0)[1], at(p.b, 0)[1]];
    if (low < -u * 1.5 || top > eye.H + u * 1.5) return;
    const long = (p.b - p.a) * r.length;
    const rungs = Math.max(2, Math.round(long / 0.3));
    const dots = Math.max(6, Math.round(long / 0.12));
    const line = (z: number, more = 0, dx = 0, dy = 0) => {
      const pts: number[] = [];
      for (let i = 0; i <= dots; i++) {
        const [x, y] = at(lerp(p.a, p.b, i / dots), z, more);
        pts.push(x + dx, y + dy);
      }
      return pts;
    };
    // How much light there is at a place: bright under the ball, and it glows on behind it.
    const lit = (k: number) => {
      const gone = (here - k) * r.length;
      return gone >= 0 ? 0.2 + 0.8 * Math.exp(-gone / 1.1) : Math.exp(gone / 0.22) * 0.9;
    };
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    // Shadow.
    const d = -WALL;
    trace(ctx, line(WALL, 0, SHADE[0] * d * u * 0.9, -SHADE[1] * d * u * 0.9));
    for (const w of [0.5, 0.34, 0.18]) {
      ctx.lineWidth = u * w;
      ctx.strokeStyle = css(BLACK, 0.12 * a);
      ctx.stroke();
    }
    for (let i = 0; i <= rungs; i += 2) {
      const k = lerp(p.a, p.b, i / rungs);
      const q = r.at(k);
      const off = l.r + 0.035;
      pin(ctx, at(k, -0.3), eye.px(q.x + p.side * q.hy * off, q.y - p.side * q.hx * off + 0.12, WALL), u, c, a);
    }
    const bar = (z: number) => {
      trace(ctx, line(z));
      ctx.lineWidth = u * 0.085;
      ctx.strokeStyle = css(mix(STEEL, BLACK, 0.7), a);
      ctx.stroke();
      ctx.lineWidth = u * 0.05;
      ctx.strokeStyle = css(mix(STEEL, c, 0.3), a);
      ctx.stroke();
    };
    bar(-0.3);
    for (let i = 0; i <= rungs; i++) {
      const k = lerp(p.a, p.b, i / rungs);
      const v = lit(k);
      trace(ctx, [...at(k, -0.3), ...at(k, 0.3)]);
      ctx.lineWidth = u * 0.06;
      ctx.strokeStyle = css(mix(mix(STEEL, BLACK, 0.45), mix(c, WHITE, 0.4), v), a);
      ctx.stroke();
      if (v < 0.04) continue;
      ctx.globalCompositeOperation = "lighter";
      const [x, y] = at(k, 0);
      glow(ctx, x, y, u * 0.55, u * 0.42, c, 0.42 * v * a * (0.7 + 0.6 * level));
      ctx.globalCompositeOperation = "source-over";
    }
    bar(0.3);
    // The bars light up with the rungs.
    ctx.globalCompositeOperation = "lighter";
    for (const z of [-0.3, 0.3]) {
      const pts = line(z);
      for (let i = 0; i < dots; i++) {
        const v = lit(lerp(p.a, p.b, (i + 0.5) / dots));
        if (v < 0.05) continue;
        trace(ctx, pts.slice(i * 2, i * 2 + 4));
        ctx.lineWidth = u * 0.05;
        ctx.strokeStyle = css(mix(c, WHITE, 0.35 * v), v * a * 0.9);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  });
}

/** The light the ball leaves behind: down to its last landing, and off from it again. */
function trails(ctx: Ctx, eye: Eye, l: StepsLayout, t: number, look: BeatStepsLook, a: Rgb, b: Rgb, who: 0 | 1 = 0) {
  const time = 0.34 * clamp(look.trail, 0, 1.5);
  if (time < 0.02) return;
  const i = l.legs2 ? lastStepOf(l, t, who) : lastStepAt(l, t);
  const beats = l.ending?.beats ?? [];
  let hit = i >= 0 ? l.steps[i].at : -99;
  // In a fast run only the last two jumps: more would be a tangle.
  const j = l.legs2 && i > 0 ? lastStepOf(l, l.steps[i].at - 1e-4, who) : i - 1;
  let older = j >= 0 ? l.steps[j].at : -99;
  for (const x of beats) if (x.at <= t && !x.air) [hit, older] = [x.at, hit];
  const ribbon = (from: number, to: number, alpha: number) => {
    if (to - from < 0.012 || alpha < 0.02) return;
    const n = Math.max(4, Math.round((to - from) / 0.016));
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= n; k++) {
      const p = ballAt(l, lerp(from, to, k / n), who);
      if (!p) return;
      const [x, y] = eye.px(p.x, p.y, 0.1);
      pts.push({ x, y });
    }
    const [p0, p1] = [pts[0], pts[pts.length - 1]];
    if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 3) return;
    const R = l.r * eye.unit;
    for (const wide of [1.04, 0.92, 0.8, 0.68, 0.56, 0.44, 0.32, 0.2]) {
      const al = 0.1;
      const side = (sign: number) =>
        pts.map((p, k) => {
          const q = pts[Math.min(pts.length - 1, k + 1)];
          const o = pts[Math.max(0, k - 1)];
          const d = Math.hypot(q.x - o.x, q.y - o.y) || 1;
          const w = R * wide * Math.pow(k / (pts.length - 1), 0.85) * sign;
          return [p.x - ((q.y - o.y) / d) * w, p.y + ((q.x - o.x) / d) * w] as [number, number];
        });
      quad(ctx, [...side(1), ...side(-1).reverse()]);
      const g = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      g.addColorStop(0, css(mix(a, b, 0.5), 0));
      g.addColorStop(0.5, css(mix(a, b, 0.7), al * alpha * 0.45));
      g.addColorStop(1, css(mix(b, WHITE, 0.25), al * alpha));
      ctx.fillStyle = g;
      ctx.fill();
    }
  };
  const bright = 0.75 + 0.35 * look.ballGlow;
  const since = t - hit;
  if (since >= time) return ribbon(Math.max(l.start, t - time), t, bright);
  ribbon(hit, t, bright * clamp(since / 0.12, 0, 1));
  ribbon(Math.max(l.start, t - time, older), hit, bright * Math.pow(1 - since / time, 1.5));
}

function drawBall(target: Surface, scene: StepsScene, look: BeatStepsLook & object, clip: Clip, t: number, env: RenderEnv, eye: Eye, ball: NonNullable<ReturnType<typeof ballAt>>, size: number, level: number, colors: Rgb[], cur: number, seed: number, who: 0 | 1 = 0) {
  const { ctx } = target;
  const l = scene.layout;
  const [x, y] = eye.px(ball.x, ball.y, 0.1);
  const R = l.r * eye.scale(ball.x, ball.y, 0.1) * size;
  if (R < 1 || y < -R * 4 || y > eye.H + R * 4) return;
  const [, B, C] = look.ballColors.map(rgb);
  const hot = ball.since < 1 ? Math.exp(-ball.since * 6) * (0.4 + 0.6 * ball.p) : 0;
  const g = clamp(look.ballGlow, 0, 1.5);
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, R * (2.5 + 1.3 * hot + 0.4 * level), R * (2.5 + 1.3 * hot + 0.4 * level), B, g * (0.3 + 0.35 * hot + 0.1 * level));
  if (look.ball === "fire") {
    // Embers rise off it all the time.
    const rate = 54;
    const last = Math.floor(t * rate);
    for (let k = last - 40; k <= last; k++) {
      const born = k / rate;
      const life = 0.35 + 0.4 * rnd(seed, 41, k);
      const q = (t - born) / life;
      if (k < 0 || q < 0 || q >= 1) continue;
      const from = ballAt(l, Math.max(l.start, born), who);
      if (!from) continue;
      const dir = rnd(seed, 42, k) * TAU;
      const [ex, ey] = eye.px(from.x + Math.cos(dir) * l.r * 0.8 + 0.12 * Math.sin(born * 9 + q * 5), from.y + Math.sin(dir) * l.r * 0.8 + 1.1 * q);
      const w = eye.unit * (0.02 + 0.05 * rnd(seed, 43, k)) * (1 - q);
      glow(ctx, ex, ey, w * 3.2, w * 3.2, mix(C, B, q), 0.9 * (1 - q) * g);
    }
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.save();
  // It flattens on the step and stretches a little when it is fast.
  const soft = SOFT[look.ball];
  const flat = ball.since < 0.15 ? soft * (0.5 + 0.5 * ball.p) * Math.sin((1 - ball.since / 0.15) * Math.PI * 0.5) : 0;
  const speed = Math.hypot(ball.vx, ball.vy);
  const long = flat || ball.rail ? 0 : clamp((speed - 4) / 90, 0, 0.09);
  ctx.translate(x, y + R * flat);
  if (flat) ctx.scale(1 + flat * 0.55, 1 - flat);
  else if (long) {
    const a = Math.atan2(-ball.vy, ball.vx);
    ctx.rotate(a);
    ctx.scale(1 + long, 1 - long * 0.7);
    ctx.rotate(-a);
  }
  const step = cur >= 0 ? l.steps[cur] : null;
  const light = { color: step ? colors[step.color % colors.length] : B, amount: clamp(hot * 1.2, 0, 1), level };
  const roll = ball.x / l.r;
  const tumble = 0.6 + t * 1.5;
  if (look.ball === "ice") drawIce(ctx, 0, 0, R, look, roll, tumble * 0.7, light);
  else if (look.ball === "photo") {
    const asset = look.photo ? env.assets[look.photo] : undefined;
    const pic = asset ? env.getFrame(clip, asset, 0) : null;
    // A coin that swings from side to side.
    const swing = Math.cos(Math.sin(t * 1.9 + who) * 0.6);
    ctx.rotate(Math.sin(t * 1.3 + who) * 0.12);
    ctx.scale(swing, 1);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.96, 0, TAU);
    ctx.clip();
    const base = ctx.createLinearGradient(-R, -R, R, R);
    base.addColorStop(0, look.ballColors[0]);
    base.addColorStop(1, look.ballColors[1]);
    ctx.fillStyle = base;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    if (pic) {
      const k = (R * 1.94) / Math.min(pic.width, pic.height);
      ctx.drawImage(pic.image, (-pic.width * k) / 2, (-pic.height * k) / 2, pic.width * k, pic.height * k);
    }
    const shine = ctx.createLinearGradient(-R, -R, R * 0.4, R);
    shine.addColorStop(0, "rgba(255,255,255,0.4)");
    shine.addColorStop(0.36, "rgba(255,255,255,0.06)");
    shine.addColorStop(0.37, "rgba(255,255,255,0)");
    ctx.fillStyle = shine;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.95, 0, TAU);
    ctx.lineWidth = R * 0.14;
    ctx.strokeStyle = css(mix(B, BLACK, 0.25));
    ctx.stroke();
    ctx.lineWidth = R * 0.07;
    ctx.strokeStyle = css(mix(B, WHITE, 0.45 + 0.4 * hot));
    ctx.stroke();
  } else {
    // Painted once at a size that is a multiple of 16: the same tables are used again and again.
    const d = clamp(Math.ceil((R * 2) / 16) * 16, 32, env.quality === "export" ? 288 : 176);
    const s = sideSurface(env.pool, env.factory, d, d);
    paintBall(s, d, look, roll, tumble, t, light);
    ctx.drawImage(s.canvas, 0, 0, d, d, (-R * d) / (d - 2), (-R * d) / (d - 2), (R * 2 * d) / (d - 2), (R * 2 * d) / (d - 2));
  }
  ctx.restore();
}

/** All the steps fly together into the shape, which then lights up on every beat. */
function endingBlocks(e: Ending, colors: Rgb[], t: number, closing: number, seed: number, first = { h: 0.24, d: 1 }): Block[] {
  const fly = (e.done - e.from) * 0.5;
  const beat = (k: number) => {
    let v = 0;
    for (const b of e.beats) {
      const since = t - b.at - k * 0.1;
      if (since >= 0 && since < 2) v = Math.max(v, (0.5 + 0.5 * b.p) * Math.exp(-since * 3.6));
    }
    return v;
  };
  // Three colours from the top to the bottom.
  const n = Math.min(3, colors.length);
  const shade = (k: number): Rgb => {
    if (n < 2) return colors[0];
    const q = clamp(k, 0, 1) * (n - 1);
    const i = Math.min(n - 2, Math.floor(q));
    return mix(colors[i], colors[i + 1], q - i);
  };
  return e.pieces.map((p, i) => {
    const k = smooth((t - p.go) / fly);
    const side = Math.sin(k * Math.PI) * (rnd(seed, 81, i) - 0.5) * 2.6;
    const c = mix(colors[p.color % colors.length], p.own ? colors[p.color % colors.length] : shade(p.k), k);
    // It comes to its place with a flash.
    const land = t - p.go - fly;
    const lit = clamp((p.own ? 0.5 : 0.3) * k + (land >= 0 ? 0.6 * Math.exp(-land * 4) : 0) + 0.75 * beat(p.k), 0, 1);
    return { x: lerp(p.sx, p.x, k) + side, y: lerp(p.sy, p.y, k) + Math.sin(k * Math.PI) * 0.5, len: lerp(p.slen, p.len, k), h: lerp(first.h, p.h, k), d: lerp(first.d, 0.42, Math.min(1, k * 1.6)), c, lit, a: closing, since: -1, seed: seed + i };
  });
}
