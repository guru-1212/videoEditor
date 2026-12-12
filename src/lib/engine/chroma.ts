/**
 * Green screen (chroma key): pixels close to the screen colour become see-through, measured on
 * colour only (Cb/Cr), so shadows and light on the screen are removed too. A soft edge and
 * "spill" removal (no green fringe on hair and edges) keep the cut-out natural.
 */
import type { ChromaSpec } from "./types";

export const CHROMA_PRESETS: { id: string; label: string; color: string }[] = [
  { id: "green", label: "Green", color: "#00b140" },
  { id: "blue", label: "Blue", color: "#0047bb" },
];

export function makeChroma(color = "#00b140"): ChromaSpec {
  return { color, amount: 0.4, soft: 0.3 };
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, "$1$1") : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;

/**
 * Key RGBA pixels in place: alpha from the colour distance to the screen colour, and spill
 * removed near the screen colour (the screen's main channel capped by the other two).
 */
export function keyPixels(px: Uint8ClampedArray, spec: ChromaSpec): void {
  const [kr, kg, kb] = hexRgb(spec.color);
  const kcb = cb(kr, kg, kb);
  const kcr = cr(kr, kg, kb);
  // Distance scale: the farthest colours are ~180 apart in Cb/Cr.
  const lo = (0.06 + Math.max(0, Math.min(1, spec.amount)) * 0.32) * 180;
  const hi = lo + (0.02 + Math.max(0, Math.min(1, spec.soft)) * 0.22) * 180;
  const main = kg >= kr && kg >= kb ? 1 : kb >= kr ? 2 : 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const d = Math.hypot(cb(r, g, b) - kcb, cr(r, g, b) - kcr);
    if (d >= hi * 1.5) continue;
    const a = d <= lo ? 0 : d >= hi ? 1 : (d - lo) / (hi - lo);
    px[i + 3] = Math.round(px[i + 3] * a * a * (3 - 2 * a));
    // Spill: limit the screen's channel to the larger of the other two.
    if (main === 1) px[i + 1] = Math.min(g, Math.max(r, b));
    else if (main === 2) px[i + 2] = Math.min(b, Math.max(r, g));
    else px[i] = Math.min(r, Math.max(g, b));
  }
}
