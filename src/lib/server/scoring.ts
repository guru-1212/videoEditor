import { toneOfRgb } from "../engine/tone";
import type { AssetScore } from "../engine/types";

/**
 * "AI" media scoring from a small RGB thumbnail:
 *  - sharpness: variance of the Laplacian (blurry photos score low)
 *  - brightness: mean luma
 *  - colourfulness: Hasler–Süsstrunk metric
 *  - focal point: centroid of the most detailed regions (motion zooms aim here)
 *  - overall: weighted blend, used to put the best shots on the drop
 */
export function scoreRgb(rgb: Buffer | Uint8Array, w: number, h: number): AssetScore {
  const n = w * h;
  const luma = new Float32Array(n);
  let sumL = 0;
  let sumRg = 0;
  let sumYb = 0;
  let sumRg2 = 0;
  let sumYb2 = 0;
  let r0 = 0;
  let g0 = 0;
  let b0 = 0;
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[i] = l;
    sumL += l;
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    sumRg += rg;
    sumYb += yb;
    sumRg2 += rg * rg;
    sumYb2 += yb * yb;
    r0 += r;
    g0 += g;
    b0 += b;
  }
  const meanRg = sumRg / n;
  const meanYb = sumYb / n;
  const stdRg = Math.sqrt(Math.max(0, sumRg2 / n - meanRg * meanRg));
  const stdYb = Math.sqrt(Math.max(0, sumYb2 / n - meanYb * meanYb));
  const colorfulness = Math.sqrt(stdRg ** 2 + stdYb ** 2) + 0.3 * Math.sqrt(meanRg ** 2 + meanYb ** 2);

  // Laplacian variance + per-cell detail energy for the focal point.
  const G = 4;
  const cells = new Float64Array(G * G);
  let lapSum = 0;
  let lapSum2 = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = luma[i - w] + luma[i + w] + luma[i - 1] + luma[i + 1] - 4 * luma[i];
      lapSum += lap;
      lapSum2 += lap * lap;
      count++;
      const cx = Math.min(G - 1, Math.floor((x / w) * G));
      const cy = Math.min(G - 1, Math.floor((y / h) * G));
      cells[cy * G + cx] += Math.abs(lap);
    }
  }
  const lapMean = lapSum / Math.max(1, count);
  const lapVar = lapSum2 / Math.max(1, count) - lapMean * lapMean;

  // Focal point: weighted centroid of the top detail cells, pulled slightly to centre.
  const ranked = [...cells].map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v).slice(0, 4);
  let fx = 0;
  let fy = 0;
  let wsum = 0;
  for (const { v, i } of ranked) {
    fx += ((i % G) + 0.5) / G * v;
    fy += (Math.floor(i / G) + 0.5) / G * v;
    wsum += v;
  }
  const focusX = wsum > 0 ? 0.5 + (fx / wsum - 0.5) * 0.8 : 0.5;
  const focusY = wsum > 0 ? 0.5 + (fy / wsum - 0.5) * 0.8 : 0.45;

  const brightness = sumL / n / 255;
  const sharpness = Math.min(1, Math.sqrt(Math.max(0, lapVar)) / 40);
  const colorNorm = Math.min(1, colorfulness / 110);
  const exposure = 1 - Math.min(1, Math.abs(brightness - 0.5) * 1.8);
  const overall = Math.max(0, Math.min(1, 0.45 * sharpness + 0.3 * colorNorm + 0.25 * exposure));
  const hex = (v: number) => Math.round(v / n).toString(16).padStart(2, "0");
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    sharpness: round(sharpness),
    brightness: round(brightness),
    tone: toneOfRgb(rgb),
    colorfulness: round(colorNorm),
    focusX: round(focusX),
    focusY: round(focusY),
    overall: round(overall),
    dominant: `#${hex(r0)}${hex(g0)}${hex(b0)}`,
  };
}
