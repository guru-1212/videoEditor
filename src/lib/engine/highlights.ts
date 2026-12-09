/**
 * Video highlights: find the best moments inside a video.
 *
 * `analyzeFrames` turns small RGB frames sampled through a video into per-moment scores
 * (sharpness, exposure, colour, movement) and detects hard shot changes. `pickMoment` then
 * chooses where a clip of a given length should start: an interesting, single-shot stretch
 * whose amount of movement suits the music, and that hasn't been used yet in this reel.
 *
 * Pure functions (no FFmpeg, no DOM) so they run in the worker, the browser and tests.
 */
import type { VideoHighlights } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * p)))];
}

/**
 * @param rgb    `count` frames of `w`×`h` RGB24 pixels, back to back
 * @param hop    seconds between frames
 */
export function analyzeFrames(rgb: Uint8Array, w: number, h: number, count: number, hop: number): VideoHighlights {
  const n = w * h;
  const sharp: number[] = [];
  const luma: number[] = [];
  const color: number[] = [];
  const diff: number[] = [];
  const histDiff: number[] = [];
  let prev: Float32Array | null = null;
  let prevHist: Float32Array | null = null;

  for (let f = 0; f < count; f++) {
    const base = f * n * 3;
    const l = new Float32Array(n);
    const hist = new Float32Array(16);
    let sumL = 0;
    let sumRg = 0;
    let sumYb = 0;
    let sumRg2 = 0;
    let sumYb2 = 0;
    for (let i = 0; i < n; i++) {
      const r = rgb[base + i * 3];
      const g = rgb[base + i * 3 + 1];
      const b = rgb[base + i * 3 + 2];
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      l[i] = y;
      sumL += y;
      hist[Math.min(15, y >> 4)]++;
      const rg = r - g;
      const yb = 0.5 * (r + g) - b;
      sumRg += rg;
      sumYb += yb;
      sumRg2 += rg * rg;
      sumYb2 += yb * yb;
    }
    // Sharpness: variance of the Laplacian.
    let lap = 0;
    let lap2 = 0;
    let cnt = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = l[i - w] + l[i + w] + l[i - 1] + l[i + 1] - 4 * l[i];
        lap += v;
        lap2 += v * v;
        cnt++;
      }
    }
    const lapMean = lap / Math.max(1, cnt);
    sharp.push(Math.min(1, Math.sqrt(Math.max(0, lap2 / Math.max(1, cnt) - lapMean * lapMean)) / 40));
    luma.push(sumL / n / 255);
    const mRg = sumRg / n;
    const mYb = sumYb / n;
    const cf = Math.sqrt(Math.max(0, sumRg2 / n - mRg * mRg) + Math.max(0, sumYb2 / n - mYb * mYb)) + 0.3 * Math.sqrt(mRg * mRg + mYb * mYb);
    color.push(Math.min(1, cf / 110));
    for (let k = 0; k < 16; k++) hist[k] /= n;

    if (prev && prevHist) {
      let d = 0;
      for (let i = 0; i < n; i++) d += Math.abs(l[i] - prev[i]);
      diff.push(d / n / 255);
      let hd = 0;
      for (let k = 0; k < 16; k++) hd += Math.abs(hist[k] - prevHist[k]);
      histDiff.push(hd / 2); // 0..1
    } else {
      diff.push(0);
      histDiff.push(0);
    }
    prev = l;
    prevHist = hist;
  }

  // Shot changes: the picture and its tonal distribution both jump at once.
  const typical = percentile(diff.slice(1), 0.6);
  const scenes: number[] = [];
  const isCut: boolean[] = diff.map(() => false);
  for (let f = 1; f < count; f++) {
    if (diff[f] > Math.max(0.12, typical * 3) && histDiff[f] > 0.25) {
      isCut[f] = true;
      // The cut happened somewhere between the two samples.
      scenes.push(r3((f - 0.5) * hop));
    }
  }

  // Movement, without the spikes caused by shot changes, relative to this video.
  const moving = diff.map((d, f) => (isCut[f] || f === 0 ? (diff[f + 1] && !isCut[f + 1] ? diff[f + 1] : (diff[f - 1] ?? 0)) : d));
  const ref = Math.max(0.04, percentile(moving, 0.9));
  const motion = moving.map((d) => clamp(d / ref, 0, 1));

  const raw = sharp.map((s, f) => {
    const exposure = 1 - Math.min(1, Math.abs(luma[f] - 0.5) * 1.8);
    const m = motion[f];
    // Some movement is more interesting than none; violent movement is usually blur or shake.
    const movementGood = m < 0.6 ? 0.3 + m * 1.17 : 1 - (m - 0.6) * 0.8;
    return 0.4 * s + 0.2 * exposure + 0.15 * color[f] + 0.25 * movementGood;
  });
  // Light smoothing so single odd frames don't decide.
  const score = raw.map((v, f) => {
    const a = raw[f - 1] ?? v;
    const b = raw[f + 1] ?? v;
    return r3(clamp(0.25 * a + 0.5 * v + 0.25 * b, 0, 1));
  });

  return { hop: r3(hop), score, motion: motion.map(r3), luma: luma.map(r3), scenes };
}

