/**
 * Tempo, beat grid, meter/downbeat and onset analysis
 * (port of reel_analyzer/rhythm.py plus the librosa routines it relies on:
 * feature.tempo, beat.beat_track, onset.onset_detect / util.peak_pick).
 */
import {
  argmax,
  autocorrelate,
  hannPeriodic,
  hanningSymmetric,
  maxOf,
  mean,
  median,
  medianFilterNearest,
  nextPow2,
  percentile,
  RealFFT,
  roundHalfEven,
  std,
  uniformFilterNearest,
} from "./dsp";
import type { Features } from "./features";

export const BPM_MIN = 70.0;
export const BPM_MAX = 180.0;

export const fps = (feat: Features): number => feat.sr / feat.hop;
export const frameTime = (feat: Features, f: number): number => (f * feat.hop) / feat.sr;

/** librosa.time_to_frames: floor(int(t * sr) / hop), clipped to the envelope. */
export function timeFrame(feat: Features, t: number): number {
  const f = Math.floor(Math.trunc(t * feat.sr) / feat.hop);
  return Math.min(feat.n - 1, Math.max(0, f));
}

/* ------------------------------------------------------------------ */
/* tempo                                                               */
/* ------------------------------------------------------------------ */

export function foldTempo(bpm: number, lo = BPM_MIN, hi = BPM_MAX): number {
  if (!Number.isFinite(bpm) || bpm <= 0) return 0;
  while (bpm < lo) bpm *= 2;
  while (bpm > hi) bpm /= 2;
  return bpm;
}

function parabolicPeak(x: ArrayLike<number>, i: number): number {
  if (i <= 0 || i >= x.length - 1) return i;
  const a = x[i - 1];
  const b = x[i];
  const c = x[i + 1];
  const denom = a - 2 * b + c;
  if (denom >= 0) return i;
  return i + (0.5 * (a - c)) / denom;
}

function refinePeriod(ac: Float64Array, lag: number, multiples: number[] = [4, 3, 2, 1]): number | null {
  for (const m of multiples) {
    const centre = lag * m;
    const lo = Math.floor(centre - 0.1 * lag);
    const hi = Math.ceil(centre + 0.1 * lag);
    if (lo < 1 || hi >= ac.length - 1) continue;
    const i = argmax(ac, lo, hi + 1);
    if (i === lo || i === hi) continue;
    return parabolicPeak(ac, i) / m;
  }
  return null;
}

function autocorrNorm(env: ArrayLike<number>, maxSize: number): Float64Array {
  const m = mean(env);
  const x = new Float64Array(env.length);
  for (let i = 0; i < x.length; i++) x[i] = env[i] - m;
  const ac = autocorrelate(x, maxSize);
  if (ac[0] > 0) {
    const a0 = ac[0];
    for (let i = 0; i < ac.length; i++) ac[i] /= a0;
  }
  return ac;
}

/**
 * librosa.feature.tempo(onset_envelope, sr, hop_length, start_bpm) with the defaults used here:
 * 8 s autocorrelation tempogram (Hann, linear-ramp centring, max-normalized), mean over time,
 * log-normal prior around start_bpm (std 1 octave), tempi >= 320 BPM excluded.
 */
