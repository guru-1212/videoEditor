/**
 * Draws "Beat Glow": the picture so far goes dark, a light hangs behind the person, lights up the
 * wall and touches the edges of the body, and comes on with the beat (beat-glow.ts says how much).
 * Order: dark wall, wall lit by the light, the light itself, the person over it, the light on the
 * person's edges. Without a person (or the person finder) the light only colours the picture.
 */
import { renderBacklight } from "./back-light-draw";
import { glowAt, glowScene } from "./beat-glow";
import { drawSurface, resetCtx, sideSurface, vignette, type Ctx, type Surface } from "./canvas";
import type { RenderEnv } from "./compositor";
import { cloudTile, lightEnvelope } from "./lights";
import type { Clip, GlowLight } from "./types";

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
/** Light adds up in real brightness, screens show its 2.2th root. */
const gamma = (v: number) => Math.pow(clamp(v, 0, 1), 1 / 2.2);

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Colour a turned towards colour b (or white). */
export function mixHex(a: string, b: string, k: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((c, i) => Math.round(lerp(c, y[i], clamp(k, 0, 1))).toString(16).padStart(2, "0")).join("")}`;
}

interface Place {
  /** Middle of the light and its radius, in px of the surface drawn on. */
  x: number;
  y: number;
  r: number;
}

/** The lines of a light, ready to be stroked. Nothing for lights without lines. */
function trace(c: Ctx, kind: GlowLight, p: Place, W: number, H: number): number {
  c.beginPath();
  if (kind === "ring") {
    c.arc(p.x, p.y, p.r, 0, TAU);
    return W * 0.0165;
  }
  if (kind === "tubes") {
    for (const side of [-1, 1])
      for (const [dx, up, down] of [[0.98, 1.05, 1.3], [1.26, 0.75, 0.95]]) {
        const x = p.x + side * p.r * dx;
        c.moveTo(x, p.y - p.r * up);
        c.lineTo(x, p.y + p.r * down);
      }
    return W * 0.0145;
  }
  if (kind === "hex") {
    const s = p.r * 0.42;
    const w = Math.sqrt(3) * s;
    // Three sides of each cell: together every side is drawn once.
    for (let j = Math.floor(-p.y / (1.5 * s)) - 1; p.y + j * 1.5 * s < H + s; j++)
      for (let i = Math.floor(-p.x / w) - 1; p.x + i * w < W + w; i++) {
        const cx = p.x + i * w + (j & 1 ? w / 2 : 0);
        const cy = p.y + j * 1.5 * s;
        c.moveTo(cx, cy - s);
        c.lineTo(cx + w / 2, cy - s / 2);
        c.lineTo(cx + w / 2, cy + s / 2);
        c.lineTo(cx, cy + s);
      }
    return W * 0.0095;
  }
  return 0;
}

const hasLines = (k: GlowLight) => k === "ring" || k === "tubes" || k === "hex";

/** The light as it shines, in its colour on nothing. `a`: 0..1. */
function shine(c: Ctx, kind: GlowLight, p: Place, W: number, H: number, color: string, a: number, t: number, env: RenderEnv, mask: Surface | null) {
  if (a <= 0.003) return;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = clamp(a, 0, 1);
  if (hasLines(kind)) {
    const w = trace(c, kind, p, W, H);
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, w * 1.5);
    c.lineCap = "round";
    c.stroke();
  } else if (kind === "beams") {
    for (const [at, lean] of [[-1.15, 0.62], [-0.4, 0.24], [0.4, -0.24], [1.15, -0.62]]) {
      const x = p.x + at * p.r;
      const len = H * 1.05;
      const g = c.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, color);
      g.addColorStop(0.45, mixHex(color, "#000000", 0.55));
      g.addColorStop(1, "#000000");
      c.fillStyle = g;
      // From wide and faint to narrow and bright: soft sides without a blur.
      for (const [k, f] of [[1, 0.2], [0.7, 0.22], [0.4, 0.26]]) {
        c.globalAlpha = clamp(a * f, 0, 1);
        const [n, m] = [W * 0.02 * k, W * 0.17 * k];
        c.beginPath();
        c.moveTo(x - n, -2);
        c.lineTo(x + n, -2);
        c.lineTo(x + lean * p.r * 1.6 + m, len);
        c.lineTo(x + lean * p.r * 1.6 - m, len);
        c.fill();
      }
    }
  } else if (kind === "outline") {
    if (mask) {
      const s = sideSurface(env.pool, env.factory, Math.round(W), Math.round(H));
      s.ctx.filter = `blur(${Math.max(0.8, W * 0.009).toFixed(2)}px)`;
      s.ctx.drawImage(mask.canvas, 0, 0, s.width, s.height);
      s.ctx.filter = "none";
      s.ctx.globalCompositeOperation = "source-in";
      s.ctx.fillStyle = color;
      s.ctx.fillRect(0, 0, s.width, s.height);
      c.drawImage(s.canvas, 0, 0);
      c.drawImage(s.canvas, 0, 0);
    }
  } else {
    const smoke = kind === "smoke";
    const r = p.r * (smoke ? 2.1 : 1.5);
    const s = sideSurface(env.pool, env.factory, Math.round(W), Math.round(H));
    const g = s.ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, color);
    g.addColorStop(0.4, mixHex(color, "#000000", 0.45));
    g.addColorStop(0.75, mixHex(color, "#000000", 0.86));
    g.addColorStop(1, "#000000");
    s.ctx.fillStyle = g;
    s.ctx.fillRect(0, 0, s.width, s.height);
    if (smoke) {
      const tile = cloudTile(env.factory);
      const T = Math.max(W, H) * 0.62;
      const m = sideSurface(env.pool, env.factory, Math.round(W), Math.round(H));
      for (const [k, sp, al] of [[1, 0.045, 1], [1.7, 0.026, 0.5]]) {
        const S = T * k;
        const oy = -((t * sp * S) % S);
        const ox = -((t * sp * 0.3 * S + S * 0.3 * k) % S);
        m.ctx.globalAlpha = al;
        for (let x = ox; x < W; x += S) for (let y = oy; y < H; y += S) m.ctx.drawImage(tile.canvas, x, y, S + 1, S + 1);
      }
      m.ctx.globalAlpha = 1;
      s.ctx.globalCompositeOperation = "multiply";
      s.ctx.filter = "contrast(2.2) brightness(1.15)";
      s.ctx.drawImage(m.canvas, 0, 0);
      s.ctx.filter = "none";
    }
    c.drawImage(s.canvas, 0, 0);
  }
  c.restore();
}

/** Draw one "beatGlow" layer over the picture so far. `at`: where the person is, 0..1 of the frame. `mask`: the people in it. */
export function renderGlow(target: Surface, clip: Clip, t: number, env: RenderEnv, clips: Clip[], mask: Surface | null, at: { x: number; y: number; gain?: number }) {
  const look = clip.fx?.glow;
  if (look?.back && !clip.fx!.off) return renderBacklight(target, clip, t, env, clips, look.back.cut ? mask : null, at);
  const on = lightEnvelope(clip, t - clip.start);
  if (!look || clip.fx!.off || on <= 0.003) return;
  const { ctx, width: W, height: H } = target;
  const now = glowAt(glowScene(clip, clips), t);
  const d = now.drop;

  // Every light that is on, its colour and how much (0..1).
  const lights: { kind: GlowLight; color: string; a: number }[] = [];
  const put = (kind: GlowLight, color: string, a: number) => {
    const same = lights.find((l) => l.kind === kind);
    if (!same) lights.push({ kind, color, a });
    else if (a > same.a) Object.assign(same, { color, a });
  };
  const beat = Math.max(now.light, now.clap * 0.8);
  put(look.light, mixHex(look.color, look.dropColor, d), now.light);
  if (look.clap !== "none") put(look.clap, mixHex(look.clapColor, mixHex(look.dropColor, "#ffb02e", 0.35), d), now.clap * 0.92);
  else lights[0].a = Math.max(lights[0].a, now.clap * 0.6);
  if (d > 0) {
    put("smoke", mixHex(look.dropColor, "#ff8a1e", 0.3), d * (0.28 + 0.4 * beat));
    if (mask) put("outline", mixHex(look.dropColor, "#ffffff", 0.12), d * (0.1 + 0.6 * beat));
  }

  const place = (w: number, h: number): Place => ({ x: (at.x + look.x) * w, y: (at.y + look.y) * h, r: Math.min(w, h * 0.7) * 0.37 * look.size });
  const orig = env.pool.acquire();
  orig.ctx.drawImage(target.canvas, 0, 0);

  // Small: all lights together, and how they fill the room.
  const [w, h] = [Math.max(8, Math.round(W / 4)), Math.max(8, Math.round(H / 4))];
  const [w8, h8] = [Math.max(6, Math.round(W / 10)), Math.max(6, Math.round(H / 10))];
  const small = sideSurface(env.pool, env.factory, w, h);
  small.ctx.fillStyle = "#000";
  small.ctx.fillRect(0, 0, w, h);
  let smallMask: Surface | null = null;
  if (mask) {
    smallMask = sideSurface(env.pool, env.factory, w, h);
    smallMask.ctx.drawImage(mask.canvas, 0, 0, w, h);
  }
  for (const l of lights) shine(small.ctx, l.kind, place(w, h), w, h, l.color, l.a, t, env, smallMask);
  const room = sideSurface(env.pool, env.factory, w8, h8);
  room.ctx.fillStyle = "#000";
  room.ctx.fillRect(0, 0, w8, h8);
  room.ctx.globalCompositeOperation = "lighter";
  for (const [r, n] of [[0.05, 1], [0.17, 2]]) {
    room.ctx.filter = `blur(${(r * w8).toFixed(2)}px)`;
    // The far light is thin: it is added more than once.
    for (let i = 0; i < n; i++) room.ctx.drawImage(small.canvas, 0, 0, w8, h8);
  }
  room.ctx.filter = "none";

  const dark = clamp(look.dark + now.pause * 0.22, 0, 1);
  const wall = gamma(0.34 * (1 - dark) ** 2 + 0.014) * (1 - 0.35 * now.pause);
  const body = gamma((1 - 0.62 * dark) * (1 - 0.72 * smooth(0.8, 1, dark))) * (1 - 0.3 * now.pause);
  const grey = look.mono ? "grayscale(1) " : "";
  const power = clamp(look.power, 0, 1.5);

  const out = env.pool.acquire();
  const o = out.ctx;
  // 1) The dark wall.
  o.filter = `${grey}saturate(0.45) brightness(${(wall * 1.05).toFixed(3)}) contrast(1.05)`;
  o.drawImage(orig.canvas, 0, 0);
  o.filter = "none";
  vignette(o, W, H, 0.55 + 0.25 * dark);

  // 2) What the light falls on: the picture times the light, for the wall and (fainter) the body.
  const lit = env.pool.acquire();
  lit.ctx.filter = "grayscale(0.7) brightness(1.7) contrast(1.05)";
  lit.ctx.drawImage(orig.canvas, 0, 0);
  lit.ctx.filter = "none";
  lit.ctx.globalCompositeOperation = "multiply";
  lit.ctx.imageSmoothingEnabled = true;
  lit.ctx.drawImage(room.canvas, 0, 0, W, H);
  lit.ctx.globalCompositeOperation = "source-over";
  o.globalCompositeOperation = "lighter";
  o.globalAlpha = clamp(power * 0.9, 0, 1);
  o.drawImage(lit.canvas, 0, 0);
  // 3) The air between: a haze in the light's colour, and the glow close to the light.
  o.globalAlpha = clamp(power * 0.3, 0, 1);
  o.drawImage(room.canvas, 0, 0, W, H);
  // Nobody found: only the haze, or a blurred ring would lie on top of what is in the picture.
  if (mask) {
    o.globalAlpha = clamp(power * 0.75, 0, 1);
    o.filter = `blur(${(W * 0.012).toFixed(1)}px)`;
    o.drawImage(small.canvas, 0, 0, W, H);
    o.filter = "none";
  }
  // 4) The light itself, sharp, with a white-hot middle. Only behind someone: over a body it would be a sticker.
  for (const l of lights) {
    if (!hasLines(l.kind) || !mask) continue;
    const width = trace(o, l.kind, place(W, H), W, H);
    o.lineCap = "round";
    const far = l.kind === "hex" ? 0.75 : 1;
    for (const [k, color, a] of [[1, l.color, l.a], [0.62, mixHex(l.color, "#ffffff", 0.75), l.a * l.a]] as const) {
      o.globalAlpha = clamp(a * power * far, 0, 1);
      o.strokeStyle = color;
      o.lineWidth = width * k;
      o.stroke();
    }
  }
  resetCtx(o);

  if (mask && smallMask) {
    // 5) The person over it all.
    const person = env.pool.acquire();
    person.ctx.filter = `${grey}brightness(${body.toFixed(3)}) contrast(1.12) saturate(0.85)`;
    person.ctx.drawImage(orig.canvas, 0, 0);
    person.ctx.filter = "none";
    // Their share of the light.
    person.ctx.globalCompositeOperation = "lighter";
    person.ctx.globalAlpha = clamp(power * 0.22, 0, 1);
    person.ctx.drawImage(lit.canvas, 0, 0);
    person.ctx.globalAlpha = 1;
    person.ctx.globalCompositeOperation = "destination-in";
    person.ctx.drawImage(mask.canvas, 0, 0);
    // 6) The light wraps round the edges: strong where the body ends, gone further in.
    const edge = env.pool.acquire();
    const soft = sideSurface(env.pool, env.factory, w, h);
    soft.ctx.filter = `blur(${(w * 0.02).toFixed(2)}px)`;
    soft.ctx.drawImage(smallMask.canvas, 0, 0);
    soft.ctx.filter = "none";
    edge.ctx.drawImage(lit.canvas, 0, 0);
    edge.ctx.globalCompositeOperation = "lighter";
    edge.ctx.globalAlpha = 0.35;
    edge.ctx.drawImage(room.canvas, 0, 0, W, H);
    edge.ctx.globalAlpha = 1;
    edge.ctx.globalCompositeOperation = "destination-in";
    edge.ctx.drawImage(mask.canvas, 0, 0);
    edge.ctx.globalCompositeOperation = "destination-out";
    edge.ctx.drawImage(soft.canvas, 0, 0, W, H);
    edge.ctx.drawImage(soft.canvas, 0, 0, W, H);
    o.drawImage(person.canvas, 0, 0);
    o.globalCompositeOperation = "lighter";
    for (let i = 0; i < 3; i++) {
      o.globalAlpha = clamp(power * 0.9, 0, 1);
      o.drawImage(edge.canvas, 0, 0);
    }
    resetCtx(o);
  }
  if (env.noise) {
    // A touch of grain: large dark areas would show steps after Instagram's compression.
    const pat = o.createPattern(env.noise.canvas, "repeat");
    if (pat) {
      const f = Math.floor(t * 30 + 1e-6);
      const [dx, dy] = [(f * 37) % 128, (f * 71) % 128];
      o.globalCompositeOperation = "lighter";
      o.globalAlpha = 0.022;
      o.translate(-dx, -dy);
      o.fillStyle = pat;
      o.fillRect(0, 0, W + 128, H + 128);
      resetCtx(o);
    }
  }
  resetCtx(ctx);
  drawSurface(ctx, out, { alpha: on, scale: 1 + (now.zoom - 1) * on });
}