/** Mean score/motion/brightness of the moments between a and b seconds. */
export function windowStats(h: VideoHighlights, a: number, b: number): { score: number; motion: number; luma: number } {
  const N = h.score.length;
  if (!N || h.hop <= 0) return { score: 0.5, motion: 0.5, luma: 0.5 };
  const i0 = clamp(Math.floor(a / h.hop), 0, N - 1);
  const i1 = clamp(Math.max(i0 + 1, Math.ceil(b / h.hop)), i0 + 1, N);
  let s = 0;
  let m = 0;
  let l = 0;
  for (let i = i0; i < i1; i++) {
    s += h.score[i];
    m += h.motion[i] ?? 0.5;
    l += h.luma[i] ?? 0.5;
  }
  const k = i1 - i0;
  return { score: s / k, motion: m / k, luma: l / k };
}

export function hasHighlights(h: VideoHighlights | undefined): h is VideoHighlights {
  return !!h && h.hop > 0 && h.score.length >= 2;
}

/**
 * Choose where a `need`-second excerpt of a `videoDuration`-second video should start.
 *
 * @param energy      0..1 music energy of the slot: loud parts prefer moving shots, quiet parts calm ones
 * @param used        source ranges already used in this reel (avoided)
 * @param pickIndex   seeded weighted choice among the best few candidates
 * @param after       prefer starting after this source time (keeps a single video in story order)
 */
export function pickMoment(
  h: VideoHighlights,
  videoDuration: number,
  need: number,
  energy: number,
  used: [number, number][],
  pickIndex: (weights: number[]) => number,
  after?: number,
): { start: number; luma: number } {
  const maxStart = Math.max(0, videoDuration - need);
  const steps = Math.min(240, Math.max(1, Math.ceil(maxStart / Math.max(0.1, h.hop / 2))));
  const want = 0.25 + clamp(energy, 0, 1) * 0.6;
  const cands: { start: number; v: number; luma: number }[] = [];
  for (let k = 0; k <= steps; k++) {
    const s = maxStart <= 0 ? 0 : (maxStart * k) / steps;
    const e = s + need;
    const st = windowStats(h, s, e);
    let v = 0.7 * st.score + 0.3 * (1 - Math.abs(st.motion - want));
    // A shot change inside the excerpt looks like an accidental extra cut.
    v -= 0.22 * h.scenes.filter((t) => t > s + 0.12 && t < e - 0.12).length;
    let overlap = 0;
    for (const [u0, u1] of used) overlap += Math.max(0, Math.min(e, u1) - Math.max(s, u0));
    v -= 0.9 * (overlap / Math.max(0.01, need));
    // The first moments of a recording are often a shaky start.
    if (s < 0.2 && maxStart > 0.6) v -= 0.04;
    if (after != null && s >= after - 0.05) v += 0.06;
    cands.push({ start: s, v, luma: st.luma });
    if (maxStart <= 0) break;
  }
  cands.sort((a, b) => b.v - a.v);
  const best = cands[0].v;
  const top = cands.filter((c) => c.v >= best - 0.08).slice(0, 4);
  const choice = top[pickIndex(top.map((c) => Math.exp((c.v - best) / 0.03)))] ?? cands[0];
  return { start: r3(choice.start), luma: r3(choice.luma) };
}
