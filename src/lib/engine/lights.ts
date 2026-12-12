/**
 * Light layers: cinematic light, neon and atmosphere (smoke, fog, dust…) drawn over the
 * picture on the "Light" row. Everything is made by code from gradients, masks, blend modes
 * and a noise texture: nothing is downloaded, so it works offline and has no licence issues.
 *
 * Without a person cut-out model, "rim" and "neon" light follow the strong edges of the
 * picture (outlines), which is where a real rim light shows anyway.
 */
import { resetCtx, sideSurface, type Ctx, type Surface, type SurfaceFactory } from "./canvas";
import type { RenderEnv } from "./compositor";
import { transformAt } from "./keyframes";
import { Rng } from "./random";
import type { Asset, AtmosKind, AtmosSpec, Clip, LightBlend, LightKind, LightSpec, Project, TextSpec } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const rad = (d: number) => (d * Math.PI) / 180;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

type LightBase = Omit<LightSpec, "kind" | "atmos">;

export interface LightInfo {
  label: string;
  description: string;
  defaults: LightBase;
  /** Which controls mean something for this light. */
  uses: { color?: boolean; color2?: boolean; place?: boolean; angle?: boolean; size?: boolean; blend?: boolean; dim?: boolean; speed?: boolean };
}

const base = (o: Partial<LightBase>): LightBase => ({ color: "#ffc477", color2: "#4da3ff", x: 0.5, y: 0.4, angle: 120, size: 0.8, blend: "screen", dim: 0, speed: 0.5, ...o });
const ALL = { color: true, place: true, angle: true, size: true, blend: true, dim: true, speed: true };

export const LIGHT_KINDS: Record<LightKind, LightInfo> = {
  none: { label: "No light (atmosphere only)", description: "Only the smoke, fog or particles below", defaults: base({ speed: 0 }), uses: {} },
  window: { label: "Window sunlight", description: "Warm light through a window, with the frame's shadows", defaults: base({ color: "#ffc477", x: 0.85, y: 0.12, angle: 125, size: 0.85, dim: 0.4, speed: 0.4 }), uses: ALL },
  sun: { label: "Golden sunlight", description: "Low sun glowing in from a corner, with soft rays", defaults: base({ color: "#ffb347", x: 0.92, y: 0.04, size: 1, speed: 0.5 }), uses: ALL },
  wash: { label: "Colour light", description: "Soft coloured light from one side (warm, cool, purple…)", defaults: base({ color: "#ff9d4d", x: 0.1, y: 0.2, angle: 35, size: 1, blend: "soft-light", speed: 0 }), uses: ALL },
  spot: { label: "Spotlight", description: "A pool of light, darker around it", defaults: base({ color: "#ffe2b0", x: 0.5, y: 0.42, size: 0.6, blend: "soft-light", dim: 0.7, speed: 0 }), uses: ALL },
  rim: { label: "Rim light", description: "Bright edge light on outlines, picture darker", defaults: base({ color: "#9fd4ff", x: 0.85, y: 0.3, size: 0.8, blend: "lighter", dim: 0.55, speed: 0 }), uses: ALL },
  back: { label: "Backlight", description: "Glow from behind the subject, with glowing outlines", defaults: base({ color: "#ff9a3c", x: 0.5, y: 0.34, size: 0.85, dim: 0.3, speed: 0.4 }), uses: ALL },
  rgb: { label: "RGB split light", description: "Two coloured lights from opposite sides", defaults: base({ color: "#ff2d55", color2: "#2d7bff", angle: 0, size: 1, blend: "soft-light", dim: 0.25, speed: 0.4 }), uses: { ...ALL, color2: true, place: false } },
  dark: { label: "Dark cinematic", description: "Moody: darker, more contrast, cool shadows", defaults: base({ color: "#24426e", size: 1, speed: 0 }), uses: { color: true } },
  contrast: { label: "High contrast", description: "Deep blacks and bright highlights", defaults: base({ color: "#ffffff", size: 1, speed: 0 }), uses: {} },
  silhouette: { label: "Silhouette", description: "Subject goes dark against a bright backlight", defaults: base({ color: "#ffb15c", x: 0.5, y: 0.38, size: 0.9, speed: 0 }), uses: { color: true, place: true, size: true } },
  neon: { label: "Neon glow", description: "Glowing coloured outlines with a slight buzz", defaults: base({ color: "#39ff88", size: 1, blend: "lighter", dim: 0.35, speed: 1 }), uses: { color: true, blend: true, dim: true, speed: true } },
  border: { label: "Neon border", description: "Glowing frame with a light running round it", defaults: base({ color: "#ff2fd6", color2: "#ffffff", size: 0.6, blend: "lighter", speed: 1 }), uses: { color: true, color2: true, size: true, speed: true } },
  pulse: { label: "Light pulse", description: "Coloured glow that pulses (speed 1 = 120 BPM)", defaults: base({ color: "#ff3b6b", size: 1, speed: 1 }), uses: { color: true, size: true, blend: true, speed: true } },
  leak: { label: "Light leak", description: "Warm film light drifting across the picture", defaults: base({ color: "#ff7a2f", color2: "#ffd36b", x: 0.15, y: 0.25, angle: 20, size: 1, speed: 0.6 }), uses: { ...ALL, dim: false, color2: true } },
  flare: { label: "Lens flare", description: "Bright source with a streak and lens ghosts", defaults: base({ color: "#ffd08a", color2: "#7fb8ff", x: 0.8, y: 0.16, size: 0.8, blend: "lighter", speed: 0.4 }), uses: { color: true, color2: true, place: true, size: true, blend: true, speed: true } },
  solid: { label: "Colour screen", description: "A full colour screen (black for an ending card)", defaults: base({ color: "#000000", size: 1, speed: 0 }), uses: { color: true } },
};