export function librosaTempo(env: Float64Array, sr: number, hop: number, startBpm: number): number {
  const n = env.length;
  const win = Math.floor(Math.trunc(8.0 * sr) / hop);
  const pad = win >> 1;
  const padded = new Float64Array(n + 2 * pad);
  const e0 = env[0];
  const e1 = env[n - 1];
  for (let i = 0; i < pad; i++) {
    padded[i] = (e0 * i) / pad; // linspace(0, e0, pad, endpoint=False)
    padded[n + 2 * pad - 1 - i] = (e1 * i) / pad;
  }
  padded.set(env, pad);
  const w = hannPeriodic(win);
  const size = nextPow2(2 * win - 1);
  const fft = new RealFFT(size);
  const bins = (size >> 1) + 1;
  const buf = new Float64Array(size);
  const re = new Float64Array(bins);
  const im = new Float64Array(bins);
  const acc = new Float64Array(win);
  for (let t = 0; t < n; t++) {
    buf.fill(0);
    for (let i = 0; i < win; i++) buf[i] = padded[t + i] * w[i];
    fft.forward(buf, re, im);
    // power spectrum (real, symmetric) -> autocorrelation via a second forward FFT
    for (let k = 0; k < bins; k++) buf[k] = re[k] * re[k] + im[k] * im[k];
    for (let k = 1; k < size >> 1; k++) buf[size - k] = buf[k];
    fft.forward(buf, re, im);
    let mx = 0;
    for (let l = 0; l < win; l++) if (Math.abs(re[l]) > mx) mx = Math.abs(re[l]);
    if (mx > 0) for (let l = 0; l < win; l++) acc[l] += re[l] / mx;
  }
  let best = -1;
  let bestScore = -Infinity;
  for (let k = 1; k < win; k++) {
    const bpm = (60.0 * sr) / (hop * k);
    if (!(bpm < 320.0)) continue;
    const tg = acc[k] / n;
    const prior = -0.5 * (Math.log2(bpm) - Math.log2(startBpm)) ** 2;
    const score = Math.log1p(1e6 * tg) + prior;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best > 0 ? (60.0 * sr) / (hop * best) : Infinity;
}

/** Global tempo (folded to 70-180, sub-frame refined) and autocorrelation periodicity (0..1). */
export function estimateTempo(feat: Features, startBpm = 120.0): [number, number] {
  const env = feat.onsetEnv;
  const coarse = foldTempo(librosaTempo(env, feat.sr, feat.hop, startBpm));
  if (coarse <= 0) return [0, 0];
  const f = fps(feat);
  const lag = (60.0 * f) / coarse;
  const ac = autocorrNorm(env, Math.min(env.length, Math.trunc(lag * 5) + 4));
  const period = refinePeriod(ac, lag) || lag;
  const bpm = foldTempo((60.0 * f) / period);
  const li = roundHalfEven(period);
  const periodicity = li < ac.length ? Math.min(1, Math.max(0, ac[li])) : 0;
  return [bpm, periodicity];
}

/** Local tempo every `step` s from windowed autocorrelation (NaN where no music). */
export function localTempoCurve(
  feat: Features,
  refBpm: number,
  duration: number,
  step = 1.0,
  winS = 8.0,
): { times: Float64Array; bpms: Float64Array } {
  const f = fps(feat);
  const env = feat.onsetEnv;
  const count = Math.max(0, Math.ceil((Math.max(duration, 0) + 1e-9) / step));
  const times = new Float64Array(count);
  const out = new Float64Array(count).fill(NaN);
  const half = Math.trunc((winS * f) / 2);
  const window = hanningSymmetric(2 * half + 1);
  const lagRef = (60.0 * f) / refBpm;
  const lagLo = Math.floor(lagRef / 1.25);
  const lagHi = Math.ceil(lagRef * 1.25);
  for (let k = 0; k < count; k++) {
    const t = k * step;
    times[k] = t;
    const c = roundHalfEven(t * f);
    const a = Math.max(0, c - half);
    const b = Math.min(env.length, c + half + 1);
    if (b - a < 3 * lagHi) continue;
    let act = 0;
    for (let i = a; i < b; i++) act += feat.active[i];
    if (act / (b - a) < 0.5) continue;
    const seg = new Float64Array(b - a);
    for (let i = a; i < b; i++) seg[i - a] = env[i] * window[i - (c - half)];
    const ac = autocorrNorm(seg, Math.min(seg.length, Math.trunc(lagHi * 4.5) + 4));
    if (lagHi + 1 >= ac.length) continue;
    const i = argmax(ac, lagLo, lagHi + 1);
    if (ac[i] <= 0.05) continue;
    const period = refinePeriod(ac, i, [3, 2, 1]) || i;
    out[k] = (60.0 * f) / period;
  }
  return { times, bpms: out };
}

/** Fill NaN by linear interpolation (np.interp), then median + mean smoothing. */
export function smoothCurve(values: Float64Array, size = 5): Float64Array {
  const n = values.length;
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(values[i])) idx.push(i);
  if (!idx.length) return Float64Array.from(values);
  const v = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i <= idx[0]) v[i] = values[idx[0]];
    else if (i >= idx[idx.length - 1]) v[i] = values[idx[idx.length - 1]];
    else {
      while (idx[j + 1] < i) j++;
      const x0 = idx[j];
      const x1 = idx[j + 1];
      v[i] = values[x0] + ((values[x1] - values[x0]) * (i - x0)) / (x1 - x0);
    }
  }
  const med = medianFilterNearest(v, size);
  return uniformFilterNearest(med, Math.max(1, (size >> 1) + 1));
}

