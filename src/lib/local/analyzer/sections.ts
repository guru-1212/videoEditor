/**
 * Structural segmentation and section labelling (port of reel_analyzer/sections.py, including
 * librosa.feature.mfcc, librosa.util.sync and librosa.segment.agglomerative, i.e. scikit-learn's
 * Ward clustering with a temporal-chain connectivity).
 */
import { argmax, mean, pyRound, roundHalfEven } from "./dsp";

export const MIN_SECTION_S = 4.0;

export interface Section {
  start: number;
  end: number;
  energy: number;
  label: string;
}

export function sectionK(duration: number): number {
  return Math.trunc(Math.min(8, Math.max(2, roundHalfEven(duration / 20.0))));
}

/** First 13 orthonormal DCT-II coefficients of each frame (librosa.feature.mfcc(S=mel_db)). */
function mfcc(melDb: Float64Array, nFrames: number, nMels: number, nMfcc = 13): Float64Array {
  const basis = new Float64Array(nMfcc * nMels);
  for (let k = 0; k < nMfcc; k++) {
    const scale = k === 0 ? Math.sqrt(1 / nMels) : Math.sqrt(2 / nMels);
    for (let m = 0; m < nMels; m++) basis[k * nMels + m] = scale * Math.cos((Math.PI * k * (2 * m + 1)) / (2 * nMels));
  }
  const out = new Float64Array(nFrames * nMfcc);
  for (let t = 0; t < nFrames; t++) {
    const base = t * nMels;
    for (let k = 0; k < nMfcc; k++) {
      let s = 0;
      const b = k * nMels;
      for (let m = 0; m < nMels; m++) s += basis[b + m] * melDb[base + m];
      out[t * nMfcc + k] = s;
    }
  }
  return out;
}

/** z-score each row of a frame-major (nFrames x dim) matrix in place. */
function zrows(x: Float64Array, nFrames: number, dim: number): void {
  for (let d = 0; d < dim; d++) {
    let s = 0;
    for (let t = 0; t < nFrames; t++) s += x[t * dim + d];
    const m = s / nFrames;
    let v = 0;
    for (let t = 0; t < nFrames; t++) v += (x[t * dim + d] - m) ** 2;
    const sd = Math.sqrt(v / nFrames) + 1e-6;
    for (let t = 0; t < nFrames; t++) x[t * dim + d] = (x[t * dim + d] - m) / sd;
  }
}

function medianOf(buf: Float64Array, len: number): number {
  const s = buf.subarray(0, len).sort();
  const h = len >> 1;
  return len % 2 ? s[h] : 0.5 * (s[h - 1] + s[h]);
}

/**
 * Ward agglomerative clustering of the columns with chain connectivity; returns the start
 * index of every resulting (contiguous) cluster, like librosa.segment.agglomerative.
 */
