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

/** Brightness 0..1 of RGBA pixels. */
export function lumaOf(rgba: ArrayLike<number>): Float32Array {
  const out = new Float32Array(rgba.length >> 2);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114) / 255;
  return out;
}

/** The mean around every pixel (a square of `r` pixels each way, smaller at the borders). */
function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const mid = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let n = 0;
    for (let x = 0; x < Math.min(r, w); x++, n++) sum += src[row + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) {
        sum += src[row + x + r];
        n++;
      }
      if (x - r - 1 >= 0) {
        sum -= src[row + x - r - 1];
        n--;
      }
      mid[row + x] = sum / n;
    }
  }
  const sums = new Float32Array(w);
  let n = 0;
  const line = (y: number, k: number) => {
    for (let x = 0; x < w; x++) sums[x] += k * mid[y * w + x];
    n += k;
  };
  for (let y = 0; y < Math.min(r, h); y++) line(y, 1);
  for (let y = 0; y < h; y++) {
    if (y + r < h) line(y + r, 1);
    if (y - r - 1 >= 0) line(y - r - 1, -1);
    for (let x = 0; x < w; x++) out[y * w + x] = sums[x] / n;
  }
  return out;
}

/**
 * A finder's rough outline (w x h) made fine (W x H): the edge moves to where the picture itself has one
 * (hair, a shoulder), and is soft where it has none. A "fast guided filter": near the outline the mask
 * is written as a * brightness + b, worked out small and then used on the big picture.
 */
export function refineMask(conf: Float32Array, small: Float32Array, w: number, h: number, big: Float32Array, W: number, H: number): Uint8ClampedArray {
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.009));
  const n = w * h;
  const [ip, ii] = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    ip[i] = small[i] * conf[i];
    ii[i] = small[i] * small[i];
  }
  const [mi, mp, mip, mii] = [small, conf, ip, ii].map((v) => boxMean(v, w, h, r));
  const [a, b] = [ip, ii];
  for (let i = 0; i < n; i++) {
    a[i] = (mip[i] - mi[i] * mp[i]) / (mii[i] - mi[i] * mi[i] + 0.0015);
    b[i] = mp[i] - a[i] * mi[i];
  }
  const [A, B] = [boxMean(a, w, h, r), boxMean(b, w, h, r)];
  const out = new Uint8ClampedArray(W * H * 4).fill(255);
  // Away from the outline there is nothing to work out: 0 = outside, 1 = inside, 2 = near the outline.
  const kind = new Uint8Array(n);
  for (let i = 0; i < n; i++) kind[i] = Math.abs(A[i]) > 0.02 ? 2 : B[i] < 0.38 ? 0 : B[i] > 0.9 ? 1 : 2;
  const left = new Int32Array(W);
  const part = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5));
    left[x] = Math.floor(u);
    part[x] = u - left[x];
  }
  for (let y = 0; y < H; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5));
    const y0 = Math.floor(v) * w;
    const y1 = Math.min(h - 1, Math.floor(v) + 1) * w;
    const fy = v - Math.floor(v);
    for (let x = 0, i = y * W; x < W; x++, i++) {
      const x0 = left[x];
      const x1 = x0 + 1 < w ? x0 + 1 : x0;
      const p = y0 + x0;
      const q = y0 + x1;
      const r2 = y1 + x0;
      const s = y1 + x1;
      const k = kind[p];
      if (k !== 2 && kind[q] === k && kind[r2] === k && kind[s] === k) {
        if (k === 0) out[i * 4 + 3] = 0;
        continue;
      }
      const fx = part[x];
      const a0 = A[p] + (A[q] - A[p]) * fx;
      const b0 = B[p] + (B[q] - B[p]) * fx;
      const a1 = a0 + (A[r2] + (A[s] - A[r2]) * fx - a0) * fy;
      const b1 = b0 + (B[r2] + (B[s] - B[r2]) * fx - b0) * fy;
      // A little inside the outline: a strip of the old wall round the hair would shine in the new light.
      const c = Math.min(1, Math.max(0, (a1 * big[i] + b1 - 0.42) / 0.44));
      out[i * 4 + 3] = c * c * (3 - 2 * c) * 255;
    }
  }
  return out;
}