export interface TempoChange {
  time: number;
  fromBpm: number;
  toBpm: number;
}

/** Sustained (>= `sustain` consecutive samples) relative changes > threshold. */
export function detectTempoChanges(times: Float64Array, bpmsIn: Float64Array, threshold = 0.04, sustain = 3): TempoChange[] {
  const t: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < bpmsIn.length; i++) {
    if (Number.isFinite(bpmsIn[i])) {
      t.push(times[i]);
      b.push(bpmsIn[i]);
    }
  }
  if (b.length < sustain + 1) return [];
  const changes: TempoChange[] = [];
  let ref = median(b.slice(0, sustain));
  let j = sustain;
  while (j <= b.length - sustain) {
    const run = b.slice(j, j + sustain);
    const nw = median(run);
    const allUp = run.every((x) => (x - ref) / ref > threshold);
    const allDown = run.every((x) => (x - ref) / ref < -threshold);
    const steady = run.every((x) => Math.abs(x - nw) / nw < threshold);
    if ((allUp || allDown) && steady) {
      changes.push({ time: t[j], fromBpm: ref, toBpm: nw });
      ref = nw;
      j += sustain;
    } else j += 1;
  }
  return changes;
}

/* ------------------------------------------------------------------ */
/* beats (librosa.beat.beat_track, static tempo)                       */
/* ------------------------------------------------------------------ */