export function agglomerative(data: Float64Array, nCols: number, dim: number, k: number): number[] {
  if (k >= nCols) return Array.from({ length: nCols }, (_, i) => i);
  const nNodes = 2 * nCols - 1;
  const count = new Float64Array(nNodes);
  const sums = new Float64Array(nNodes * dim);
  const start = new Int32Array(nNodes);
  const left = new Int32Array(nNodes).fill(-1); // neighbouring active cluster ids
  const right = new Int32Array(nNodes).fill(-1);
  const used = new Uint8Array(nNodes);
  for (let i = 0; i < nCols; i++) {
    count[i] = 1;
    for (let d = 0; d < dim; d++) sums[i * dim + d] = data[i * dim + d];
    start[i] = i;
    left[i] = i - 1;
    right[i] = i + 1 < nCols ? i + 1 : -1;
    used[i] = 1;
  }
  const ward = (a: number, b: number): number => {
    const na = count[a];
    const nb = count[b];
    let pa = 0;
    for (let d = 0; d < dim; d++) pa += (sums[a * dim + d] / na - sums[b * dim + d] / nb) ** 2;
    return pa * ((na * nb) / (na + nb));
  };
  // binary min-heap of (inertia, row, col), ordered lexicographically like Python tuples
  const hv: number[] = [];
  const hr: number[] = [];
  const hc: number[] = [];
  const less = (i: number, j: number) => hv[i] < hv[j] || (hv[i] === hv[j] && (hr[i] < hr[j] || (hr[i] === hr[j] && hc[i] < hc[j])));
  const swap = (i: number, j: number) => {
    [hv[i], hv[j]] = [hv[j], hv[i]];
    [hr[i], hr[j]] = [hr[j], hr[i]];
    [hc[i], hc[j]] = [hc[j], hc[i]];
  };
  const push = (v: number, r: number, c: number) => {
    hv.push(v);
    hr.push(r);
    hc.push(c);
    let i = hv.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(i, p)) break;
      swap(i, p);
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const r = hr[0];
    const c = hc[0];
    const last = hv.length - 1;
    swap(0, last);
    hv.pop();
    hr.pop();
    hc.pop();
    let i = 0;
    for (;;) {
      const a = 2 * i + 1;
      const b = a + 1;
      let m = i;
      if (a < hv.length && less(a, m)) m = a;
      if (b < hv.length && less(b, m)) m = b;
      if (m === i) break;
      swap(i, m);
      i = m;
    }
    return [r, c];
  };
  for (let i = 1; i < nCols; i++) push(ward(i, i - 1), i, i - 1);

  const merges = nCols - k;
  for (let step = 0; step < merges; step++) {
    let i = -1;
    let j = -1;
    while (hv.length) {
      [i, j] = pop();
      if (used[i] && used[j]) break;
    }
    const node = nCols + step;
    count[node] = count[i] + count[j];
    for (let d = 0; d < dim; d++) sums[node * dim + d] = sums[i * dim + d] + sums[j * dim + d];
    used[i] = 0;
    used[j] = 0;
    used[node] = 1;
    const [a, b] = start[i] < start[j] ? [i, j] : [j, i];
    start[node] = start[a];
    left[node] = left[a];
    right[node] = right[b];
    if (left[node] >= 0) right[left[node]] = node;
    if (right[node] >= 0) left[right[node]] = node;
    const nbrs = [left[node], right[node]].filter((x) => x >= 0).sort((x, y) => x - y);
    for (const c of nbrs) push(ward(node, c), node, c);
  }
  const starts: number[] = [];
  for (let i = 0; i < nNodes; i++) if (used[i]) starts.push(start[i]);
  return starts.sort((x, y) => x - y);
}

/**
 * Candidate boundary times (excluding 0 and duration) from agglomerative clustering of
 * beat-synchronous chroma + MFCC + loudness features.
 */
