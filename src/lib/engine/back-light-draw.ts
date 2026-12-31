/**
 * Draws "Backlight" (back-light.ts): black; then the light and the smoke it shines through, with the
 * shadow the person throws towards the camera; then the person, seen only as far as the light
 * reaches, with a thin bright edge; dust and grain. Without a person the picture itself is shown in the light.
 */
import { backAt } from "./back-light";
import { glowScene } from "./beat-glow";
import { mixHex } from "./beat-glow-draw";
import { resetCtx, sideSurface, type Ctx, type Surface } from "./canvas";
import type { RenderEnv } from "./compositor";
import { cloudTile, lightEnvelope } from "./lights";
import type { Clip } from "./types";

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** A number 0..1 that is always the same for the same `n`. */
const rnd = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Fill the surface with rings of colour, a little taller than wide. */
function fillRound(c: Ctx, W: number, H: number, x: number, y: number, r: number, stops: [number, string][]) {
  const tall = 1.12;
  c.save();
  c.translate(x, y);
  c.scale(1, tall);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, Math.max(1, r));
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(-x, -y / tall, W, H / tall);
  c.restore();
}
const white = (a: number) => `rgba(255,255,255,${clamp(a, 0, 1).toFixed(3)})`;

/** `at`: where the person is (0..1 of the frame) and how much their picture has to be lifted to be as bright as any other. */
export function renderBacklight(target: Surface, clip: Clip, t: number, env: RenderEnv, clips: Clip[], mask: Surface | null, at: { x: number; y: number; gain?: number }) {
  const look = clip.fx!.glow!;
  const back = look.back!;
  const on = lightEnvelope(clip, t - clip.start);
  if (on <= 0.003) return;
  const { ctx, width: W, height: H } = target;
  const now = backAt(glowScene(clip, clips), look, t);
  const power = clamp(look.power, 0, 1.5);
  const color = mixHex(mixHex(look.color, look.clapColor, now.clap), look.dropColor, now.drop * 0.75);
  const edge = mixHex(mixHex(back.edge, mixHex(look.clapColor, "#000000", 0.5), now.clap), mixHex(look.dropColor, "#000000", 0.5), now.drop * 0.75);
  const room = clamp(back.room, 0, 1);

  const U = Math.min(W, H * 0.7);
  const [x, y] = [(at.x + look.x) * W, (at.y + look.y) * H];
  const push = 1 + 0.4 * back.punch * now.beat + 0.14 * now.drop;
  const R = U * 0.62 * look.size * push;

  const orig = env.pool.acquire();
  orig.ctx.drawImage(target.canvas, 0, 0);
  const out = env.pool.acquire();
  const o = out.ctx;
  o.fillStyle = "#000";
  o.fillRect(0, 0, W, H);

  // The light in the air, small: it is soft anyway.
  const [w, h] = [Math.max(8, Math.round(W / 4)), Math.max(8, Math.round(H / 4))];
  const k = w / W;
  const small = sideSurface(env.pool, env.factory, w, h);
  const s = small.ctx;
  s.fillStyle = "#000";
  s.fillRect(0, 0, w, h);
  const hot = mixHex(color, "#ffffff", 0.22 * now.light);
  fillRound(s, w, h, x * k, y * k, R * k, [[0, hot], [0.16, color], [0.36, mixHex(color, edge, 0.7)], [0.58, mixHex(edge, "#000000", 0.45)], [0.8, mixHex(edge, "#000000", 0.87)], [1, "#000000"]]);
  if (back.smoke > 0.01) {
    const tile = cloudTile(env.factory);
    const fog = sideSurface(env.pool, env.factory, w, h);
    const T = Math.max(w, h) * 0.7;
    for (const [n, speed, a] of [[1, 0.03, 1], [1.8, 0.018, 0.5]]) {
      const S = T * n;
      const oy = -((t * speed * S) % S);
      const ox = -((t * speed * 0.4 * S + S * 0.3 * n) % S);
      fog.ctx.globalAlpha = a;
      for (let i = ox; i < w; i += S) for (let j = oy; j < h; j += S) fog.ctx.drawImage(tile.canvas, i, j, S + 1, S + 1);
    }
    s.globalCompositeOperation = "multiply";
    s.globalAlpha = clamp(back.smoke, 0, 1);
    s.filter = "contrast(1.45) brightness(1.55)";
    s.drawImage(fog.canvas, 0, 0);
    resetCtx(s);
  }
  if (mask && back.rays > 0.01) {
    // The body stands in the light: its shadow runs through the air away from the light, paler as it goes.
    let ray = sideSurface(env.pool, env.factory, w, h);
    let next = sideSurface(env.pool, env.factory, w, h);
    ray.ctx.drawImage(mask.canvas, 0, 0, w, h);
    for (const f of [1.07, 1.14, 1.3, 1.65]) {
      const n = next.ctx;
      resetCtx(n);
      n.clearRect(0, 0, w, h);
      n.globalAlpha = 0.5;
      n.drawImage(ray.canvas, 0, 0);
      n.globalCompositeOperation = "lighter";
      n.setTransform(f, 0, 0, f, x * k * (1 - f), y * k * (1 - f));
      n.drawImage(ray.canvas, 0, 0);
      [ray, next] = [next, ray];
    }
    resetCtx(ray.ctx);
    const dark = sideSurface(env.pool, env.factory, w, h);
    dark.ctx.filter = `blur(${(w * 0.012).toFixed(2)}px)`;
    dark.ctx.drawImage(ray.canvas, 0, 0);
    dark.ctx.filter = "none";
    dark.ctx.globalCompositeOperation = "source-in";
    dark.ctx.fillStyle = "#000";
    dark.ctx.fillRect(0, 0, w, h);
    s.globalAlpha = clamp(back.rays, 0, 1);
    s.drawImage(dark.canvas, 0, 0);
    resetCtx(s);
  }

  // Close to the lamp the air is brightest, whatever smoke or shadow is there: that is what makes it glow.
  const core = sideSurface(env.pool, env.factory, w, h);
  fillRound(core.ctx, w, h, x * k, y * k, R * 0.62 * k, [[0, hot], [0.3, mixHex(color, edge, 0.35)], [0.62, mixHex(edge, "#000000", 0.45)], [1, "#000000"]]);
  s.globalCompositeOperation = "lighter";
  s.globalAlpha = 0.62;
  s.drawImage(core.canvas, 0, 0);
  resetCtx(s);

  // The room, as far as the light falls on it (off = the light hangs in the dark).
  const seen = now.light * power;
  const add = (from: Surface, a: number) => {
    o.globalCompositeOperation = "lighter";
    for (let left = a; left > 0.004; left -= 1) {
      o.globalAlpha = Math.min(1, left);
      o.drawImage(from.canvas, 0, 0, W, H);
    }
    resetCtx(o);
  };
  if (room > 0.01 && mask) {
    const wall = env.pool.acquire();
    wall.ctx.filter = `grayscale(0.75) brightness(${(1.5 * clamp(at.gain ?? 1, 0.7, 1.5)).toFixed(3)}) contrast(1.15)`;
    wall.ctx.drawImage(orig.canvas, 0, 0);
    wall.ctx.filter = "none";
    wall.ctx.globalCompositeOperation = "multiply";
    wall.ctx.drawImage(small.canvas, 0, 0, W, H);
    add(wall, seen * room);
  }
  add(small, seen * (mask ? 1 - 0.6 * room : 0.4));

  const specks = (from: number, to: number) => {
    o.globalCompositeOperation = "lighter";
    for (let i = from; i < to; i++) {
      const life = t * (0.012 + 0.02 * rnd(i)) + rnd(i + 50);
      const px = x + (rnd(i + 100) - 0.5) * 2 * R + Math.sin(t * (0.2 + 0.4 * rnd(i + 150)) + i) * U * 0.02;
      const py = y + (0.75 - (life % 1) * 1.6) * R;
      const near = 1 - Math.hypot(px - x, (py - y) / 1.12) / R;
      if (near <= 0) continue;
      o.globalAlpha = clamp(seen * near * (0.25 + 0.5 * rnd(i + 200)) * (0.7 + 0.3 * Math.sin(t * 2 + i * 7)), 0, 1);
      o.fillStyle = mixHex(color, "#ffffff", 0.35);
      o.beginPath();
      o.arc(px, py, Math.max(0.4, U * (0.0007 + 0.0011 * rnd(i + 250))), 0, TAU);
      o.fill();
    }
    resetCtx(o);
  };
  const motes = Math.round(back.dust * 90);
  specks(0, Math.round(motes * 0.75));

  if (mask) {
    // The body is dark against the light, also where the light doesn't show it.
    const dark = env.pool.acquire();
    dark.ctx.drawImage(mask.canvas, 0, 0);
    dark.ctx.globalCompositeOperation = "source-in";
    dark.ctx.fillStyle = "#000";
    dark.ctx.fillRect(0, 0, W, H);
    o.drawImage(dark.canvas, 0, 0);
  }

  // The picture, seen only inside the light: whole in the middle, gone at its end.
  if (back.see > 0.01) {
    const me = env.pool.acquire();
    const p = me.ctx;
    const gain = clamp(at.gain ?? 1, 0.6, 1.8);
    p.filter = `${look.mono ? "grayscale(1)" : "saturate(0.9)"} brightness(${(gain * back.see * 1.35).toFixed(3)}) contrast(1.16)`;
    p.drawImage(orig.canvas, 0, 0);
    p.filter = "none";
    if (back.tint > 0.01) {
      p.globalCompositeOperation = "multiply";
      p.fillStyle = mixHex("#ffffff", mixHex(color, "#ffffff", 0.2), back.tint);
      p.fillRect(0, 0, W, H);
    }
    p.globalCompositeOperation = "destination-in";
    const reach = U * 0.74 * look.size * (1 + 0.6 * (push - 1));
    fillRound(p, W, H, x, y + U * 0.06, reach, [[0, white(1)], [0.3, white(0.92)], [0.55, white(0.62)], [0.78, white(0.2)], [1, white(0)]]);
    if (mask) p.drawImage(mask.canvas, 0, 0);
    resetCtx(p);
    o.globalAlpha = clamp((0.12 + 0.88 * now.light) * Math.min(1, power) * smoothOff(now.light), 0, 1);
    o.drawImage(me.canvas, 0, 0);
    resetCtx(o);
  }

  if (mask && back.rim > 0.01) {
    // The light round the edge of the body: a thin bright line, and a wider one that shows hair and cloth.
    const lit = env.pool.acquire();
    lit.ctx.filter = "grayscale(1) brightness(1.7) contrast(1.35)";
    lit.ctx.drawImage(orig.canvas, 0, 0);
    lit.ctx.filter = "none";
    for (const [width, strength, cloth] of [[0.03, 0.95, true], [0.009, 0.75, false]] as const) {
      const line = env.pool.acquire();
      const l = line.ctx;
      fillRound(l, W, H, x, y, R * 0.95, [[0, mixHex(color, "#ffffff", 0.35)], [0.3, color], [0.62, edge], [1, "#000000"]]);
      if (cloth) {
        l.globalCompositeOperation = "multiply";
        l.drawImage(lit.canvas, 0, 0);
      }
      l.globalCompositeOperation = "destination-in";
      l.drawImage(mask.canvas, 0, 0);
      l.globalCompositeOperation = "destination-out";
      l.filter = `blur(${Math.max(0.7, U * width).toFixed(2)}px)`;
      // Twice: gone further inside.
      l.drawImage(mask.canvas, 0, 0);
      l.drawImage(mask.canvas, 0, 0);
      resetCtx(l);
      add(line, seen * back.rim * strength * 3.6);
    }
  }
  specks(Math.round(motes * 0.75), motes);

  if (env.noise) {
    // Grain, or a soft light on black would show rings. Only inside the light: black stays really black.
    const dots = env.pool.acquire();
    const g = dots.ctx;
    const pat = g.createPattern(env.noise.canvas, "repeat");
    if (pat) {
      const f = Math.floor(t * 30 + 1e-6);
      const [dx, dy] = [(f * 37) % 128, (f * 71) % 128];
      g.translate(-dx, -dy);
      g.fillStyle = pat;
      g.fillRect(0, 0, W + 128, H + 128);
      resetCtx(g);
      g.globalCompositeOperation = "destination-in";
      fillRound(g, W, H, x, y, R * 1.05, [[0, white(1)], [0.7, white(0.8)], [1, white(0)]]);
      resetCtx(g);
      o.globalCompositeOperation = "lighter";
      o.globalAlpha = 0.024 * clamp(now.light / 0.08, 0, 1);
      o.drawImage(dots.canvas, 0, 0);
      resetCtx(o);
    }
  }
  resetCtx(ctx);
  ctx.globalAlpha = on;
  ctx.drawImage(out.canvas, 0, 0);
  resetCtx(ctx);
}

/** Really black when the light is off. */
const smoothOff = (light: number) => clamp(light / 0.08, 0, 1);