/** Beat frames from librosa's dynamic-programming tracker (bpm given, trim=True). */
export function beatTrackFrames(env: Float64Array, sr: number, hop: number, bpm: number, tightness: number): number[] {
  const n = env.length;
  let any = false;
  for (let i = 0; i < n; i++) if (env[i] !== 0) any = true;
  if (!any || n === 0) return [];
  const fpb = roundHalfEven(((sr / hop) * 60.0) / bpm);
  if (!(fpb > 0)) return [];

  // normalize by standard deviation (ddof=1)
  const sd = n > 1 ? std(env, 1) : 0;
  const norm = new Float64Array(n);
  for (let i = 0; i < n; i++) norm[i] = env[i] / (sd + 1.1754944e-38);

  // local score: same-mode convolution with a Gaussian window (librosa's exact loop bounds)
  const K = 2 * fpb + 1;
  const window = new Float64Array(K);
  for (let j = 0; j < K; j++) window[j] = Math.exp(-0.5 * (((j - fpb) * 32.0) / fpb) ** 2);
  const local = new Float64Array(n);
  const h = K >> 1;
  for (let i = 0; i < n; i++) {
    let s = 0;
    const k0 = Math.max(0, i + h - n + 1);
    const k1 = Math.min(i + h, K);
    for (let k = k0; k < k1; k++) s += window[k] * norm[i + h - k];
    local[i] = s;
  }

  // dynamic program
  const tight = Math.fround(tightness);
  const backlink = new Int32Array(n);
  const cum = new Float64Array(n);
  const scoreThresh = 0.01 * maxOf(local);
  let firstBeat = true;
  backlink[0] = -1;
  cum[0] = local[0];
  const dMin = roundHalfEven(fpb / 2);
  const dMax = 2 * fpb;
  const penalty = new Float64Array(dMax + 1);
  const logFpb = Math.log(fpb);
  for (let d = 1; d <= dMax; d++) penalty[d] = tight * (Math.log(d) - logFpb) ** 2;
  for (let i = 0; i < n; i++) {
    let best = -Infinity;
    let loc = -1;
    for (let l = i - dMin; l > i - dMax - 1; l--) {
      if (l < 0) break;
      const sc = cum[l] - penalty[i - l];
      if (sc > best) {
        best = sc;
        loc = l;
      }
    }
    cum[i] = loc >= 0 ? local[i] + best : local[i];
    if (firstBeat && local[i] < scoreThresh) backlink[i] = -1;
    else {
      backlink[i] = loc;
      firstBeat = false;
    }
  }

  // last beat: last local max of cumscore above half the median local-max score
  const isMax = new Uint8Array(n);
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = cum[i > 0 ? i - 1 : 0];
    const next = cum[i < n - 1 ? i + 1 : n - 1];
    if (cum[i] > prev && cum[i] >= next) {
      isMax[i] = 1;
      peaks.push(cum[i]);
    }
  }
  const thr = peaks.length ? 0.5 * median(peaks) : -Infinity;
  let tail = n - 1;
  for (let i = n - 1; i >= 0; i--) {
    if (isMax[i] && cum[i] >= thr) {
      tail = i;
      break;
    }
  }
  const beats = new Uint8Array(n);
  for (let i = tail; i >= 0; i = backlink[i]) beats[i] = 1;

  // trim weak leading / trailing beats
  const vals: number[] = [];
  for (let i = 0; i < n; i++) if (beats[i]) vals.push(local[i]);
  const m = vals.length;
  const hw = [0, 0.5, 1, 0.5, 0];
  const full = new Float64Array(m + 4);
  for (let i = 0; i < m; i++) for (let k = 0; k < 5; k++) full[i + k] += vals[i] * hw[k];
  const end = Math.min(n + 2, m + 4);
  let sq = 0;
  for (let i = 2; i < end; i++) sq += full[i] * full[i];
  const threshold = end > 2 ? 0.5 * Math.sqrt(sq / (end - 2)) : 0;
  for (let i = 0; i < n && local[i] <= threshold; i++) beats[i] = 0;
  for (let i = n - 1; i >= 0 && local[i] <= threshold; i--) beats[i] = 0;

  const out: number[] = [];
  for (let i = 0; i < n; i++) if (beats[i]) out.push(i);
  return out;
}

export function trackBeats(feat: Features, bpm: number, tightness: number): number[] {
  return beatTrackFrames(feat.onsetEnv, feat.sr, feat.hop, bpm, tightness).map((f) => frameTime(feat, f));
}

function snap(feat: Features, t: number, period: number, radiusS = 0.06): number {
  const env = feat.onsetEnv;
  const f0 = fps(feat);
  const f = timeFrame(feat, t);
  const r = Math.max(1, roundHalfEven(radiusS * f0));
  const a = Math.max(0, f - r);
  const b = Math.min(env.length, f + r + 1);
  const i = argmax(env, a, b);
  const w = Math.max(r + 1, roundHalfEven(period * f0));
  const ctx = env.subarray(Math.max(0, f - w), Math.min(env.length, f + w + 1));
  if (env[i] > 0 && env[i] >= percentile(ctx, 80) && env[i] > 1.5 * median(ctx)) return frameTime(feat, i);
  return t;
}

function diff(x: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 1; i < x.length; i++) out.push(x[i] - x[i - 1]);
  return out;
}

function meanPeriod(beats: ArrayLike<number>): number {
  const ibi = diff(beats);
  const med = median(ibi);
  const inl = ibi.filter((x) => Math.abs(x - med) <= 0.2 * med);
  return mean(inl.length ? inl : ibi);
}

function uniqueSorted(x: ArrayLike<number>): number[] {
  const s = Array.from(x).sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || v !== out[out.length - 1]) out.push(v);
  return out;
}

