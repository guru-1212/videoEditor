import { directionalSmear, drawSurface, radialSmear, rgbSplit, type Ctx, type Surface, type SurfacePool } from "./canvas";
import { Rng } from "./random";
import type { EasingName, TransitionType } from "./types";

export interface TransitionInfo {
  label: string;
  category: "basic" | "zoom" | "slide" | "motion" | "stylized";
  /** How much energy it carries — the generator matches this to the music. */
  energy: number; // 0..1
  /** Default duration in beats. */
  beats: number;
  easing: EasingName;
  direction?: "left" | "right" | "up" | "down";
  description: string;
}

export const TRANSITIONS: Record<TransitionType, TransitionInfo> = {
  cut: { label: "Cut", category: "basic", energy: 0.5, beats: 0, easing: "linear", description: "Hard cut on the beat" },
  crossfade: { label: "Crossfade", category: "basic", energy: 0.1, beats: 1, easing: "easeInOut", description: "Smooth dissolve" },
  fadeBlack: { label: "Fade to black", category: "basic", energy: 0.05, beats: 2, easing: "easeInOut", description: "Dip through black" },
  fadeWhite: { label: "Fade to white", category: "basic", energy: 0.3, beats: 1, easing: "easeInOut", description: "Dip through white" },
  zoomIn: { label: "Zoom in", category: "zoom", energy: 0.7, beats: 0.5, easing: "easeInOut", description: "Fly forward into the next shot" },
  zoomOut: { label: "Zoom out", category: "zoom", energy: 0.6, beats: 0.5, easing: "easeInOut", description: "Pull back into the next shot" },
  zoomBlur: { label: "Zoom blur", category: "zoom", energy: 0.85, beats: 0.5, easing: "sharp", description: "Radial blur punch" },
  spin: { label: "Spin", category: "motion", energy: 0.9, beats: 0.5, easing: "sharp", description: "Rotational whip" },
  swipeLeft: { label: "Swipe left", category: "slide", energy: 0.5, beats: 0.5, easing: "easeInOut", direction: "left", description: "Wipe reveal to the left" },
  swipeRight: { label: "Swipe right", category: "slide", energy: 0.5, beats: 0.5, easing: "easeInOut", direction: "right", description: "Wipe reveal to the right" },
  swipeUp: { label: "Swipe up", category: "slide", energy: 0.5, beats: 0.5, easing: "easeInOut", direction: "up", description: "Wipe reveal upward" },
  swipeDown: { label: "Swipe down", category: "slide", energy: 0.5, beats: 0.5, easing: "easeInOut", direction: "down", description: "Wipe reveal downward" },
  slideLeft: { label: "Slide left", category: "slide", energy: 0.5, beats: 0.5, easing: "easeOut", direction: "left", description: "Next shot slides in over" },
  slideRight: { label: "Slide right", category: "slide", energy: 0.5, beats: 0.5, easing: "easeOut", direction: "right", description: "Next shot slides in over" },
  pushLeft: { label: "Push left", category: "slide", energy: 0.6, beats: 0.5, easing: "easeInOut", direction: "left", description: "Next shot pushes the current one out" },
  pushRight: { label: "Push right", category: "slide", energy: 0.6, beats: 0.5, easing: "easeInOut", direction: "right", description: "Next shot pushes the current one out" },
  pushUp: { label: "Push up", category: "slide", energy: 0.6, beats: 0.5, easing: "easeInOut", direction: "up", description: "Vertical push, great for reels" },
  pushDown: { label: "Push down", category: "slide", energy: 0.6, beats: 0.5, easing: "easeInOut", direction: "down", description: "Vertical push downward" },
  whipLeft: { label: "Whip pan left", category: "motion", energy: 0.95, beats: 0.5, easing: "sharp", direction: "left", description: "Fast camera whip with motion blur" },
  whipRight: { label: "Whip pan right", category: "motion", energy: 0.95, beats: 0.5, easing: "sharp", direction: "right", description: "Fast camera whip with motion blur" },
  flash: { label: "Flash", category: "stylized", energy: 0.9, beats: 0.5, easing: "linear", description: "White flash on the beat" },
  glitch: { label: "Glitch", category: "stylized", energy: 1, beats: 0.5, easing: "linear", description: "Digital glitch with RGB split" },
  blur: { label: "Blur", category: "basic", energy: 0.3, beats: 1, easing: "easeInOut", description: "Defocus into the next shot" },
  directionalBlur: { label: "Directional blur", category: "motion", energy: 0.7, beats: 0.5, easing: "easeInOut", direction: "right", description: "Horizontal smear dissolve" },
  motion: { label: "Motion", category: "motion", energy: 0.75, beats: 0.75, easing: "backOut", direction: "up", description: "Next shot rises in with overshoot" },
  rotate: { label: "Rotation", category: "motion", energy: 0.7, beats: 0.75, easing: "easeInOut", description: "Rotate out, rotate in" },
  flip3D: { label: "3D flip", category: "stylized", energy: 0.75, beats: 0.75, easing: "easeInOut", description: "Card flip on the vertical axis" },
  iris: { label: "Iris", category: "stylized", energy: 0.4, beats: 1, easing: "easeInOut", description: "Circular reveal from the centre" },
};