export const LIGHT_KIND_IDS = Object.keys(LIGHT_KINDS) as LightKind[];

export const LIGHT_BLENDS: Record<LightBlend, string> = {
  screen: "Light (screen)",
  lighter: "Add (strong)",
  "soft-light": "Soft light",
  overlay: "Overlay",
  "color-dodge": "Colour dodge",
  "hard-light": "Hard light",
};

export const ATMOS_KINDS: Record<AtmosKind, { label: string; description: string; defaults: Omit<AtmosSpec, "kind"> }> = {
  none: { label: "None", description: "", defaults: { amount: 0, speed: 0, angle: 0, scale: 1, color: "#ffffff" } },
  smoke: { label: "Smoke", description: "Wisps of smoke rising from below", defaults: { amount: 0.55, speed: 0.6, angle: -90, scale: 1, color: "#e0dcd6" } },
  fog: { label: "Fog", description: "Low, slow fog that thickens near the bottom", defaults: { amount: 0.5, speed: 0.3, angle: 0, scale: 1.4, color: "#d4dde6" } },
  haze: { label: "Haze", description: "Soft glowing haze that lifts the blacks", defaults: { amount: 0.4, speed: 0.2, angle: 0, scale: 1.6, color: "#ffe2bf" } },
  dust: { label: "Dust in the light", description: "Tiny specks floating in the air", defaults: { amount: 0.6, speed: 0.5, angle: -100, scale: 1, color: "#fff1d6" } },
  particles: { label: "Floating particles", description: "Soft glowing dots drifting up", defaults: { amount: 0.5, speed: 0.5, angle: -90, scale: 1, color: "#ffd9a0" } },
};

export const ATMOS_KIND_IDS = (Object.keys(ATMOS_KINDS) as AtmosKind[]).filter((k) => k !== "none");

export function makeAtmos(kind: AtmosKind, over: Partial<AtmosSpec> = {}): AtmosSpec {
  return { kind, ...ATMOS_KINDS[kind].defaults, ...over };
}

export function makeLight(kind: LightKind, over: Partial<LightSpec> = {}): LightSpec {
  return { kind, ...LIGHT_KINDS[kind].defaults, atmos: null, ...over };
}

export type LightGroup = "natural" | "cinematic" | "neon" | "atmosphere";

export interface LightPreset {
  id: string;
  label: string;
  group: LightGroup;
  light: LightSpec;
  intensity?: number;
}

const P = (id: string, label: string, group: LightGroup, light: LightSpec, intensity = 1): LightPreset => ({ id, label, group, light, intensity });

/** Ready-made lights shown in Effects › Light & atmosphere. */
export const LIGHT_PRESETS: LightPreset[] = [
  P("window", "Window sunlight", "natural", makeLight("window")),
  P("sun", "Golden sunlight", "natural", makeLight("sun")),
  P("warm", "Warm light", "natural", makeLight("wash", { color: "#ff9d4d" })),
  P("cool", "Cool light", "natural", makeLight("wash", { color: "#4aa8ff", x: 0.9, angle: 150 })),
  P("spot", "Soft spotlight", "natural", makeLight("spot")),
  P("rimBlue", "Blue rim light", "cinematic", makeLight("rim", { color: "#7cc4ff" })),
  P("backOrange", "Orange backlight", "cinematic", makeLight("back")),
  P("red", "Red cinematic", "cinematic", makeLight("rim", { color: "#ff2a3a", dim: 0.5, blend: "screen" })),
  P("purple", "Purple light", "cinematic", makeLight("wash", { color: "#9b5cff", x: 0.15, y: 0.1, angle: 60, dim: 0.2 })),
  P("rgb", "RGB split light", "cinematic", makeLight("rgb")),
  P("dark", "Dark cinematic", "cinematic", makeLight("dark")),
  P("contrast", "High contrast", "cinematic", makeLight("contrast")),
  P("silhouette", "Silhouette", "cinematic", makeLight("silhouette")),
  P("neonGreen", "Green neon", "neon", makeLight("neon", { color: "#39ff88" })),
  P("neonBlue", "Blue neon", "neon", makeLight("neon", { color: "#2fc8ff" })),
  P("neonRed", "Red neon", "neon", makeLight("neon", { color: "#ff2f4f" })),
  P("border", "Neon border", "neon", makeLight("border")),
  P("pulse", "Light pulse", "neon", makeLight("pulse")),
  P("leak", "Light leak", "natural", makeLight("leak")),
  P("flare", "Lens flare", "natural", makeLight("flare")),
];

/** Smoke, fog, haze, dust and particles on their own (no light). */
export const ATMOS_PRESETS: LightPreset[] = ATMOS_KIND_IDS.map((k) => P(`atmos-${k}`, ATMOS_KINDS[k].label, "atmosphere", makeLight("none", { atmos: makeAtmos(k) })));

export interface LookPreset {
  id: string;
  label: string;
  description: string;
  light: LightSpec;
  intensity: number;
  /** "end": a card over the last seconds of the reel, with this text on it. */
  ending?: { seconds: number; text: Partial<TextSpec> };
}

/**
 * The four looks of the reference reel (sunlight through a window, dark rim light, golden
 * backlight in smoke, black ending card). Each is an ordinary light layer: every value stays
 * editable, and it works on any project.
 */