/** Fill internal gaps and extend the grid to the first/last musical event. */
export function completeGrid(feat: Features, beatsIn: number[], musicStart: number, musicEnd: number, duration: number): number[] {
  const beats = uniqueSorted(beatsIn);
  if (beats.length < 2) return beats;
  const period = median(diff(beats));
  let out: number[] = [beats[0]];
  for (const t of beats.slice(1)) {
    const prev = out[out.length - 1];
    const gap = t - prev;
    const k = roundHalfEven(gap / period);
    if (k >= 2) {
      const step = gap / k;
      for (let j = 1; j < k; j++) out.push(prev + step * j);
    }
    out.push(t);
  }
  const tol = 0.1 * period;
  const p0 = meanPeriod(out.slice(0, 17));
  const head: number[] = [];
  let anchor = out[0];
  for (let k = 1; anchor - k * p0 >= Math.max(0, musicStart - tol); k++) head.push(snap(feat, anchor - k * p0, p0));
  const p1 = meanPeriod(out.slice(-17));
  const tail: number[] = [];
  anchor = out[out.length - 1];
  for (let k = 1; anchor + k * p1 <= Math.min(duration - 0.01, musicEnd + tol); k++) tail.push(snap(feat, anchor + k * p1, p1));
  out = [...head.reverse(), ...out, ...tail];
  const res = [out[0]];
  for (const t of out.slice(1)) if (t - res[res.length - 1] >= 0.5 * period) res.push(t);
  return res;
}

/**
 * Port of rhythm.fix_phase: undo off-beat locking (the tracker following off-beat hi-hats in a
 * quiet passage). Windows of `window` beats whose bass flux is clearly stronger halfway between
 * the beats are shifted by half a beat, then the grid is re-joined without doubled/missing beats.
 */
export function fixPhase(feat: Features, beats: number[], duration: number, window = 8, margin = 1.4): number[] {
  if (beats.length < 2 * window) return beats;
  const ibi = beats.slice(1).map((t, i) => t - beats[i]);
  const period = median(ibi);
  const on = peakAround(feat.bassEnv, beats.map((t) => timeFrame(feat, t)));
  const off = peakAround(feat.bassEnv, beats.map((t) => timeFrame(feat, t + period / 2)));
  const floor = 0.25 * median(on);
  const shifted = beats.slice();
  let changed = false;
  for (let i = 0; i < beats.length; i += window) {
    const n = Math.min(window, beats.length - i);
    let sOn = 0;
    let sOff = 0;
    for (let j = i; j < i + n; j++) {
      sOn += on[j];
      sOff += off[j];
    }
    if (n >= Math.floor(window / 2) && sOff > margin * sOn && sOff > floor * n) {
      for (let j = i; j < i + n; j++) shifted[j] += period / 2;
      changed = true;
    }
  }
  if (!changed) return beats;
  const out = [shifted[0]];
  for (const t of shifted.slice(1)) {
    const gap = t - out[out.length - 1];
    if (gap < 0.55 * period) continue;
    const k = roundHalfEven(gap / period);
    const base = out[out.length - 1];
    for (let m = 1; m < k; m++) out.push(base + (gap / k) * m);
    out.push(t);
  }
  return out.filter((t) => t >= 0 && t < duration);
}

export function bpmFromBeats(beats: number[]): number {
  if (beats.length < 2) return 0;
  return 60.0 / meanPeriod(beats);
}

export function beatRegularity(beats: number[]): number {
  if (beats.length < 3) return 0;
  const ibi = diff(beats);
  const cv = std(ibi) / Math.max(mean(ibi), 1e-9);
  return Math.min(1, Math.max(0, 1 - 4 * cv));
}

function peakAround(env: Float64Array, frames: number[], radius = 2): Float64Array {
  const out = new Float64Array(frames.length);
  frames.forEach((f, i) => (out[i] = maxOf(env, Math.max(0, f - radius), Math.min(env.length, f + radius + 1))));
  return out;
}

function unit(x: Float64Array): Float64Array {
  const m = x.length ? maxOf(x) : 0;
  const out = new Float64Array(x.length);
  if (m > 0) for (let i = 0; i < x.length; i++) out[i] = x[i] / m;
  return out;
}

export function beatStrengths(feat: Features, beats: number[]): Float64Array {
  const frames = beats.map((t) => timeFrame(feat, t));
  const onset = unit(peakAround(feat.onsetEnv, frames));
  const rms = unit(peakAround(feat.rms, frames));
  const mix = new Float64Array(frames.length);
  for (let i = 0; i < mix.length; i++) mix[i] = 0.7 * onset[i] + 0.3 * rms[i];
  const u = unit(mix);
  for (let i = 0; i < u.length; i++) u[i] = Math.min(1, Math.max(0, u[i]));
  return u;
}