export const TRANSITION_TYPES = Object.keys(TRANSITIONS) as TransitionType[];

export interface TransitionArgs {
  ctx: Ctx;
  a: Surface | null;
  b: Surface | null;
  /** Eased progress 0..1 */
  p: number;
  W: number;
  H: number;
  intensity: number;
  pool: SurfacePool;
  /** Frame-varying integer for stochastic transitions (glitch). */
  frame: number;
  /** "iris": where it opens. */
  at?: { x: number; y: number };
}

type Renderer = (args: TransitionArgs) => void;

const bell = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function draw(ctx: Ctx, s: Surface | null, opts: Parameters<typeof drawSurface>[2] = {}) {
  if (s) drawSurface(ctx, s, opts);
}

function overlay(ctx: Ctx, W: number, H: number, color: string, alpha: number) {
  if (alpha <= 0.001) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function dipTo(color: string): Renderer {
  return ({ ctx, a, b, p, W, H }) => {
    if (p < 0.5) {
      draw(ctx, a);
      overlay(ctx, W, H, color, p * 2);
    } else {
      draw(ctx, b);
      overlay(ctx, W, H, color, (1 - p) * 2);
    }
  };
}

function wipe(dir: "left" | "right" | "up" | "down"): Renderer {
  return ({ ctx, a, b, p, W, H }) => {
    draw(ctx, a);
    if (!b) return;
    ctx.save();
    ctx.beginPath();
    if (dir === "left") ctx.rect(W * (1 - p), 0, W * p + 1, H);
    else if (dir === "right") ctx.rect(0, 0, W * p, H);
    else if (dir === "up") ctx.rect(0, H * (1 - p), W, H * p + 1);
    else ctx.rect(0, 0, W, H * p);
    ctx.clip();
    draw(ctx, b);
    ctx.restore();
    // Soft leading edge highlight.
    const edge = dir === "left" ? W * (1 - p) : dir === "right" ? W * p : dir === "up" ? H * (1 - p) : H * p;
    ctx.save();
    ctx.globalAlpha = 0.25 * bell(p);
    ctx.fillStyle = "#fff";
    if (dir === "left" || dir === "right") ctx.fillRect(edge - 2, 0, 4, H);
    else ctx.fillRect(0, edge - 2, W, 4);
    ctx.restore();
  };
}

function vec(dir: "left" | "right" | "up" | "down", W: number, H: number): [number, number] {
  switch (dir) {
    case "left":
      return [-W, 0];
    case "right":
      return [W, 0];
    case "up":
      return [0, -H];
    default:
      return [0, H];
  }
}

function slide(dir: "left" | "right"): Renderer {
  return ({ ctx, a, b, p, W, H }) => {
    const [dx, dy] = vec(dir, W, H);
    draw(ctx, a, { x: dx * 0.15 * p, alpha: 1 });
    overlay(ctx, W, H, "#000", 0.35 * p);
    // B comes from the opposite side, moving in `dir`.
    draw(ctx, b, { x: -dx * (1 - p), y: -dy * (1 - p) });
  };
}

function push(dir: "left" | "right" | "up" | "down"): Renderer {
  return ({ ctx, a, b, p, W, H }) => {
    const [dx, dy] = vec(dir, W, H);
    draw(ctx, a, { x: dx * p, y: dy * p });
    draw(ctx, b, { x: -dx * (1 - p), y: -dy * (1 - p) });
  };
}

function whip(dir: "left" | "right"): Renderer {
  return ({ ctx, a, b, p, W, H, intensity }) => {
    const [dx] = vec(dir, W, H);
    const blur = bell(p) * W * 0.35 * intensity;
    const samples = 10;
    if (a) directionalSmear(ctx, a, blur, 0, samples, { x: dx * p });
    if (b) directionalSmear(ctx, b, blur, 0, samples, { x: -dx * (1 - p) });
  };
}

const RENDERERS: Record<TransitionType, Renderer> = {
  cut: ({ ctx, a, b, p }) => draw(ctx, p < 0.5 ? a : b),

  crossfade: ({ ctx, a, b, p }) => {
    draw(ctx, a);
    draw(ctx, b, { alpha: p });
  },

  fadeBlack: dipTo("#000"),
  fadeWhite: dipTo("#fff"),

  zoomIn: ({ ctx, a, b, p, intensity }) => {
    draw(ctx, b, { scale: lerp(0.55, 1, p), alpha: Math.min(1, p * 1.6) });
    draw(ctx, a, { scale: lerp(1, 1 + 1.4 * intensity, p), alpha: 1 - p });
  },

  zoomOut: ({ ctx, a, b, p, intensity }) => {
    draw(ctx, a, { scale: lerp(1, 0.55, p), alpha: 1 - p * 0.6 });
    draw(ctx, b, { scale: lerp(1 + 0.9 * intensity, 1, p), alpha: Math.min(1, p * 1.4) });
  },

  zoomBlur: ({ ctx, a, b, p, intensity }) => {
    const strength = bell(p) * 0.35 * intensity;
    if (p < 0.5) {
      if (a) radialSmear(ctx, a, lerp(1, 1.35, p * 2), strength, 9);
    } else if (b) {
      radialSmear(ctx, b, lerp(1.35, 1, (p - 0.5) * 2), strength, 9);
    }
  },

  spin: ({ ctx, a, b, p, intensity }) => {
    const ang = (p < 0.5 ? lerp(0, 1, p * 2) : lerp(-1, 0, (p - 0.5) * 2)) * Math.PI * 0.75 * intensity;
    const scale = 1 + 0.7 * bell(p);
    const blur = 10 * bell(p) * intensity;
    draw(ctx, p < 0.5 ? a : b, { rotation: ang, scale, filter: blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : undefined });
  },

  swipeLeft: wipe("left"),
  swipeRight: wipe("right"),
  swipeUp: wipe("up"),
  swipeDown: wipe("down"),

  slideLeft: slide("left"),
  slideRight: slide("right"),

  pushLeft: push("left"),
  pushRight: push("right"),
  pushUp: push("up"),
  pushDown: push("down"),

  whipLeft: whip("left"),
  whipRight: whip("right"),

  flash: ({ ctx, a, b, p, W, H, intensity }) => {
    draw(ctx, p < 0.5 ? a : b);
    const peak = Math.pow(1 - Math.abs(p * 2 - 1), 1.6);
    overlay(ctx, W, H, "#fff", peak * Math.min(1, 0.6 + 0.4 * intensity));
  },

  glitch: ({ ctx, a, b, p, W, H, intensity, pool, frame }) => {
    const cur = p < 0.5 ? a : b;
    const other = p < 0.5 ? b : a;
    if (!cur) return;
    const amt = bell(p) * intensity;
    const rng = new Rng(`glitch-${frame}`);
    const tA = pool.acquire();
    const tB = pool.acquire();
    rgbSplit(ctx, cur, W * 0.02 * amt, tA, tB, H * 0.004 * amt);
    pool.release(tA);
    pool.release(tB);
    const slices = Math.round(4 + amt * 8);
    for (let i = 0; i < slices; i++) {
      if (!rng.chance(0.65)) continue;
      const y = rng.range(0, H);
      const h = rng.range(H * 0.01, H * 0.08);
      const src = rng.chance(0.35) && other ? other : cur;
      const off = rng.range(-W * 0.12, W * 0.12) * amt;
      ctx.drawImage(src.canvas, 0, y, W, h, off, y, W, h);
    }
    if (rng.chance(0.3 * amt)) overlay(ctx, W, H, rng.pick(["#ff00ff", "#00ffff", "#ffffff"]), 0.12 * amt);
  },

  blur: ({ ctx, a, b, p, intensity }) => {
    const r = 24 * bell(p) * intensity;
    const f = r > 0.5 ? `blur(${r.toFixed(1)}px)` : undefined;
    const mix = Math.min(1, Math.max(0, (p - 0.3) / 0.4));
    draw(ctx, a, { filter: f });
    draw(ctx, b, { filter: f, alpha: mix });
  },

  directionalBlur: ({ ctx, a, b, p, W, intensity }) => {
    const smear = bell(p) * W * 0.25 * intensity;
    const mix = Math.min(1, Math.max(0, (p - 0.3) / 0.4));
    if (a) directionalSmear(ctx, a, smear, 0, 9, { alpha: 1 });
    if (b) directionalSmear(ctx, b, smear, 0, 9, { alpha: mix });
  },

  motion: ({ ctx, a, b, p, W, H, intensity }) => {
    draw(ctx, a, { scale: lerp(1, 0.9, p), alpha: 1 });
    overlay(ctx, W, H, "#000", 0.45 * p);
    draw(ctx, b, { y: H * 0.6 * (1 - p) * intensity, scale: lerp(0.85, 1, p) });
  },

  rotate: ({ ctx, a, b, p, intensity }) => {
    const ang = 0.5 * intensity;
    draw(ctx, a, { rotation: -ang * p, scale: lerp(1, 1.4, p), alpha: 1 - p });
    draw(ctx, b, { rotation: ang * (1 - p), scale: lerp(1.4, 1, p), alpha: p });
  },

  flip3D: ({ ctx, a, b, p }) => {
    if (p < 0.5) {
      const sx = Math.cos(Math.PI * p);
      draw(ctx, a, { scaleX: Math.max(0.001, sx), scale: lerp(1, 0.9, p * 2), filter: `brightness(${(1 - 0.5 * p).toFixed(3)})` });
    } else {
      const sx = Math.cos(Math.PI * (1 - p));
      draw(ctx, b, { scaleX: Math.max(0.001, sx), scale: lerp(0.9, 1, (p - 0.5) * 2), filter: `brightness(${(0.5 + 0.5 * p).toFixed(3)})` });
    }
  },

  iris: ({ ctx, a, b, p: eased, W, H, at, pool }) => {
    draw(ctx, a);
    if (!b) return;
    // "Overshoot" and "Back in" go past 0 and 1; a circle can't.
    const p = Math.min(1, Math.max(0, eased));
    if (at) {
      // Like a ring on water: fast at first, then slower, with a wide soft edge.
      const [x, y] = [at.x * W, at.y * H];
      const far = Math.hypot(Math.max(x, W - x), Math.max(y, H - y));
      const r = (far / 0.72) * 1.01 * (1 - Math.pow(1 - p, 1.7));
      const layer = pool.acquire();
      draw(layer.ctx, b);
      layer.ctx.globalCompositeOperation = "destination-in";
      const g = layer.ctx.createRadialGradient(x, y, r * 0.72, x, y, Math.max(0.01, r));
      g.addColorStop(0, "#fff");
      g.addColorStop(1, "rgba(255,255,255,0)");
      layer.ctx.fillStyle = g;
      layer.ctx.fillRect(0, 0, W, H);
      layer.ctx.globalCompositeOperation = "source-over";
      draw(ctx, layer);
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * p, 0, Math.PI * 2);
    ctx.clip();
    draw(ctx, b);
    ctx.restore();
  },
};

export function renderTransition(type: TransitionType, args: TransitionArgs) {
  (RENDERERS[type] ?? RENDERERS.crossfade)(args);
}

/** Default spec for a transition at a given beat length (seconds per beat). */
export function defaultTransitionDuration(type: TransitionType, beatSec: number): number {
  const info = TRANSITIONS[type];
  if (type === "cut") return 0;
  const d = info.beats * (beatSec > 0 ? beatSec : 0.5);
  return Math.max(0.15, Math.min(1.6, d));
}
