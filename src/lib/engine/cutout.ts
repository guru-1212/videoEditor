/**
 * Person cut-out: the phone finds the person in a photo or video frame (a free AI model,
 * downloaded once — see client/segmenter.ts) and the compositor uses that mask to change the
 * background, draw a glow around the person, or put text behind them.
 * Without the mask (model not downloaded yet, or the server renderer) the picture is unchanged.
 */
import type { Clip, CutoutBg, CutoutSpec, TextSpec } from "./types";

export const CUTOUT_BGS: Record<CutoutBg, { label: string; description: string }> = {
  keep: { label: "Keep", description: "Background as it is (use with the glow or text behind)" },
  blur: { label: "Blur", description: "Soft, blurred background like a portrait photo" },
  dark: { label: "Dark", description: "Darker background so the person stands out" },
  bw: { label: "B&W", description: "Black-and-white background, person in colour" },
  color: { label: "Colour", description: "A solid colour behind the person" },
  remove: { label: "Remove", description: "No background: what's below shows through" },
};

export const CUTOUT_BG_IDS = Object.keys(CUTOUT_BGS) as CutoutBg[];

export function makeCutout(bg: CutoutBg = "blur", over: Partial<CutoutSpec> = {}): CutoutSpec {
  return { bg, amount: 0.7, color: "#111827", outline: null, ...over };
}

/** Does this cut-out change the picture? */
export function cutoutActive(spec: CutoutSpec | null | undefined): spec is CutoutSpec {
  return !!spec && (spec.bg !== "keep" || !!spec.outline);
}

/** Does the clip need the person mask (its own cut-out)? */
export const clipNeedsMask = (c: Pick<Clip, "type" | "cutout">) => c.type === "media" && cutoutActive(c.cutout);

/** Does the project need the person finder at all (a cut-out, or text behind the person)? */
export function projectNeedsMask(clips: Pick<Clip, "type" | "cutout" | "text">[]): boolean {
  return clips.some((c) => clipNeedsMask(c) || (c.type === "text" && !!(c.text as TextSpec | undefined)?.behind));
}

/**
 * Person confidence (0..1 per pixel) to mask alpha: a gentle S-curve so edges are clean but
 * soft, and stray low-confidence specks disappear.
 */
export function maskAlpha(conf: number): number {
  const v = (conf - 0.35) / 0.35;
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return Math.round(c * c * (3 - 2 * c) * 255);
}

/** Fill RGBA (white, alpha from confidence) from a confidence array. */
export function confidenceToRgba(conf: ArrayLike<number>, out: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0, j = 0; i < conf.length; i++, j += 4) {
    out[j] = 255;
    out[j + 1] = 255;
    out[j + 2] = 255;
    out[j + 3] = maskAlpha(conf[i]);
  }
  return out;
}