function zscore(x: Float64Array): Float64Array {
  const m = mean(x);
  const s = std(x);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = (x[i] - m) / (s + 1e-9);
  return out;
}

/** Per-beat downbeat evidence: bass level + bass/full-band flux + chroma change. */
export function beatAccents(feat: Features, beats: number[]): Float64Array {
  const frames = beats.map((t) => timeFrame(feat, t));
  const nb = frames.length;
  const look = Math.max(1, roundHalfEven((0.1 * feat.sr) / feat.hop));
  const bassLevel = new Float64Array(nb);
  frames.forEach((f, i) => (bassLevel[i] = maxOf(feat.bassDb, f, Math.min(feat.n, f + look + 1))));
  const bassFlux = peakAround(feat.bassEnv, frames);
  const fullFlux = peakAround(feat.onsetEnv, frames);
  const seg = [...frames, feat.n];
  const chroma = new Float64Array(nb * 12);
  for (let j = 0; j < nb; j++) {
    const a = seg[j];
    const b = Math.max(a + 1, seg[j + 1]);
    const hi = Math.min(b, feat.n);
    let nrm = 0;
    for (let c = 0; c < 12; c++) {
      let s = 0;
      for (let t = a; t < hi; t++) s += feat.chroma[t * 12 + c];
      const v = hi > a ? s / (hi - a) : NaN;
      chroma[j * 12 + c] = v;
      nrm += v * v;
    }
    const d = Math.sqrt(nrm) + 1e-9;
    for (let c = 0; c < 12; c++) chroma[j * 12 + c] /= d;
  }
  const change = new Float64Array(nb);
  for (let j = 1; j < nb; j++) {
    let dot = 0;
    for (let c = 0; c < 12; c++) dot += chroma[j * 12 + c] * chroma[(j - 1) * 12 + c];
    change[j] = 1 - dot;
  }
  change[0] = nb > 1 ? maxOf(change, 1) : 0;
  const zb = zscore(bassLevel);
  const zf = zscore(bassFlux);
  const zo = zscore(fullFlux);
  const zc = zscore(change);
  const out = new Float64Array(nb);
  for (let i = 0; i < nb; i++) out[i] = 0.4 * zb[i] + 0.2 * zf[i] + 0.15 * zo[i] + 0.25 * zc[i];
  return out;
}

/** (meter, phase): downbeats are beats i with (i - phase) % meter == 0. */
export function estimateMeter(feat: Features, beats: number[]): { meter: number; phase: number } {
  const n = beats.length;
  if (n < 6) return { meter: 4, phase: 0 };
  const accent = beatAccents(feat, beats);
  const best = new Map<number, [number, number]>();
  for (const meter of [4, 3]) {
    if (n < 2 * meter) continue;
    const scores: number[] = [];
    for (let phase = 0; phase < meter; phase++) {
      let sOn = 0;
      let nOn = 0;
      let sOff = 0;
      let nOff = 0;
      for (let i = 0; i < n; i++) {
        if ((((i - phase) % meter) + meter) % meter === 0) {
          sOn += accent[i];
          nOn++;
        } else {
          sOff += accent[i];
          nOff++;
        }
      }
      scores.push(sOn / nOn - sOff / nOff);
    }
    const p = argmax(scores);
    best.set(meter, [scores[p], p]);
  }
  if (!best.size) return { meter: 4, phase: 0 };
  const s4 = best.get(4)?.[0] ?? -Infinity;
  const s3 = best.get(3)?.[0] ?? -Infinity;
  const meter = s3 > Math.max(1.3 * s4, s4 + 0.25) ? 3 : 4;
  return { meter, phase: best.get(meter)![1] };
}

/* ------------------------------------------------------------------ */
/* onsets                                                              */
/* ------------------------------------------------------------------ */

