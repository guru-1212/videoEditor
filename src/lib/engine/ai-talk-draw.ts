/**
 * Draws the "AI Talk" ball over the picture: it grows with the voice, lightning runs inside it and
 * sparks fly out towards the AI who talks, whose side glows while the other goes dim.
 *
 * Everything follows from the time alone (each spark is worked out from the moment it was born), so
 * a frame looks the same in the preview, after a jump and in the export. No blur filters: soft
 * light is drawn with gradients, which every phone does fast.
 */
import { talkSeed, talkSound } from "./ai-talk";
import { resetCtx, sideSurface, type Ctx, type Surface } from "./canvas";
import type { RenderEnv } from "./compositor";
import { lightEnvelope } from "./lights";
import { transformAt } from "./keyframes";
import { TRACK_IDS } from "./project";
import { placeMatrix, sourceToFrame } from "./tracking";
import type { AiSide, Clip } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const TAU = Math.PI * 2;

type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255];
function rgb(hex: string): Rgb {
  const v = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const css = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${clamp(a, 0, 1).toFixed(3)})`;

/** A repeatable random number 0..1 from whole numbers. */
function rnd(seed: number, a: number, b = 0): number {
  let t = (seed ^ Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x7f4a, 0xc2b2ae35)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A round soft light. */
function glow(ctx: Ctx, x: number, y: number, r: number, c: Rgb, a: number) {
  if (a <= 0.004 || r < 1) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(c, a));
  g.addColorStop(0.25, css(c, a * 0.6));
  g.addColorStop(0.55, css(c, a * 0.2));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** A jagged line from one point to another, with a soft edge and a bright middle. */
function bolt(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, c: Rgb, width: number, a: number, rand: (i: number) => number) {
  let pts = [x0, y0, x1, y1];
  let n = 0;
  for (let k = 0; k < 4; k++) {
    const next = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) {
      const [ax, ay, bx, by] = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1]];
      const o = (rand(n++) - 0.5) * 0.55;
      next.push((ax + bx) / 2 - (by - ay) * o, (ay + by) / 2 + (bx - ax) * o, bx, by);
    }
    pts = next;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  for (const [w, al, col] of [
    [width * 5, 0.14, c],
    [width * 2.2, 0.5, c],
    [width * 0.8, 1, mix(c, WHITE, 0.4)],
  ] as const) {
    ctx.lineWidth = w;
    ctx.strokeStyle = css(col, al * a);
    ctx.stroke();
  }
}

/** Sparks born per second while someone talks loudly, and how long each lives at most. */
const SPARK_RATE = 170;
const SPARK_LIFE = 0.85;

/** Where the ball is and how big: it lies on the picture, so a picture that was moved, zoomed or cropped takes it along. */
export function ballPlace(clip: Clip, t: number, clips: Clip[], assets: RenderEnv["assets"], W: number, H: number): { x: number; y: number; size: number } {
  const { x, y, size, picture } = clip.fx!.talk!;
  const on = picture ? clips.find((c) => c.assetId === picture && c.trackId === TRACK_IDS.main && t >= c.start - 1e-3 && t < c.start + c.duration + 1e-3) : undefined;
  const a = picture ? assets[picture] : undefined;
  if (!on || !a?.width || !a.height) return { x, y, size };
  const tr = transformAt(on, t - on.start);
  const at = sourceToFrame(on.fit, tr, W, H, a.width, a.height, x, y);
  const { m } = placeMatrix(on.fit, tr, W, H, a.width, a.height);
  const zoom = (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * Math.min(a.width, a.height)) / Math.min(W, H);
  return { x: at.x + 0.5, y: at.y + 0.5, size: size * zoom };
}

/** Draw the talk layer of `clip` at timeline time t. `clips`: the whole timeline (its recordings are what the ball follows). */
export function renderTalk(target: Surface, clip: Clip, t: number, env: RenderEnv, clips: Clip[]) {
  const talk = clip.fx?.talk;
  if (!clip.fx || !talk) return;
  const { ctx, width: W, height: H } = target;
  const m = Math.min(W, H);
  const on = clamp((clip.fx.opacity ?? 1) * lightEnvelope(clip, t - clip.start), 0, 1);
  if (on <= 0.003) return;
  const power = clamp(clip.fx.intensity, 0, 1.5);
  const seed = talkSeed(clip);
  const sound = talkSound(talk.voices, clips);
  const now = sound.at(t);
  const talking = sound.talking(t);
  const level = Math.max(now.a, now.b);
  const [A, B, C] = [rgb(talk.colorA), rgb(talk.colorB), rgb(talk.colorBall)];
  const place = ballPlace(clip, t, clips, env.assets, W, H);
  const bx = place.x * W;
  const by = place.y * H;
  // Calm: small and slowly breathing. Loud: well over its size.
  const R = place.size * m * (0.72 + 0.03 * Math.sin(t * 1.7) + 0.42 * level * (0.4 + 0.6 * power));

  ctx.save();
  resetCtx(ctx);
  ctx.globalAlpha = on;

  /* The picture: its colours, and which side is lit. Both fade away above and below it, so the empty parts of the frame stay even. */
  const w = Math.max(8, Math.round(W / 4));
  const h = Math.max(8, Math.round(H / 4));
  const reach = Math.min(0.5, (0.6 * W) / H + 0.08);
  const SOFT = [[0, 0], [0.12, 0.12], [0.25, 0.5], [0.38, 0.92], [0.5, 1], [0.62, 0.92], [0.75, 0.5], [0.88, 0.12], [1, 0]];
  const over = (paint: (c: Ctx) => void, blend: GlobalCompositeOperation, far = reach, shape = SOFT) => {
    const s = sideSurface(env.pool, env.factory, w, h);
    paint(s.ctx);
    s.ctx.globalCompositeOperation = "destination-in";
    const v = s.ctx.createLinearGradient(0, (place.y - far) * h, 0, (place.y + far) * h);
    for (const [at, al] of shape) v.addColorStop(at, `rgba(0,0,0,${al})`);
    s.ctx.fillStyle = v;
    s.ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = blend;
    ctx.drawImage(s.canvas, 0, 0, w, h, 0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
  };
  const painted = (hex: string, i: number) => (talk.recolor && hex.toLowerCase() !== talk.own?.[i]?.toLowerCase() ? 1 : 0);
  const [pa, pb] = [painted(talk.colorA, 0), painted(talk.colorB, 1)];
  if (pa || pb)
    over((c) => {
      // From left to right one colour turns into the other.
      const g = c.createLinearGradient((place.x - 0.2) * w, 0, (place.x + 0.2) * w, 0);
      g.addColorStop(0, css(A, pa));
      g.addColorStop(0.5, css(mix(A, B, pa && pb ? 0.5 : pa ? 0 : 1), 0.5 * (pa + pb)));
      g.addColorStop(1, css(B, pb));
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      // Full colour over the picture, gone soon after it: two colours meeting in the empty dark would show as an edge.
    }, "color", Math.min(0.5, (0.42 * W) / H), [[0, 0], [0.08, 0.1], [0.17, 0.5], [0.26, 0.9], [0.34, 1], [0.66, 1], [0.74, 0.9], [0.83, 0.5], [0.92, 0.1], [1, 0]]);
  // The one who listens goes dark; with nobody talking both rest a little.
  const dark = (self: number, other: number) => (1 - self) * (0.22 + 0.46 * other);
  const [da, db] = [dark(talking.a, talking.b), dark(talking.b, talking.a)];
  if (da > 0.005 || db > 0.005)
    over((c) => {
      const g = c.createLinearGradient(0, 0, w, 0);
      const at = (v: number) => clamp(place.x + v, 0, 1);
      g.addColorStop(0, `rgba(2,6,14,${da.toFixed(3)})`);
      g.addColorStop(at(-0.17), `rgba(2,6,14,${da.toFixed(3)})`);
      g.addColorStop(at(0), "rgba(2,6,14,0)");
      g.addColorStop(at(0.17), `rgba(2,6,14,${db.toFixed(3)})`);
      g.addColorStop(1, `rgba(2,6,14,${db.toFixed(3)})`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }, "source-over");
  if (talk.cover) {
    const r = place.size * m * 1.75;
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, "rgba(4,12,24,1)");
    g.addColorStop(0.58, "rgba(4,12,24,0.97)");
    g.addColorStop(1, "rgba(4,12,24,0)");
    ctx.fillStyle = g;
    ctx.fillRect(bx - r, by - r, r * 2, r * 2);
  }

  /* From here on only light is added. */
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const reachX = Math.min(W * 0.36, m * 0.62);
  const sideLight = (side: AiSide, c: Rgb) => {
    const k = talking[side] * (0.65 + 0.35 * now[side]) * power;
    glow(ctx, bx + (side === "a" ? -1 : 1) * Math.min(reachX, W * 0.27 + m * 0.02), by, reachX, c, 0.34 * k);
  };
  sideLight("a", A);
  sideLight("b", B);

  const lead = clamp(talking.b - talking.a, -1, 1); // -1 = the left one talks, 1 = the right one
  const leadColor = mix(C, lead < 0 ? A : B, Math.abs(lead));
  glow(ctx, bx, by, R * (1.9 + 1.5 * level), leadColor, 0.14 + 0.24 * level * power);

  // Inside: coloured gas, lightning from the middle to the edge, and the bright middle.
  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by, R, 0, TAU);
  ctx.clip();
  glow(ctx, bx - R * 0.8, by, R * 1.1, A, 0.4 + 0.2 * level);
  glow(ctx, bx + R * 0.8, by, R * 1.1, B, 0.4 + 0.2 * level);
  const swirl = t * 0.9;
  glow(ctx, bx + Math.cos(swirl) * R * 0.35, by + Math.sin(swirl * 1.3) * R * 0.35, R * 0.9, C, 0.34 + 0.16 * level);
  // The lightning jumps to a new shape 12 times a second.
  const jump = Math.floor(t * 12);
  const bolts = Math.round(2 + 10 * level * (0.4 + 0.6 * power));
  for (let i = 0; i < bolts; i++) {
    const a = (i / bolts) * TAU + rnd(seed, jump, i) * 1.1 + t * 0.4;
    const c = mix(C, Math.cos(a) < 0 ? A : B, Math.abs(Math.cos(a)) * 0.5);
    bolt(ctx, bx, by, bx + Math.cos(a) * R, by + Math.sin(a) * R, c, m * 0.0016 * (0.8 + 1.1 * level), 0.45 + 0.55 * level, (n) => rnd(seed + 7, jump * 31 + i, n));
  }
  ctx.restore();
  glow(ctx, bx, by, R * (0.45 + 0.4 * level), C, 0.72);
  glow(ctx, bx, by, R * (0.12 + 0.13 * level), WHITE, 0.85);

  // The shell.
  const rim = ctx.createLinearGradient(bx - R, 0, bx + R, 0);
  rim.addColorStop(0, css(mix(A, WHITE, 0.15)));
  rim.addColorStop(0.5, css(mix(C, WHITE, 0.1)));
  rim.addColorStop(1, css(mix(B, WHITE, 0.15)));
  ctx.strokeStyle = rim;
  for (const [lw, al] of [
    [0.2, 0.1],
    [0.09, 0.28],
    [0.03, 0.95],
  ]) {
    ctx.globalAlpha = on * al * (0.6 + 0.4 * level);
    ctx.lineWidth = R * lw;
    ctx.beginPath();
    ctx.arc(bx, by, R, 0, TAU);
    ctx.stroke();
  }
  ctx.globalAlpha = on;

  // Loud: lightning leaves the ball towards the one who talks.
  const out = Math.max(0, level - 0.45) / 0.55;
  if (out > 0 && power > 0) {
    const n = Math.round(4 * out * power);
    for (let i = 0; i < n; i++) {
      const side = now.a >= now.b ? Math.PI : 0;
      const a = side + (rnd(seed + 3, jump, i) - 0.5) * 2.2;
      const far = R * (1.35 + 0.45 * rnd(seed + 4, jump, i));
      bolt(ctx, bx + Math.cos(a) * R, by + Math.sin(a) * R, bx + Math.cos(a) * far, by + Math.sin(a) * far, side ? A : B, m * 0.0016, 0.85, (k) => rnd(seed + 9, jump * 17 + i, k));
    }
  }

  // Sparks: each moment in the last second may have made one, more of them the louder it was then.
  const last = Math.floor(t * SPARK_RATE);
  for (let k = last - Math.ceil(SPARK_LIFE * SPARK_RATE); k <= last; k++) {
    if (k < 0) continue;
    const born = k / SPARK_RATE;
    const l = sound.at(born);
    const loud = Math.max(l.a, l.b);
    if (loud < 0.12 || rnd(seed + 11, k) > loud * loud * (0.25 + 0.9 * power)) continue;
    const life = SPARK_LIFE * (0.45 + 0.55 * rnd(seed + 12, k));
    const p = (t - born) / life;
    if (p < 0 || p >= 1) continue;
    const side = l.a >= l.b ? Math.PI : 0;
    // Most fly towards the AI who talks, some anywhere.
    const a = rnd(seed + 13, k) < 0.72 ? side + (rnd(seed + 14, k) - 0.5) * 2.6 : rnd(seed + 14, k) * TAU;
    const fly = place.size * m * (0.7 + 2.1 * rnd(seed + 15, k)) * (0.5 + 0.7 * loud);
    const at = (q: number) => {
      const d = place.size * m * 0.95 + fly * (1 - Math.pow(1 - q, 2.2));
      return [bx + Math.cos(a) * d, by + Math.sin(a) * d + m * 0.05 * q * q] as const;
    };
    const [x1, y1] = at(p);
    const [x0, y0] = at(Math.max(0, p - 0.13));
    const c = rnd(seed + 16, k) < 0.25 ? mix(C, WHITE, 0.5) : side ? A : B;
    const fade = Math.pow(1 - p, 1.4);
    const width = m * (0.0018 + 0.0034 * rnd(seed + 17, k)) * (0.5 + 0.5 * fade);
    ctx.strokeStyle = css(c, 0.25 * fade);
    ctx.lineWidth = width * 3.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = css(mix(c, WHITE, 0.45), fade);
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* The still picture                                                   */
/* ------------------------------------------------------------------ */

export interface PictureSource {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** Fade a surface's edges away; each side in fractions of its size (0 = keep). */
function softEdges(ctx: Ctx, w: number, h: number, sides: { left: number; right: number; top: number; bottom: number }) {
  ctx.globalCompositeOperation = "destination-in";
  const fade = (g: CanvasGradient, from: number, to: number) => {
    g.addColorStop(0, from ? "rgba(0,0,0,0)" : "#000");
    if (from) g.addColorStop(from, "#000");
    if (to) g.addColorStop(1 - to, "#000");
    g.addColorStop(1, to ? "rgba(0,0,0,0)" : "#000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  if (sides.left || sides.right) fade(ctx.createLinearGradient(0, 0, w, 0), sides.left, sides.right);
  if (sides.top || sides.bottom) fade(ctx.createLinearGradient(0, 0, 0, h), sides.top, sides.bottom);
  ctx.globalCompositeOperation = "source-over";
}

/**
 * Paint the reel's still picture on `target` from one picture (both AIs) or two (left and right).
 * What doesn't fill the frame blends into `background`. Returns where the ball belongs.
 */
export function framePicture(target: Surface, pictures: PictureSource[], background: string, layer: (w: number, h: number) => Surface): { x: number; y: number; size: number } {
  const { ctx, width: W, height: H } = target;
  const m = Math.min(W, H);
  const tall = W / H < 0.7;
  resetCtx(ctx);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  const y = tall ? 0.47 : W > H ? 0.55 : 0.56;

  if (pictures.length > 1) {
    // Two pictures: side by side, each filling its half, blended into each other.
    const bw = Math.round(W * 0.56);
    const bh = Math.round(Math.min(H * (tall ? 0.5 : 0.9), bw * (tall ? 1.35 : 1.1)));
    pictures.slice(0, 2).forEach((p, i) => {
      const s = layer(bw, bh);
      const k = Math.max(bw / p.width, bh / p.height);
      s.ctx.drawImage(p.image, (bw - p.width * k) / 2, (bh - p.height * k) / 2, p.width * k, p.height * k);
      softEdges(s.ctx, bw, bh, { left: i ? 0.3 : 0, right: i ? 0 : 0.3, top: 0.18, bottom: 0.18 });
      ctx.drawImage(s.canvas, i ? W - bw : 0, y * H - bh / 2);
    });
    return { x: 0.5, y, size: tall ? 0.12 : 0.13 };
  }

  const p = pictures[0];
  const ratio = p.width / p.height;
  if (Math.abs(ratio / (W / H) - 1) < 0.12) {
    // Already the reel's shape: it fills the frame.
    const k = Math.max(W / p.width, H / p.height);
    ctx.drawImage(p.image, (W - p.width * k) / 2, (H - p.height * k) / 2, p.width * k, p.height * k);
    return { x: 0.5, y: 0.5, size: 0.11 };
  }
  const wide = ratio > W / H;
  const w = Math.round(wide ? W : H * 0.94 * ratio);
  const h = Math.round(wide ? W / ratio : H * 0.94);
  const s = layer(w, h);
  s.ctx.drawImage(p.image, 0, 0, w, h);
  softEdges(s.ctx, w, h, wide ? { left: 0, right: 0, top: 0.24, bottom: 0.24 } : { left: 0.16, right: 0.16, top: 0.1, bottom: 0.04 });
  const cy = wide ? y : 0.53;
  ctx.drawImage(s.canvas, Math.round((W - w) / 2), Math.round(cy * H - h / 2));
  return { x: 0.5, y: cy, size: Math.round(((0.105 * w) / m) * 1000) / 1000 };
}

/** The average colour along the picture's edges, as "#rrggbb": what its empty surroundings should look like. */
export function edgeColor(p: PictureSource, small: Surface): string {
  const { ctx, width: w, height: h } = small;
  ctx.drawImage(p.image, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x && y && x < w - 1 && y < h - 1) continue;
      for (let c = 0; c < 3; c++) sum[c] += d[(y * w + x) * 4 + c];
      n++;
    }
  // A little darker than the edges: the picture's light stays in its middle.
  return `#${sum.map((v) => Math.round((v / n) * 0.75).toString(16).padStart(2, "0")).join("")}`;
}
