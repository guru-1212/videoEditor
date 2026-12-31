/**
 * "Backlight": everything is black, and one soft warm light behind the person comes up with every
 * beat, so they are seen only while it shines. It is a "beatGlow" layer with `back` set: the beats,
 * the person finder and the timeline are those of beat-glow.ts. This file has the looks and says how
 * bright the light is at every moment; back-light-draw.ts draws it. Pure.
 */
import { newGlow, type GlowScene } from "./beat-glow";
import type { BacklightLook, BeatGlowLook } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smoothstep = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/* ------------------------------------------------------------------ */
/* Colours                                                             */
/* ------------------------------------------------------------------ */

const hex = (c: number[]) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("")}`;
const TUNGSTEN = [[0xff, 0x9d, 0x42], [0xb8, 0x4a, 0x0e]];
const AMBER = [[0xe8, 0x5d, 0x04], [0x7a, 0x26, 0x04]];
/** The colour of a warm lamp, 0 = tungsten (golden) … 1 = deep amber: near the lamp, and further away. */
export function warmth(k: number): { color: string; edge: string } {
  const [color, edge] = TUNGSTEN.map((c, i) => hex(c.map((v, j) => lerp(v, AMBER[i][j], clamp(k, 0, 1)))));
  return { color, edge };
}
/** Where a look is on that scale; null for a colour of its own. */
export function warmthOf(look: BeatGlowLook): number | null {
  const g = parseInt(look.color.slice(3, 5), 16);
  const k = clamp((TUNGSTEN[0][1] - g) / (TUNGSTEN[0][1] - AMBER[0][1]), 0, 1);
  // Rounded to what the slider can say.
  for (const v of [k, Math.round(k * 100) / 100, Math.floor(k * 100) / 100, Math.ceil(k * 100) / 100]) {
    const w = warmth(v);
    if (w.color === look.color && w.edge === look.back?.edge) return v;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Looks                                                               */
/* ------------------------------------------------------------------ */

export const newBack = (over: Partial<BacklightLook> = {}): BacklightLook => ({ edge: "#b84a0e", on: "all", punch: 0.6, smooth: 0.55, rest: 0.22, quiet: true, follow: true, cut: true, see: 0.6, rim: 0.65, tint: 0.5, room: 0, rays: 0.55, smoke: 0.45, dust: 0.2, ...over });

export function newBacklight(over: Partial<BeatGlowLook> = {}, back: Partial<BacklightLook> = {}): BeatGlowLook {
  return newGlow({ color: "#ff9d42", clap: "none", clapColor: "#19b7c9", dropColor: "#ff7a1f", ...over, back: newBack(back) });
}

/** Ready looks. One tap sets everything but the place of the light. */
export const BACK_LOOKS: { id: string; name: string; look: BeatGlowLook }[] = [
  { id: "stage", name: "Golden stage", look: newBacklight() },
  { id: "alone", name: "Alone in the fog", look: newBacklight({ size: 1.3 }, { see: 0.35, rim: 0.8, rays: 0.95, smoke: 0.7, dust: 0.45, tint: 0.75, smooth: 0.7 }) },
  { id: "silhouette", name: "Silhouette", look: newBacklight({ ...{ color: warmth(0.4).color }, size: 1.2, power: 1.15 }, { edge: warmth(0.4).edge, see: 0, rim: 0.9, rays: 0.8 }) },
  { id: "candle", name: "Candle", look: newBacklight({ color: "#ffb765", size: 0.85 }, { edge: "#a8480f", punch: 0.3, smooth: 0.95, rest: 0.45, see: 0.7, rays: 0.3, dust: 0 }) },
  { id: "amber", name: "Deep amber", look: newBacklight(warmth(1), { edge: warmth(1).edge, punch: 0.75, tint: 0.65 }) },
  { id: "power", name: "Red power", look: newBacklight({ color: "#ff3a1e", dropColor: "#ff8a1f", power: 1.15 }, { edge: "#7a0a05", punch: 0.95, smooth: 0.25, rest: 0.1, rim: 0.9, tint: 0.6 }) },
  { id: "moon", name: "Moonlight", look: newBacklight({ color: "#8cc0ff", dropColor: "#d6ecff" }, { edge: "#16398c", smooth: 0.8, tint: 0.45, smoke: 0.6 }) },
  { id: "violet", name: "Violet night", look: newBacklight({ color: "#c07bff", dropColor: "#ff5ac8" }, { edge: "#4a128f", tint: 0.45 }) },
  { id: "two", name: "Gold and teal", look: newBacklight({ clap: "soft", clapColor: "#19b7c9" }, { tint: 0.4 }) },
  { id: "white", name: "Black and white", look: newBacklight({ color: "#ffffff", dropColor: "#ffffff", mono: true }, { edge: "#5c5c5c", tint: 0, rays: 0.8 }) },
  // Nothing is cut out: the photo or video itself shows in the light and is black around it.
  { id: "reveal", name: "Light on the picture", look: newBacklight({ size: 1.15 }, { cut: false, see: 0.85, rest: 0.12, punch: 0.8, rays: 0, room: 1 }) },
];

/** A ready look (or one the user saved), where the light hangs now. */
export const placedBack = (look: BeatGlowLook, now?: BeatGlowLook | null): BeatGlowLook => ({ ...look, x: now?.x ?? 0, y: now?.y ?? 0, back: { ...look.back!, follow: now?.back?.follow ?? look.back!.follow } });

/* ------------------------------------------------------------------ */
/* How bright, when                                                    */
/* ------------------------------------------------------------------ */

export interface BackState {
  /** 0..1: how much light there is; the picture is black at 0. */
  light: number;
  /** 0..1: how far the beat pushes the light outwards. */
  beat: number;
  /** 0..1: how much of the second colour, on a clap. */
  clap: number;
  /** 0..1: the big moment. */
  drop: number;
}

/**
 * One beat: `dt` seconds from it, 0..1. The light begins to rise just before and is at its
 * brightest on the beat itself: the beats are known, so it never comes late.
 */
export function swell(dt: number, smooth: number, gap = 1): number {
  const rise = 0.03 + 0.1 * smooth;
  if (dt <= -rise) return 0;
  if (dt < 0) return smoothstep(-rise, 0, dt);
  return Math.exp(-dt / Math.min(0.1 + 0.6 * smooth, Math.max(0.14, gap * 1.2)));
}

export function backAt(scene: GlowScene, look: BeatGlowLook, t: number): BackState {
  const b = look.back!;
  const loud = scene.loud?.(t) ?? 1;
  const inDrop = scene.drops.find((d) => t >= d.from && t < d.to);
  const drop = inDrop ? clamp((inDrop.to - t) / 0.6, 0, 1) : 0;
  let beat = 0;
  let clap = 0;
  if (!scene.hits.length) beat = 0.4 + 0.25 * Math.sin(t * 1.4);
  for (const h of scene.hits) {
    const dt = t - h.t;
    if (dt < -0.2) break;
    if (dt > 4 || (b.on === "kick" && h.clap) || (b.on === "strong" && h.p < 0.85)) continue;
    const v = h.p * swell(dt, b.smooth, h.gap);
    beat = Math.max(beat, v);
    if (h.clap && look.clap !== "none") clap = Math.max(clap, v);
  }
  // Quiet parts are darker, also on their beats.
  beat *= scene.hits.length ? 0.35 + 0.65 * loud : 1;
  const rest = b.rest * (b.quiet ? smoothstep(0.03, 0.3, loud) : 1);
  let light = rest + (1 - rest) * beat;
  light = Math.max(light, drop * 0.45);
  // Dark for a beat before the big moment, down and up again without a jump.
  for (const d of scene.drops) {
    const gone = smoothstep(d.dark, d.dark + 0.12, t) * (1 - smoothstep(d.from - 0.05, d.from, t));
    light *= 1 - 0.94 * gone;
    beat *= 1 - gone;
  }
  return { light: clamp(light, 0, 1), beat: clamp(beat, 0, 1), clap: beat > 0.01 ? clamp(clap / beat, 0, 1) : 0, drop };
}