/** librosa.util.peak_pick (sparse). */
function peakPick(x: Float64Array, preMax: number, postMax: number, preAvg: number, postAvg: number, delta: number, wait: number): number[] {
  const n = x.length;
  const peaks: number[] = [];
  if (!n) return peaks;
  let first = x[0] >= maxOf(x, 0, Math.min(postMax, n));
  first = first && x[0] >= mean(x, 0, Math.min(postAvg, n)) + delta;
  let i = 1;
  if (first) {
    peaks.push(0);
    i = wait + 1;
  }
  while (i < n) {
    const mx = maxOf(x, Math.max(0, i - preMax), Math.min(i + postMax, n));
    if (x[i] !== mx) {
      i++;
      continue;
    }
    const avg = mean(x, Math.max(0, i - preAvg), Math.min(i + postAvg, n));
    if (!(x[i] >= avg + delta)) {
      i++;
      continue;
    }
    peaks.push(i);
    i += wait + 1;
  }
  return peaks;
}

/** Percussive onsets; higher sensitivity -> lower threshold, shorter wait. */
/**
 * Every small percussive hit, however close together (the onsets above keep ~70 ms apart and
 * skip quiet ones). Only used to find drum rolls: their hits come every 40–80 ms.
 */
export function fineHits(feat: Features): number[] {
  const env = feat.percEnv;
  let mx = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > mx) mx = env[i];
  if (mx <= 0) return [];
  const x = new Float64Array(env.length);
  for (let i = 0; i < env.length; i++) x[i] = Math.max(0, env[i]) / mx;
  const frames = peakPick(x, 1, 1, 3, 3, 0.02, 1);
  return frames.filter((f) => feat.active[f] && x[f] >= 0.03).map((f) => frameTime(feat, f));
}

export function detectOnsets(feat: Features, sensitivity: number): { times: number[]; strengths: number[] } {
  const env = feat.percEnv;
  const empty = { times: [], strengths: [] };
  let anyPos = false;
  for (let i = 0; i < env.length; i++) if (env[i] > 0) anyPos = true;
  if (!anyPos) return empty;
  const f0 = fps(feat);
  const delta = Math.fround(0.02 + 0.28 * (1.0 - sensitivity) ** 1.5);
  const wait = Math.max(1, roundHalfEven((0.1 - 0.06 * sensitivity) * f0));
  // onset_detect normalization to [0, 1]
  let mn = Infinity;
  for (let i = 0; i < env.length; i++) if (env[i] < mn) mn = env[i];
  const x = new Float64Array(env.length);
  let mx = 0;
  for (let i = 0; i < env.length; i++) {
    x[i] = env[i] - mn;
    if (x[i] > mx) mx = x[i];
  }
  for (let i = 0; i < x.length; i++) x[i] /= mx + 1.1754944e-38;
  const sr = feat.sr;
  const hop = feat.hop;
  const preMax = Math.ceil(Math.floor((0.03 * sr) / hop));
  const postMax = Math.ceil(Math.floor((0.0 * sr) / hop) + 1);
  const preAvg = Math.ceil(Math.floor((0.1 * sr) / hop));
  const postAvg = Math.ceil(Math.floor((0.1 * sr) / hop) + 1);
  let frames = peakPick(x, preMax, postMax, preAvg, postAvg, delta, wait);
  const minFlux = 0.5 + 1.5 * (1.0 - sensitivity);
  frames = frames.filter((f) => feat.active[f] && env[f] >= minFlux);
  if (!frames.length) return empty;
  const activeVals: number[] = [];
  for (let i = 0; i < env.length; i++) if (feat.active[i]) activeVals.push(env[i]);
  const ref = activeVals.length ? percentile(activeVals, 99.5) : maxOf(env);
  const peak = peakAround(env, frames, 1);
  const floor = 0.12 * (1.0 - sensitivity);
  const times: number[] = [];
  const strengths: number[] = [];
  frames.forEach((f, i) => {
    const s = Math.min(1, Math.max(0, peak[i] / Math.max(ref, 1e-9)));
    if (s >= floor) {
      times.push(frameTime(feat, f));
      strengths.push(s);
    }
  });
  return { times, strengths };
}