export function segmentBoundaries(
  chroma: Float64Array,
  melDb: Float64Array,
  rms: Float64Array,
  nFrames: number,
  nMels: number,
  sr: number,
  hop: number,
  beatTimes: number[],
  duration: number,
): number[] {
  const toFrame = (t: number) => Math.floor(Math.trunc(t * sr) / hop);
  let times: number[];
  if (beatTimes.length >= 8) times = beatTimes;
  else {
    times = [];
    for (let k = 1; 0.5 * k < duration; k++) times.push(0.5 * k);
  }
  const set = new Set<number>();
  for (const t of times) set.add(Math.min(nFrames - 1, Math.max(1, toFrame(t))));
  const syncFrames = Array.from(set).sort((a, b) => a - b);
  if (syncFrames.length < 4) return [];

  const mf = mfcc(melDb, nFrames, nMels);
  const loud = new Float64Array(nFrames);
  let mx = 0;
  for (let t = 0; t < nFrames; t++) {
    loud[t] = Math.abs(rms[t] + 1e-6);
    if (loud[t] > mx) mx = loud[t];
  }
  // amplitude_to_db(ref=np.max, amin=1e-5, top_db=80)
  const off = 20 * Math.log10(Math.max(1e-5, mx));
  let lmax = -Infinity;
  for (let t = 0; t < nFrames; t++) {
    loud[t] = 20 * Math.log10(Math.max(1e-5, loud[t])) - off;
    if (loud[t] > lmax) lmax = loud[t];
  }
  for (let t = 0; t < nFrames; t++) if (loud[t] < lmax - 80) loud[t] = lmax - 80;

  const chr = Float64Array.from(chroma.subarray(0, nFrames * 12));
  zrows(chr, nFrames, 12);
  zrows(mf, nFrames, 13);
  zrows(loud, nFrames, 1);
  const dim = 12 + 13 + 6;
  const feats = new Float64Array(nFrames * dim);
  for (let t = 0; t < nFrames; t++) {
    const o = t * dim;
    for (let c = 0; c < 12; c++) feats[o + c] = chr[t * 12 + c];
    for (let c = 0; c < 13; c++) feats[o + 12 + c] = mf[t * 13 + c];
    for (let c = 0; c < 6; c++) feats[o + 25 + c] = loud[t];
  }

  // util.sync(..., aggregate=np.median, pad=True): slices [0, f0), [f0, f1), ..., [fN, nFrames)
  const edges = [0, ...syncFrames, nFrames];
  const nCols = edges.length - 1;
  const synced = new Float64Array(nCols * dim);
  const buf = new Float64Array(nFrames);
  for (let j = 0; j < nCols; j++) {
    const a = edges[j];
    const b = edges[j + 1];
    for (let d = 0; d < dim; d++) {
      for (let t = a; t < b; t++) buf[t - a] = feats[t * dim + d];
      synced[j * dim + d] = medianOf(buf, b - a);
    }
  }
  const k = Math.min(sectionK(duration), nCols - 1);
  if (k < 2) return [];
  const colT = [0.0, ...syncFrames.map((f) => (f * hop) / sr), duration];

  const starts = agglomerative(synced, nCols, dim, Math.min(k + 3, nCols - 1));
  const segs: [number, number][] = starts.map((a, i) => [a, i + 1 < starts.length ? starts[i + 1] : nCols]);

  const centroid = (s: [number, number]) => {
    const c = new Float64Array(dim);
    for (let j = s[0]; j < s[1]; j++) for (let d = 0; d < dim; d++) c[d] += synced[j * dim + d];
    for (let d = 0; d < dim; d++) c[d] /= s[1] - s[0];
    return c;
  };
  const dist = (i: number, j: number) => {
    const a = centroid(segs[i]);
    const b = centroid(segs[j]);
    let s = 0;
    for (let d = 0; d < dim; d++) s += (a[d] - b[d]) ** 2;
    return Math.sqrt(s);
  };

  while (segs.length > 1) {
    const lens = segs.map(([a, b]) => colT[b] - colT[a]);
    let i = argmax(lens.map((x) => -x));
    let j: number;
    if (lens[i] < MIN_SECTION_S) {
      if (i === 0) j = 1;
      else if (i === segs.length - 1) j = i - 1;
      else j = dist(i, i - 1) <= dist(i, i + 1) ? i - 1 : i + 1;
    } else if (segs.length > k) {
      const d: number[] = [];
      for (let m = 0; m < segs.length - 1; m++) d.push(dist(m, m + 1));
      i = argmax(d.map((x) => -x));
      j = i + 1;
    } else break;
    const a = Math.min(i, j);
    const b = Math.max(i, j);
    segs[a] = [segs[a][0], segs[b][1]];
    segs.splice(b, 1);
  }
  return segs.slice(1).map(([a]) => colT[a]);
}

/** Times where loudness changes sharply and stays changed (builds, drops, breakdowns). */
export function energyBoundaries(energy: Float64Array, hopS: number, duration: number, windowS = 4.0, threshold = 0.05): number[] {
  const n = energy.length;
  const w = roundHalfEven(windowS / hopS);
  if (n < 2 * w + 1 || duration < 2 * MIN_SECTION_S) return [];
  const c = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) c[i + 1] = c[i] + Math.sqrt(Math.min(1, Math.max(0, energy[i])));
  const m = n - 2 * w;
  const nov = new Float64Array(m);
  for (let p = 0; p < m; p++) {
    const idx = p + w;
    const after = (c[idx + w] - c[idx]) / w;
    const before = (c[idx] - c[idx - w]) / w;
    nov[p] = Math.abs(after - before);
  }
  const sorted = Float64Array.from(nov).sort();
  const med = m % 2 ? sorted[m >> 1] : 0.5 * (sorted[(m >> 1) - 1] + sorted[m >> 1]);
  const thr = Math.max(threshold, 6.0 * med);
  const minGap = roundHalfEven(MIN_SECTION_S / hopS);
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => nov[b] - nov[a] || a - b);
  const picks: number[] = [];
  for (const i of order) {
    if (nov[i] < thr) break;
    if (picks.every((p) => Math.abs(i - p) >= minGap)) picks.push(i);
  }
  return picks.map((p) => (p + w) * hopS).sort((a, b) => a - b);
}

export function mergeBoundaries(primary: number[], secondary: number[], minDist = 2.0): number[] {
  const out = [...primary];
  for (const b of secondary) if (primary.every((p) => Math.abs(b - p) >= minDist)) out.push(b);
  return out.sort((a, b) => a - b);
}

