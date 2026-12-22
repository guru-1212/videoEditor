import type { ColorAdjust, LookId } from "./types";
import { DEFAULT_COLOR } from "./types";

export interface LookDef {
  label: string;
  description: string;
  /** Base colour adjustment the look applies. */
  adjust: Partial<ColorAdjust>;
  /** Extra CSS-filter fragment (sepia/grayscale…) */
  filter?: string;
  /** Split-tone overlays: colour + blend + alpha. */
  overlays?: { color: string; blend: GlobalCompositeOperation; alpha: number }[];
  /** 0..1: sharper fine detail (a high-pass layer blended on top), the crisp "HD" look. */
  clarity?: number;
  /** Shown in its own group at the top of the filter list. */
  group?: "gym";
  swatch: [string, string];
}

export const LOOKS: Record<LookId, LookDef> = {
  none: { label: "Original", description: "No colour treatment", adjust: {}, swatch: ["#555", "#999"] },
  tealOrange: {
    label: "Teal & Orange",
    description: "Blockbuster split-tone",
    adjust: { contrast: 0.12, saturation: 0.1, vignette: 0.25 },
    overlays: [
      { color: "#0d6e78", blend: "soft-light", alpha: 0.35 },
      { color: "#ff9a4d", blend: "soft-light", alpha: 0.22 },
    ],
    swatch: ["#0d6e78", "#ff9a4d"],
  },
  warm: {
    label: "Golden hour",
    description: "Warm, sunny tones",
    adjust: { temperature: 0.45, saturation: 0.08, contrast: 0.05 },
    swatch: ["#f6b26b", "#ffe1a8"],
  },
  cool: {
    label: "Nordic cool",
    description: "Clean blue tones",
    adjust: { temperature: -0.45, contrast: 0.06, saturation: -0.05 },
    swatch: ["#6fa8dc", "#cfe2f3"],
  },
  vintage: {
    label: "Vintage",
    description: "Faded film with warm cast",
    adjust: { fade: 0.45, contrast: -0.08, saturation: -0.2, temperature: 0.2, grain: 0.35, vignette: 0.3 },
    filter: "sepia(0.18)",
    swatch: ["#b6a37f", "#e8d8b5"],
  },
  bw: {
    label: "Black & white",
    description: "Classic monochrome",
    adjust: { contrast: 0.15 },
    filter: "grayscale(1)",
    swatch: ["#222", "#ddd"],
  },
  noir: {
    label: "Noir",
    description: "High-contrast moody monochrome",
    adjust: { contrast: 0.35, brightness: -0.06, vignette: 0.5, grain: 0.25 },
    filter: "grayscale(1)",
    swatch: ["#000", "#888"],
  },
  vivid: {
    label: "Vivid",
    description: "Punchy saturated colour",
    adjust: { saturation: 0.35, contrast: 0.1 },
    swatch: ["#e03a3a", "#3ae0a1"],
  },
  matte: {
    label: "Matte",
    description: "Soft lifted blacks, gentle colour",
    adjust: { fade: 0.35, contrast: -0.1, saturation: -0.1 },
    swatch: ["#6b6b6b", "#c9c2b8"],
  },
  gold: {
    label: "Luxury gold",
    description: "Rich warm highlights, deep blacks",
    adjust: { contrast: 0.18, saturation: 0.05, temperature: 0.25, vignette: 0.35 },
    overlays: [{ color: "#c9a227", blend: "soft-light", alpha: 0.25 }],
    swatch: ["#1a1406", "#c9a227"],
  },
  rose: {
    label: "Rosé",
    description: "Soft pink romantic glow",
    adjust: { brightness: 0.04, contrast: -0.05, fade: 0.15 },
    overlays: [{ color: "#ff8fb1", blend: "soft-light", alpha: 0.3 }],
    swatch: ["#ff8fb1", "#ffd6e2"],
  },
  punch: {
    label: "Punch",
    description: "High energy contrast for sport and fitness",
    adjust: { contrast: 0.3, saturation: 0.2, vignette: 0.3, brightness: -0.02 },
    swatch: ["#111", "#ff3b30"],
  },
  film: {
    label: "Film stock",
    description: "Subtle grain and halation",
    adjust: { grain: 0.4, fade: 0.12, contrast: 0.06, temperature: 0.1 },
    overlays: [{ color: "#ff6a3d", blend: "soft-light", alpha: 0.1 }],
    swatch: ["#3d2b1f", "#f2d4a6"],
  },

  // Gym: made for workout footage from a good camera. Clarity brings out muscle definition,
  // veins and sweat; the colour sets the mood.
  cleanHd: {
    label: "Clean HD",
    description: "Crisp detail, true colours: pro-camera look for any workout",
    adjust: { contrast: 0.08, saturation: 0.06, brightness: 0.02 },
    clarity: 0.5,
    group: "gym",
    swatch: ["#1d2733", "#e8eef5"],
  },
  pump: {
    label: "Pump",
    description: "Warm glowing skin, deep contrast: muscles pop",
    adjust: { contrast: 0.22, saturation: 0.14, temperature: 0.18, vignette: 0.25 },
    overlays: [{ color: "#ff9a4d", blend: "soft-light", alpha: 0.12 }],
    clarity: 0.6,
    group: "gym",
    swatch: ["#5a2a12", "#ffb36b"],
  },
  gymGritty: {
    label: "Gritty",
    description: "Low colour, hard contrast, raw detail: heavy lifts",
    adjust: { contrast: 0.42, saturation: -0.55, brightness: -0.05, temperature: -0.1, vignette: 0.4, grain: 0.18 },
    clarity: 0.85,
    group: "gym",
    swatch: ["#2b2b2b", "#9aa3a8"],
  },
  beastMode: {
    label: "Beast mode",
    description: "Dark and intense with a red edge: PRs and drops",
    adjust: { contrast: 0.38, brightness: -0.1, saturation: -0.1, vignette: 0.55 },
    overlays: [{ color: "#b3001b", blend: "soft-light", alpha: 0.22 }],
    clarity: 0.7,
    group: "gym",
    swatch: ["#0a0a0a", "#b3001b"],
  },
  iron: {
    label: "Iron",
    description: "Cold steel blue-grey: metal, machines, dumbbells",
    adjust: { contrast: 0.3, saturation: -0.6, temperature: -0.55, vignette: 0.35 },
    overlays: [{ color: "#2f5378", blend: "soft-light", alpha: 0.4 }],
    clarity: 0.75,
    group: "gym",
    swatch: ["#1c2833", "#8fa3b8"],
  },
  monoMuscle: {
    label: "Mono muscle",
    description: "High-contrast black & white that shows every muscle line",
    adjust: { contrast: 0.4, brightness: -0.02, vignette: 0.4, grain: 0.1 },
    filter: "grayscale(1)",
    clarity: 0.9,
    group: "gym",
    swatch: ["#000", "#bbb"],
  },
};

