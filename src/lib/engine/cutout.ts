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

/** Does this layer need the whole body, arms and feet too (a light behind it shows every hole)? */
export const needsWhole = (c: Pick<Clip, "type" | "fx">) => c.type === "fx" && c.fx?.kind === "beatGlow" && !c.fx.off;

/** Does the project need the person finder at all (a cut-out, or text behind the person)? */
export function projectNeedsMask(clips: Pick<Clip, "type" | "cutout" | "text" | "fx">[]): boolean {
  return clips.some((c) => clipNeedsMask(c) || needsWhole(c) || (c.type === "text" && !!(c.text as TextSpec | undefined)?.behind));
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

/**
 * Two finders' confidence as one: `pose` knows arms and feet, `near` has the finer edges but also takes
 * things the person holds or that move by. So `near` only counts on and close to the pose's body.
 */
export function joinBodies(near: ArrayLike<number>, pose: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  // How far from the body: the pose on a coarse grid, one cell wider all round.
  const cell = Math.max(2, Math.round(Math.min(w, h) * 0.05));
  const [gw, gh] = [Math.ceil(w / cell), Math.ceil(h / cell)];
  const grid = new Float32Array(gw * gh);
  let any = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (pose[y * w + x] > 0.5) {
        any = true;
        const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)];
        for (let j = Math.max(0, cy - 1); j <= Math.min(gh - 1, cy + 1); j++) for (let i = Math.max(0, cx - 1); i <= Math.min(gw - 1, cx + 1); i++) grid[j * gw + i] = 1;
      }
  const at = (i: number, j: number) => grid[Math.min(gh - 1, Math.max(0, j)) * gw + Math.min(gw - 1, Math.max(0, i))];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (!any) {
        out[k] = near[k];
        continue;
      }
      const [u, v] = [(x + 0.5) / cell - 0.5, (y + 0.5) / cell - 0.5];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [a, b] = [u - i, v - j];
      const close = (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
      out[k] = Math.max(pose[k], near[k] * close);
    }
  return out;
}