export const LOOK_PRESETS: LookPreset[] = [
  {
    id: "windowSun",
    label: "Window sunlight",
    description: "Warm sun through a window, with its shadows",
    light: makeLight("window", { dim: 0.45, size: 0.9 }),
    intensity: 1,
  },
  {
    id: "darkRim",
    label: "Dark rim light",
    description: "Dark and moody with a bright edge light",
    light: makeLight("rim", { color: "#d6ecff", dim: 0.7, size: 0.9 }),
    intensity: 1.1,
  },
  {
    id: "goldenSmoke",
    label: "Golden smoke",
    description: "Orange backlight glowing through smoke",
    light: makeLight("back", { color: "#ff9a3c", dim: 0.4, size: 0.9, atmos: makeAtmos("smoke", { color: "#ffc98a", amount: 0.6 }) }),
    intensity: 1,
  },
  {
    id: "textEnding",
    label: "Text ending",
    description: "Black screen with white text at the end",
    light: makeLight("solid", { color: "#000000" }),
    intensity: 1,
    ending: { seconds: 2, text: { content: "Comment Light", font: "Montserrat", size: 0.055, weight: 700, color: "#ffffff", animation: "blurIn", animationOut: "fade", shadow: false, letterSpacing: 0.04 } },
  },
];

/* ------------------------------------------------------------------ */
/* Where the subject is                                                */
/* ------------------------------------------------------------------ */

/**
 * Where the main subject of the picture on screen at time t is, as a fraction of the frame
 * (from the photo's focus point, its fit, and its motion at t). Null when nothing is there.
 */
export function subjectPoint(project: Pick<Project, "clips" | "settings">, assets: Record<string, Asset | undefined>, t: number, frameW = 1080, frameH = 1920): { x: number; y: number } | null {
  const clip = project.clips.find((c) => c.trackId === "v1" && c.type === "media" && t >= c.start && t < c.start + c.duration);
  const asset = clip?.assetId ? assets[clip.assetId] : undefined;
  if (!clip || !asset) return null;
  const fx = asset.score?.focusX ?? 0.5;
  const fy = asset.score?.focusY ?? 0.45;
  const sw = asset.width || frameW;
  const sh = asset.height || frameH;
  const fit = clip.fit === "contain" || clip.fit === "blur" ? Math.min(frameW / sw, frameH / sh) : Math.max(frameW / sw, frameH / sh);
  const tr = transformAt(clip, t - clip.start);
  const x = 0.5 + tr.x + ((fx - 0.5) * sw * fit * tr.scaleX) / frameW;
  const y = 0.5 + tr.y + ((fy - 0.5) * sh * fit * tr.scaleY) / frameH;
  return { x: clamp(x, 0.05, 0.95), y: clamp(y, 0.05, 0.95) };
}