export function snapToDownbeats(bounds: number[], downbeats: number[], maxDist: number): number[] {
  if (!downbeats.length) return bounds;
  return bounds.map((b) => {
    let i = 0;
    for (let k = 1; k < downbeats.length; k++) if (Math.abs(downbeats[k] - b) < Math.abs(downbeats[i] - b)) i = k;
    return Math.abs(downbeats[i] - b) <= maxDist ? downbeats[i] : b;
  });
}

function meanEnergy(energy: Float64Array, hopS: number, start: number, end: number): number {
  const a = Math.floor(start / hopS);
  const b = Math.max(a + 1, Math.ceil(end / hopS));
  const lo = Math.max(0, Math.min(a, energy.length));
  const hi = Math.max(lo, Math.min(b, energy.length));
  return hi > lo ? mean(energy, lo, hi) : 0;
}

/** Tile [0, duration] with sections, merging ones shorter than minLen, then label them. */
export function buildSections(bounds: number[], duration: number, energy: Float64Array, hopS: number, minLen = MIN_SECTION_S): Section[] {
  if (duration <= 0) return [];
  const inner = Array.from(new Set(bounds.filter((b) => b > 0 && b < duration).map((b) => pyRound(b, 3)))).sort((a, b) => a - b);
  const edges = [0, ...inner, pyRound(duration, 3)];
  while (edges.length > 2) {
    const lens = edges.slice(1).map((e, i) => e - edges[i]);
    const i = argmax(lens.map((x) => -x));
    if (lens[i] >= minLen) break;
    const n = lens.length;
    let drop: number;
    if (i === 0) drop = 1;
    else if (i === n - 1) drop = n - 1;
    else {
      const e = meanEnergy(energy, hopS, edges[i], edges[i + 1]);
      const ePrev = meanEnergy(energy, hopS, edges[i - 1], edges[i]);
      const eNext = meanEnergy(energy, hopS, edges[i + 1], edges[i + 2]);
      drop = Math.abs(e - ePrev) <= Math.abs(e - eNext) ? i : i + 1;
    }
    edges.splice(drop, 1);
  }
  const sections: Section[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    sections.push({ start: edges[i], end: edges[i + 1], energy: meanEnergy(energy, hopS, edges[i], edges[i + 1]), label: "verse" });
  }
  const labels = labelSections(
    sections.map((s) => s.energy),
    sections.map((s) => s.end - s.start),
  );
  sections.forEach((s, i) => (s.label = labels[i]));
  return sections;
}

function weightedMedian(values: number[], weights: number[]): number {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b] || a - b);
  const cum: number[] = [];
  let s = 0;
  for (const i of order) {
    s += weights[i];
    cum.push(s);
  }
  const half = 0.5 * s;
  let k = 0;
  while (k < cum.length - 1 && cum[k] < half) k++;
  return values[order[k]];
}

/** Label sections from position and relative energy (duration-weighted median). */
export function labelSections(energies: number[], durations?: number[]): string[] {
  const n = energies.length;
  if (!n) return [];
  const e = energies;
  const w = durations ? durations.map((d) => Math.max(d, 1e-6)) : energies.map(() => 1);
  const med = weightedMedian(e, w);
  const top = Math.max(...e);
  const bottom = Math.min(...e);
  if (n === 1 || top - bottom < 0.1) return new Array<string>(n).fill("verse");
  const margin = Math.max(0.03, 0.1 * med);
  const high = e.map((v) => v >= med && v >= 0.88 * top);
  const low = e.map((v) => v < med - margin);
  const labels = new Array<string>(n).fill("verse");
  for (let i = 0; i < n; i++) {
    if (high[i]) {
      const jump = i > 0 && !high[i - 1] && (e[i] - e[i - 1] > 0.25 || e[i] >= 1.15 * e[i - 1]);
      labels[i] = jump ? "drop" : "chorus";
    }
  }
  let i = 0;
  while (i < n) {
    if (!low[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && low[j + 1]) j++;
    if (i > 0 && j < n - 1 && high[i - 1] && high[j + 1]) {
      const around = 0.5 * (e[i - 1] + e[j + 1]);
      for (let m = i; m <= j; m++) labels[m] = e[m] < 0.5 * around ? "breakdown" : "bridge";
    }
    i = j + 1;
  }
  if (low[0]) labels[0] = "intro";
  if (low[n - 1]) labels[n - 1] = "outro";
  return labels;
}