/** Original, then the gym filters, then the rest (the order the filter lists show them in). */
const rank = (l: LookId) => (l === "none" ? 0 : LOOKS[l].group === "gym" ? 1 : 2);
export const LOOK_IDS = (Object.keys(LOOKS) as LookId[]).sort((a, b) => rank(a) - rank(b));
export const GYM_LOOK_IDS = LOOK_IDS.filter((l) => LOOKS[l].group === "gym");

/** Merge a look's adjustment with the clip's own adjustment (clip adds on top). */
export function combinedAdjust(look: LookId | undefined, adjust: ColorAdjust | undefined): ColorAdjust {
  const base = LOOKS[look ?? "none"]?.adjust ?? {};
  const a = adjust ?? DEFAULT_COLOR;
  return {
    brightness: (base.brightness ?? 0) + a.brightness,
    contrast: (base.contrast ?? 0) + a.contrast,
    saturation: (base.saturation ?? 0) + a.saturation,
    hue: (base.hue ?? 0) + a.hue,
    temperature: (base.temperature ?? 0) + a.temperature,
    vignette: Math.min(1, (base.vignette ?? 0) + a.vignette),
    grain: Math.min(1, (base.grain ?? 0) + a.grain),
    fade: Math.min(1, (base.fade ?? 0) + a.fade),
  };
}

/** CSS/Canvas filter string for colour (excluding overlay-based parts). */
export function colorFilter(look: LookId | undefined, adj: ColorAdjust): string {
  const parts: string[] = [];
  if (Math.abs(adj.brightness) > 0.001) parts.push(`brightness(${(1 + adj.brightness).toFixed(3)})`);
  if (Math.abs(adj.contrast) > 0.001) parts.push(`contrast(${(1 + adj.contrast).toFixed(3)})`);
  if (Math.abs(adj.saturation) > 0.001) parts.push(`saturate(${Math.max(0, 1 + adj.saturation).toFixed(3)})`);
  if (Math.abs(adj.hue) > 0.1) parts.push(`hue-rotate(${adj.hue.toFixed(1)}deg)`);
  const extra = LOOKS[look ?? "none"]?.filter;
  if (extra) parts.push(extra);
  return parts.join(" ");
}

export function isNeutral(look: LookId | undefined, adj: ColorAdjust | undefined): boolean {
  if (look && look !== "none") return false;
  if (!adj) return true;
  return Object.values(adj).every((v) => Math.abs(v) < 0.001);
}