/** A preset's light moved to suit the subject (backlight behind the head, rim on the far side…). */
export function placeLight(light: LightSpec, subject: { x: number; y: number } | null): LightSpec {
  if (!subject) return light;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  switch (light.kind) {
    case "back":
    case "silhouette":
      return { ...light, x: r3(subject.x), y: r3(clamp(subject.y - 0.1, 0.08, 0.9)) };
    case "spot":
      return { ...light, x: r3(subject.x), y: r3(subject.y) };
    case "rim":
      // From the side with more room, a little above.
      return { ...light, x: subject.x < 0.5 ? 0.88 : 0.12, y: r3(clamp(subject.y - 0.15, 0.08, 0.6)) };
    default:
      return light;
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

/** 0..1 fade in/out of a layer at local time lt (clip.fadeIn / fadeOut, seconds). */
export function lightEnvelope(clip: Pick<Clip, "duration" | "fadeIn" | "fadeOut">, lt: number): number {
  const a = clip.fadeIn > 0 ? clamp(lt / clip.fadeIn, 0, 1) : 1;
  const b = clip.fadeOut > 0 ? clamp((clip.duration - lt) / clip.fadeOut, 0, 1) : 1;
  const s = (v: number) => v * v * (3 - 2 * v);
  return s(a) * s(b);
}

interface Frame {
  ctx: Ctx;
  target: Surface;
  env: RenderEnv;
  W: number;
  H: number;
  /** Quarter-size mask surfaces. */
  w: number;
  h: number;
}

const quarter = (f: Frame) => sideSurface(f.env.pool, f.env.factory, f.w, f.h);

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
  const v = parseInt(n, 16) || 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
};
/** Mix a colour towards white (for hot centres of lights). */
const hot = (hex: string, k: number) => {
  const [r, g, b] = hexRgb(hex);
  const m = (c: number) => Math.round(c + (255 - c) * k);
  return `#${[m(r), m(g), m(b)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
};

/** Draw a quarter surface over the whole frame. */
function up(f: Frame, s: Surface, alpha: number, blend: GlobalCompositeOperation, filter?: string) {
  if (alpha <= 0.002) return;
  const { ctx } = f;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.globalCompositeOperation = blend;
  if (filter) ctx.filter = filter;
  ctx.drawImage(s.canvas, 0, 0, s.width, s.height, 0, 0, f.W, f.H);
  ctx.restore();
}

/** Redraw the frame through a CSS filter (darker, more contrast…). */
function regrade(f: Frame, filter: string, alpha: number) {
  if (alpha <= 0.002) return;
  const copy = f.env.pool.acquire();
  copy.ctx.drawImage(f.target.canvas, 0, 0);
  f.ctx.save();
  f.ctx.globalAlpha = clamp(alpha, 0, 1);
  f.ctx.filter = filter;
  f.ctx.drawImage(copy.canvas, 0, 0);
  f.ctx.restore();
}

/** Darker away from a point (or evenly with a vignette when there is none). */
function dimAway(f: Frame, amount: number, alpha: number, at?: { x: number; y: number; r: number }) {
  if (amount <= 0.003 || alpha <= 0.002) return;
  const { ctx, W, H } = f;
  regrade(f, `brightness(${(1 - 0.35 * amount).toFixed(3)}) contrast(${(1 + 0.2 * amount).toFixed(3)}) saturate(${(1 - 0.15 * amount).toFixed(3)})`, alpha);
  const cx = at ? at.x * W : W / 2;
  const cy = at ? at.y * H : H / 2;
  const r0 = at ? at.r * 0.25 : Math.min(W, H) * 0.3;
  const r1 = at ? at.r * 1.15 : Math.hypot(W, H) * 0.6;
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, Math.max(r0 + 1, r1));
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${clamp(0.75 * amount, 0, 0.92).toFixed(3)})`);
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** Outlines of the picture: white edges on black, quarter size (computed before any dimming). */
function edges(f: Frame, fat = 1): Surface {
  const e = quarter(f);
  const b = quarter(f);
  const o = quarter(f);
  const r = Math.max(1, Math.min(f.w, f.h) * 0.012 * fat);
  e.ctx.filter = "grayscale(1)";
  e.ctx.drawImage(f.target.canvas, 0, 0, f.w, f.h);
  e.ctx.filter = "none";
  b.ctx.filter = `grayscale(1) blur(${r.toFixed(2)}px)`;
  b.ctx.drawImage(f.target.canvas, 0, 0, f.w, f.h);
  b.ctx.filter = "none";
  e.ctx.globalCompositeOperation = "difference";
  e.ctx.drawImage(b.canvas, 0, 0);
  e.ctx.globalCompositeOperation = "source-over";
  // Strong outlines only: boost, then push the weak texture back to black.
  o.ctx.fillStyle = "#000";
  o.ctx.fillRect(0, 0, f.w, f.h);
  o.ctx.filter = "brightness(7) contrast(2.4)";
  o.ctx.drawImage(e.canvas, 0, 0);
  o.ctx.filter = "none";
  // The blur pulls in emptiness at the frame's border: that is not an outline, so fade it out.
  const band = Math.ceil(r * 2.5) + 1;
  o.ctx.strokeStyle = "#000";
  o.ctx.lineWidth = band * 2;
  o.ctx.strokeRect(0, 0, f.w, f.h);
  return o;
}

/** Colour an opaque white-on-black mask (black stays black). */
function tint(s: Surface, fill: string | CanvasGradient) {
  s.ctx.save();
  s.ctx.globalCompositeOperation = "multiply";
  s.ctx.fillStyle = fill;
  s.ctx.fillRect(0, 0, s.width, s.height);
  s.ctx.restore();
}

/** A soft glow copy of a mask (bloom). */
function bloom(f: Frame, s: Surface, px: number): Surface {
  const b = quarter(f);
  b.ctx.filter = `blur(${Math.max(0.5, px).toFixed(2)}px)`;
  b.ctx.drawImage(s.canvas, 0, 0);
  b.ctx.filter = "none";
  return b;
}

function radial(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function fillAll(f: Frame, fill: string | CanvasGradient, alpha: number, blend: GlobalCompositeOperation) {
  if (alpha <= 0.002) return;
  f.ctx.save();
  f.ctx.globalAlpha = clamp(alpha, 0, 1);
  f.ctx.globalCompositeOperation = blend;
  f.ctx.fillStyle = fill;
  f.ctx.fillRect(0, 0, f.W, f.H);
  f.ctx.restore();
}

/** Draw one light layer over the frame at timeline time t. */
export function renderLight(target: Surface, clip: Clip, t: number, env: RenderEnv) {
  const fx = clip.fx;
  const L = fx?.light;
  if (!fx || !L) return;
  const lt = t - clip.start;
  const a = clamp((fx.opacity ?? 1) * lightEnvelope(clip, lt), 0, 1);
  if (a <= 0.003) return;
  const k = clamp(fx.intensity, 0, 1.5);
  const { ctx, width: W, height: H } = target;
  const f: Frame = { ctx, target, env, W, H, w: Math.max(8, Math.round(W / 4)), h: Math.max(8, Math.round(H / 4)) };
  const time = lt * clamp(L.speed, 0, 3);
  const blend = L.blend as GlobalCompositeOperation;
  ctx.save();
  resetCtx(ctx);
  try {
    drawLight(f, L, k, a, time, blend);
    if (L.atmos && L.atmos.kind !== "none" && L.atmos.amount > 0) drawAtmos(f, L.atmos, lt, a, clip.id);
  } finally {
    ctx.restore();
  }
}

function drawLight(f: Frame, L: LightSpec, k: number, a: number, time: number, blend: GlobalCompositeOperation) {
  const { ctx, W, H } = f;
  const m = Math.min(W, H);
  const D = Math.hypot(W, H);
  const lx = L.x * W;
  const ly = L.y * H;
  const size = clamp(L.size, 0.1, 1.5);
  switch (L.kind) {
    case "none":
      return;

    case "solid":
      fillAll(f, L.color, a * Math.min(1, k), "source-over");
      return;

    case "window": {
      // Window panes: a skewed grid of bright patches with soft shadows of the frame between.
      const M = quarter(f);
      const c = M.ctx;
      const s = size * Math.max(f.w, f.h);
      const drift = Math.sin(time * 0.5) * s * 0.03;
      c.fillStyle = "#000";
      c.fillRect(0, 0, f.w, f.h);
      c.translate(f.w * (0.5 + (L.x - 0.5) * 0.35) + drift, f.h * (0.5 + (L.y - 0.5) * 0.35));
      c.rotate(rad(L.angle - 90));
      c.transform(1, 0, -0.45, 1, 0, 0);
      c.fillStyle = "#fff";
      const pw = s * 0.3;
      const ph = s * 0.36;
      const gap = s * 0.045;
      for (let row = -1; row <= 1; row++) for (let col = -1; col <= 0; col++) c.fillRect(col * (pw + gap) + gap / 2, row * (ph + gap) - ph / 2, pw, ph);
      c.setTransform(1, 0, 0, 1, 0, 0);
      const soft = bloom(f, M, Math.min(f.w, f.h) * 0.018);
      const shimmer = 0.88 + 0.12 * Math.sin(time * 1.7) * Math.sin(time * 0.6 + 1);
      // Shadows: darker except where the panes are.
      if (L.dim > 0) {
        // Multiplying by the mask (white panes, black frame) at partial strength darkens only the shadows.
        regrade(f, `brightness(${(1 - 0.12 * L.dim).toFixed(3)}) contrast(${(1 + 0.12 * L.dim).toFixed(3)})`, a);
        up(f, soft, a * L.dim * 0.75, "multiply");
      }
      const col = quarter(f);
      col.ctx.drawImage(soft.canvas, 0, 0);
      tint(col, L.color);
      up(f, col, a * k * 0.85 * shimmer, blend);
      up(f, col, a * k * 0.55 * shimmer, "soft-light");
      // The whole room picks up some of the warm colour.
      fillAll(f, L.color, a * k * 0.14, "soft-light");
      return;
    }

    case "sun": {
      dimAway(f, L.dim, a, { x: L.x, y: L.y, r: D * size });
      const flick = 1 + 0.05 * Math.sin(time * 2.3) + 0.03 * Math.sin(time * 5.1);
      fillAll(f, radial(ctx, lx, ly, D * 0.75 * size, [[0, rgba(hot(L.color, 0.6), 0.95)], [0.18, rgba(L.color, 0.7)], [0.55, rgba(L.color, 0.22)], [1, rgba(L.color, 0)]]), a * k * 0.85 * flick, blend);
      // Soft rays.
      const R = quarter(f);
      const c = R.ctx;
      const qx = L.x * f.w;
      const qy = L.y * f.h;
      const len = Math.hypot(f.w, f.h) * 1.2 * size;
      const toward = Math.atan2(f.h / 2 - qy, f.w / 2 - qx);
      const rng = new Rng("sun-rays");
      c.fillStyle = radial(c, qx, qy, len, [[0, "rgba(255,255,255,0.55)"], [1, "rgba(255,255,255,0)"]]);
      for (let i = 0; i < 9; i++) {
        const ang = toward + rad(rng.range(-38, 38) + Math.sin(time * 0.3 + i) * 2.5);
        const wdt = rad(rng.range(1.2, 3.8));
        c.beginPath();
        c.moveTo(qx, qy);
        c.lineTo(qx + Math.cos(ang - wdt) * len, qy + Math.sin(ang - wdt) * len);
        c.lineTo(qx + Math.cos(ang + wdt) * len, qy + Math.sin(ang + wdt) * len);
        c.closePath();
        c.globalAlpha = rng.range(0.4, 1);
        c.fill();
      }
      c.globalAlpha = 1;
      const rays = bloom(f, R, Math.min(f.w, f.h) * 0.012);
      rays.ctx.globalCompositeOperation = "source-in";
      rays.ctx.fillStyle = hot(L.color, 0.3);
      rays.ctx.fillRect(0, 0, f.w, f.h);
      up(f, rays, a * k * 0.45, "screen");
      fillAll(f, L.color, a * k * 0.18, "soft-light");
      return;
    }

    case "wash": {
      if (L.dim > 0) dimAway(f, L.dim, a);
      const dx = Math.cos(rad(L.angle)) * D * size;
      const dy = Math.sin(rad(L.angle)) * D * size;
      const g = ctx.createLinearGradient(lx, ly, lx + dx, ly + dy);
      g.addColorStop(0, rgba(L.color, 1));
      g.addColorStop(0.45, rgba(L.color, 0.45));
      g.addColorStop(1, rgba(L.color, 0));
      fillAll(f, g, a * k * 0.9, blend);
      if (blend !== "screen") fillAll(f, g, a * k * 0.3, "screen");
      return;
    }

    case "spot": {
      const r = m * 0.75 * size;
      dimAway(f, L.dim, a, { x: L.x, y: L.y, r });
      fillAll(f, radial(ctx, lx, ly, r, [[0, rgba(L.color, 0.9)], [0.5, rgba(L.color, 0.45)], [1, rgba(L.color, 0)]]), a * k * 0.8, blend);
      fillAll(f, radial(ctx, lx, ly, r * 0.8, [[0, rgba(L.color, 0.5)], [1, rgba(L.color, 0)]]), a * k * 0.25, "screen");
      return;
    }

    case "rim":
    case "back":
    case "silhouette":
    case "neon":
    case "rgb": {
      // Outlines first (before the picture is darkened).
      const E = edges(f, L.kind === "neon" ? 0.8 : 1.2);
      if (L.kind === "silhouette") regrade(f, `brightness(${(1 - 0.5 * Math.min(1, k)).toFixed(3)}) contrast(${(1 + 0.8 * Math.min(1, k)).toFixed(3)}) saturate(0.6)`, a);
      else if (L.dim > 0) dimAway(f, L.dim, a);
      const flick = L.kind === "neon" && L.speed > 0 ? (Math.sin(time * 23) > 0.94 ? 0.5 : 1) * (0.92 + 0.08 * Math.sin(time * 7)) : 1 + 0.05 * Math.sin(time * 2.1);
      if (L.kind === "back" || L.kind === "silhouette") {
        const r = D * 0.55 * size;
        fillAll(f, radial(ctx, lx, ly, r, [[0, rgba(hot(L.color, 0.55), 1)], [0.22, rgba(L.color, 0.8)], [0.6, rgba(L.color, 0.25)], [1, rgba(L.color, 0)]]), a * k * 0.85 * flick, L.kind === "back" ? blend : "screen");
      }
      if (L.kind === "rgb") {
        const sweep = Math.sin(time * 0.8) * 0.12;
        const dx = Math.cos(rad(L.angle)) * W;
        const dy = Math.sin(rad(L.angle)) * W;
        const g = ctx.createLinearGradient(W / 2 - dx * 0.6, H / 2 - dy * 0.6, W / 2 + dx * 0.6, H / 2 + dy * 0.6);
        g.addColorStop(0, rgba(L.color, 1));
        g.addColorStop(clamp(0.45 + sweep, 0.05, 0.9), rgba(L.color, 0));
        g.addColorStop(clamp(0.55 + sweep, 0.1, 0.95), rgba(L.color2, 0));
        g.addColorStop(1, rgba(L.color2, 1));
        fillAll(f, g, a * k * 0.95, blend);
        fillAll(f, g, a * k * 0.35, "screen");
        // Each side colours its own outlines.
        const qg = E.ctx.createLinearGradient(f.w / 2 - (dx / W) * f.w * 0.6, f.h / 2 - (dy / W) * f.w * 0.6, f.w / 2 + (dx / W) * f.w * 0.6, f.h / 2 + (dy / W) * f.w * 0.6);
        qg.addColorStop(0, L.color);
        qg.addColorStop(0.5, "#222");
        qg.addColorStop(1, L.color2);
        tint(E, qg);
        up(f, E, a * k * 0.7, "screen");
        up(f, bloom(f, E, 2), a * k * 0.6, "screen");
        return;
      }
      if (L.kind === "rim") {
        // Brighter on the side the light comes from.
        const qx = L.x * f.w;
        const qy = L.y * f.h;
        const g = E.ctx.createLinearGradient(qx, qy, f.w - qx, f.h - qy);
        g.addColorStop(0, "#fff");
        g.addColorStop(1, "#2a2a2a");
        tint(E, g);
        // Side wash of the light's colour.
        const wg = ctx.createLinearGradient(lx, ly, W - lx, H - ly);
        wg.addColorStop(0, rgba(L.color, 0.9));
        wg.addColorStop(0.6, rgba(L.color, 0));
        fillAll(f, wg, a * k * 0.35, "soft-light");
      }
      tint(E, L.kind === "back" || L.kind === "silhouette" ? hot(L.color, 0.35) : L.color);
      const edgeBlend = L.kind === "neon" || L.kind === "rim" ? blend : "screen";
      const amt = L.kind === "neon" ? 0.95 : L.kind === "rim" ? 1 : 0.55;
      up(f, E, a * k * amt * flick, edgeBlend);
      up(f, bloom(f, E, Math.min(f.w, f.h) * (L.kind === "neon" ? 0.02 : 0.012)), a * k * amt * 0.85 * flick, edgeBlend);
      if (L.kind === "neon") fillAll(f, L.color, a * k * 0.18 * flick, "soft-light");
      return;
    }

    case "dark": {
      regrade(f, `brightness(${(1 - 0.3 * k).toFixed(3)}) contrast(${(1 + 0.3 * k).toFixed(3)}) saturate(${(1 - 0.25 * k).toFixed(3)})`, a);
      fillAll(f, L.color, a * k * 0.35, "soft-light");
      dimAway(f, 0.45 * k, a);
      return;
    }

    case "contrast": {
      regrade(f, `contrast(${(1 + 0.5 * k).toFixed(3)}) saturate(${(1 + 0.15 * k).toFixed(3)}) brightness(${(1 - 0.04 * k).toFixed(3)})`, a);
      dimAway(f, 0.25 * k, a);
      return;
    }

    case "pulse": {
      const beat = 0.5 + 0.5 * Math.cos(TAU * time * 2);
      const p = 0.3 + 0.7 * beat * beat * beat;
      const g = radial(ctx, W / 2, H / 2, D * 0.55, [[0, rgba(L.color, 0.15)], [Math.max(0.05, 0.55 - 0.3 * size), rgba(L.color, 0.1)], [1, rgba(L.color, 0.95)]]);
      fillAll(f, g, a * k * p, blend);
      fillAll(f, L.color, a * k * p * 0.15, "soft-light");
      return;
    }

    case "border": {
      const inset = m * 0.045;
      const lw = m * 0.008 * (0.6 + size);
      const glow = 0.86 + 0.14 * Math.sin(time * 5);
      const path = (c: Ctx, sx: number, sy: number) => {
        const x0 = inset * sx;
        const y0 = inset * sy;
        const w = W * sx - 2 * x0;
        const h = H * sy - 2 * y0;
        const r = m * 0.06 * sx;
        c.beginPath();
        c.roundRect(x0, y0, w, h, r);
      };
      const per = 2 * (W + H - 4 * inset);
      // Glow on a quarter surface.
      const G = quarter(f);
      G.ctx.strokeStyle = L.color;
      G.ctx.lineWidth = (lw * 2.2 * f.w) / W;
      path(G.ctx, f.w / W, f.h / H);
      G.ctx.stroke();
      up(f, bloom(f, G, Math.min(f.w, f.h) * 0.02), a * k * glow, blend);
      ctx.save();
      ctx.globalAlpha = clamp(a * Math.min(1, k), 0, 1);
      ctx.globalCompositeOperation = blend;
      ctx.strokeStyle = L.color;
      ctx.lineWidth = lw;
      path(ctx, 1, 1);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = lw * 0.3;
      ctx.stroke();
      if (L.speed > 0) {
        ctx.setLineDash([per * 0.1, per * 0.9]);
        ctx.lineDashOffset = -time * per * 0.25;
        ctx.strokeStyle = L.color2;
        ctx.lineWidth = lw * 1.6;
        ctx.shadowColor = L.color2;
        ctx.shadowBlur = lw * 3;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    case "leak": {
      const dx = Math.cos(rad(L.angle));
      const dy = Math.sin(rad(L.angle));
      const cols = [L.color, L.color2, hot(L.color, 0.4)];
      for (let i = 0; i < 3; i++) {
        const ph = time * 0.12 + i * 0.37;
        const s = Math.sin(ph * TAU);
        const x = lx + dx * s * W * 0.45 + (i - 1) * W * 0.18;
        const y = ly + dy * s * H * 0.3 + (i - 1) * H * 0.12;
        const r = D * (0.28 + 0.12 * i) * size;
        fillAll(f, radial(ctx, x, y, r, [[0, rgba(cols[i], 0.95)], [0.5, rgba(cols[i], 0.45)], [1, rgba(cols[i], 0)]]), a * k * 0.85, blend);
      }
      return;
    }

    case "flare": {
      const sx = lx + Math.sin(time * 0.5) * W * 0.03;
      const sy = ly + Math.cos(time * 0.4) * H * 0.015;
      const flick = 1 + 0.06 * Math.sin(time * 6.3);
      const al = a * k * flick;
      fillAll(f, radial(ctx, sx, sy, m * 0.45 * size, [[0, rgba(L.color, 0.35)], [1, rgba(L.color, 0)]]), al * 0.8, "screen");
      fillAll(f, radial(ctx, sx, sy, m * 0.12 * size, [[0, "rgba(255,255,255,1)"], [0.25, rgba(hot(L.color, 0.5), 0.8)], [1, rgba(L.color, 0)]]), al, blend);
      // Anamorphic streak.
      ctx.save();
      ctx.globalAlpha = clamp(al * 0.8, 0, 1);
      ctx.globalCompositeOperation = blend;
      ctx.translate(sx, sy);
      ctx.scale(1, 0.022);
      ctx.fillStyle = radial(ctx, 0, 0, W * 0.75 * size, [[0, rgba(hot(L.color2, 0.4), 0.9)], [1, rgba(L.color2, 0)]]);
      ctx.fillRect(-W * 0.8 * size, -W * 0.8 * size, W * 1.6 * size, W * 1.6 * size);
      ctx.restore();
      // Ghosts along the line through the centre.
      const vx = W / 2 - sx;
      const vy = H / 2 - sy;
      const ghosts: [number, number, string, number][] = [
        [0.55, 0.035, L.color2, 0.28],
        [1.05, 0.07, L.color, 0.16],
        [1.35, 0.022, "#ffffff", 0.3],
        [1.7, 0.1, L.color2, 0.12],
        [2.1, 0.05, L.color, 0.2],
      ];
      for (const [p, r, c, o] of ghosts) {
        const gx = sx + vx * p;
        const gy = sy + vy * p;
        fillAll(f, radial(ctx, gx, gy, m * r * size, [[0, rgba(c, o * 0.4)], [0.75, rgba(c, o)], [1, rgba(c, 0)]]), al, "screen");
      }
      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Atmosphere                                                          */
/* ------------------------------------------------------------------ */

const cloudTiles = new WeakMap<SurfaceFactory, Surface>();
const sprites = new WeakMap<SurfaceFactory, Surface>();

/** Tileable soft noise (grey, opaque), made once. */
export function cloudTile(factory: SurfaceFactory): Surface {
  let s = cloudTiles.get(factory);
  if (s) return s;
  const N = 256;
  s = factory(N, N);
  const img = s.ctx.createImageData(N, N);
  const rng = new Rng("clouds");
  const octaves = [4, 8, 16, 32];
  const grids = octaves.map((g) => Array.from({ length: g * g }, () => rng.next()));
  const sm = (v: number) => v * v * (3 - 2 * v);
  const vals = new Float32Array(N * N);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      let amp = 1;
      let sum = 0;
      octaves.forEach((g, o) => {
        const fx = (x / N) * g;
        const fy = (y / N) * g;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = sm(fx - x0);
        const ty = sm(fy - y0);
        const G = grids[o];
        const at = (i: number, j: number) => G[((j + g) % g) * g + ((i + g) % g)];
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
        const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
        v += (top + (bot - top) * ty) * amp;
        sum += amp;
        amp *= 0.55;
      });
      v /= sum;
      vals[y * N + x] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  for (let i = 0; i < N * N; i++) {
    const v = Math.round(((vals[i] - lo) / Math.max(1e-6, hi - lo)) * 255);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  s.ctx.putImageData(img, 0, 0);
  cloudTiles.set(factory, s);
  return s;
}

function dotSprite(factory: SurfaceFactory): Surface {
  let s = sprites.get(factory);
  if (s) return s;
  s = factory(64, 64);
  s.ctx.fillStyle = radial(s.ctx, 32, 32, 32, [[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,0.6)"], [1, "rgba(255,255,255,0)"]]);
  s.ctx.fillRect(0, 0, 64, 64);
  sprites.set(factory, s);
  return s;
}

const mod = (v: number, m: number) => ((v % m) + m) % m;

function drawAtmos(f: Frame, A: AtmosSpec, lt: number, a: number, seed: string) {
  const amount = clamp(A.amount, 0, 1);
  const scale = clamp(A.scale, 0.3, 3);
  const dir = rad(A.angle);
  if (A.kind === "dust" || A.kind === "particles") {
    drawParticles(f, A, lt, a, seed, amount, scale, dir);
    return;
  }
  const tile = cloudTile(f.env.factory);
  const S = quarter(f);
  const c = S.ctx;
  c.fillStyle = "#000";
  c.fillRect(0, 0, f.w, f.h);
  const layers = A.kind === "haze" ? [1.6] : [1, 1.7];
  layers.forEach((ls, i) => {
    const T = Math.max(f.w, f.h) * scale * (A.kind === "fog" ? 1.1 : 0.8) * ls;
    const d = lt * clamp(A.speed, 0, 3) * T * 0.12 * (i ? 0.55 : 1);
    const ox = mod(Math.cos(dir) * d + i * T * 0.37, T);
    const oy = mod(Math.sin(dir) * d + i * T * 0.61, T);
    c.globalAlpha = i ? 0.5 : 1;
    for (let x = ox - T; x < f.w; x += T) for (let y = oy - T; y < f.h; y += T) c.drawImage(tile.canvas, x, y, T + 1, T + 1);
  });
  c.globalAlpha = 1;
  const O = quarter(f);
  O.ctx.filter = A.kind === "smoke" ? "contrast(2.3) brightness(0.85)" : A.kind === "fog" ? "contrast(1.35) brightness(1.25)" : "contrast(0.8) brightness(1.2)";
  O.ctx.drawImage(S.canvas, 0, 0);
  O.ctx.filter = "none";
  // Denser near the bottom for smoke and fog.
  if (A.kind !== "haze") {
    const g = O.ctx.createLinearGradient(0, 0, 0, f.h);
    g.addColorStop(0, A.kind === "smoke" ? "#262626" : "#7a7a7a");
    g.addColorStop(0.55, "#bdbdbd");
    g.addColorStop(1, "#ffffff");
    tint(O, g);
  }
  tint(O, A.color);
  if (A.kind === "haze") {
    regrade(f, `contrast(${(1 - 0.22 * amount).toFixed(3)}) saturate(${(1 - 0.12 * amount).toFixed(3)})`, a);
    fillAll(f, A.color, a * amount * 0.2, "screen");
  }
  up(f, O, a * Math.min(1, amount * (A.kind === "smoke" ? 1.25 : A.kind === "fog" ? 1.5 : 1)), "screen");
}

function drawParticles(f: Frame, A: AtmosSpec, lt: number, a: number, seed: string, amount: number, scale: number, dir: number) {
  const dust = A.kind === "dust";
  const n = Math.round((dust ? 90 : 34) * (0.4 + 0.6 * amount));
  const rng = new Rng(`${seed}-${A.kind}`);
  const P = f.env.pool.acquire();
  const c = P.ctx;
  const sprite = dotSprite(f.env.factory);
  const m = Math.min(f.W, f.H);
  const sp = clamp(A.speed, 0, 3);
  const vx = Math.cos(dir);
  const vy = Math.sin(dir);
  for (let i = 0; i < n; i++) {
    const x0 = rng.next();
    const y0 = rng.next();
    const z = rng.range(0.35, 1);
    const ph = rng.range(0, TAU);
    const tw = rng.range(0.6, 2.2);
    const v = (dust ? 0.018 : 0.035) * z * sp;
    const sway = Math.sin(lt * 0.7 * tw + ph) * (dust ? 0.012 : 0.02);
    const x = mod(x0 + vx * v * lt - vy * sway, 1) * f.W;
    const y = mod(y0 + vy * v * lt + vx * sway, 1) * f.H;
    const r = (dust ? m * 0.0035 : m * 0.014) * (0.5 + z) * scale;
    const alpha = dust ? 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(lt * tw * 2 + ph)) : 0.25 + 0.45 * z * (0.7 + 0.3 * Math.sin(lt * tw + ph));
    c.globalAlpha = clamp(alpha, 0, 1);
    c.drawImage(sprite.canvas, x - r, y - r, r * 2, r * 2);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-in";
  c.fillStyle = A.color;
  c.fillRect(0, 0, f.W, f.H);
  c.globalCompositeOperation = "source-over";
  f.ctx.save();
  f.ctx.globalAlpha = clamp(a * (0.55 + 0.45 * amount), 0, 1);
  f.ctx.globalCompositeOperation = "screen";
  f.ctx.drawImage(P.canvas, 0, 0);
  f.ctx.restore();
}
