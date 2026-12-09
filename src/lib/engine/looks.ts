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
};

export const LOOK_IDS = Object.keys(LOOKS) as LookId[];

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
