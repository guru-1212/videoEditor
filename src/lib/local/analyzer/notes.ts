/**
 * Every sound that starts in a song: drums, but also piano, guitar and sung notes, soft ones under loud
 * ones, and fast runs. The beat grid (rhythm.ts) says where the pulse is; this says what is heard. Used
 * by "Beat Steps", where the ball has to land on each of them.
 *
 * Short pictures of the sound (one every ~6 ms) are compared with the one just before: what got louder
 * in any pitch counts. A voice that wavers only moves to the pitch next to it, so a pitch is compared
 * with the loudest of its neighbours (the "SuperFlux" idea).
 */
import { ComplexFFT, hannPeriodic, melFilterBank, percentile, r3 } from "./dsp";

const FFT = 1024;
const HOP = 128;
const BANDS = 72;
/** How soft a sound may be: the loudest tone possible counts this much before the logarithm. */
const SENSE = 1500;
/** Below this pitch (Hz) a change counts more. */
const DEEP = 190;
const DEEP_COUNTS = 5;
/** Compared with the picture this many steps ago. */
const LAG = 3;
/** Two sounds closer than this (seconds) are one. */
const APART = 0.055;
/** The change is largest a little before the middle of the window reaches the sound's start. */
const LATE = 0.0015;

/** Changes smaller than this part of a clear sound's aren't notes. */
const CLEAR = 0.085;

/** The smallest change that can be a clear sound (a loud drum's is about 70, a soft guitar's 16). */
const LEAST = 9;

export interface SongNote {
  time: number;
  /** How much it stands out, 0..1, against the loudest ones within a few seconds and in the whole song. */
  strength: number;
}

export function findNotes(y: Float32Array, sr: number): SongNote[] {
  const n = Math.floor(y.length / HOP) + 1;
  if (y.length < FFT) return [];
  const fft = new ComplexFFT(FFT);
  const win = hannPeriodic(FFT);
  // Every band as an average of its part of the picture, so a high one counts no more than a deep one.
  const bank = melFilterBank(sr, FFT, BANDS, Math.min(sr / 2, 10000)).map(({ lo, weights }) => {
    const sum = weights.reduce((a, b) => a + b, 0);
    return { lo, weights: Float64Array.from(weights, (w) => (w / (sum || 1)) * (SENSE / (FFT / 4))) };
  });
  // A kick fills only the few lowest bands, but it is what a listener moves to: these count more.
  const weight = bank.map(({ lo, weights }) => ((lo + weights.length / 2) * sr) / FFT < DEEP ? DEEP_COUNTS : 1);
  // Two pictures go through one transform, one as its real and one as its imaginary part.
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const mags = [new Float64Array(FFT / 2 + 1), new Float64Array(FFT / 2 + 1)];
  // The last pictures, in turn: a whole song of them would need too much memory on a phone.
  const last = Array.from({ length: LAG + 1 }, () => new Float32Array(BANDS));
  const flux = new Float32Array(n);
  const loud = new Float32Array(n);
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-4) return [];
  const gain = 1 / peak;
  const fill = (t: number, into: Float64Array) => {
    const from = t * HOP - FFT / 2;
    let sum = 0;
    for (let i = 0; i < FFT; i++) {
      const at = from + i;
      const v = at >= 0 && at < y.length ? y[at] * gain : 0;
      into[i] = v * win[i];
      sum += v * v;
    }
    if (t < n) loud[t] = sum / FFT;
  };
  for (let t = 0; t < n; t++) {
    if (t % 2 === 0) {
      fill(t, re);
      fill(t + 1, im);
      fft.transform(re, im);
      for (let k = 0; k <= FFT / 2; k++) {
        const o = (FFT - k) & (FFT - 1);
        const p = re[k] + re[o];
        const q = im[k] - im[o];
        const u = im[k] + im[o];
        const v = re[o] - re[k];
        mags[0][k] = 0.5 * Math.sqrt(p * p + q * q);
        mags[1][k] = 0.5 * Math.sqrt(u * u + v * v);
      }
    }
    const mag = mags[t % 2];
    const now = last[t % (LAG + 1)];
    for (let b = 0; b < BANDS; b++) {
      const { lo, weights } = bank[b];
      let e = 0;
      for (let k = 0; k < weights.length; k++) e += weights[k] * mag[lo + k];
      now[b] = Math.log10(1 + e);
    }
    if (t < LAG) continue;
    const was = last[(t - LAG) % (LAG + 1)];
    let up = 0;
    for (let b = 0; b < BANDS; b++) {
      const ref = Math.max(was[b], b ? was[b - 1] : 0, b < BANDS - 1 ? was[b + 1] : 0);
      if (now[b] > ref) up += (now[b] - ref) * weight[b];
    }
    flux[t] = up;
  }
  return pick(flux, loud, sr / HOP);
}

/** The moments where the change is clearly larger than around them. */
function pick(flux: Float32Array, loud: Float32Array, fps: number): SongNote[] {
  const n = flux.length;
  // How strong clear sounds are around each moment, half a second at a time.
  const block = Math.max(1, Math.round(fps * 0.5));
  const tops = Array.from({ length: Math.ceil(n / block) }, (_, i) => {
    let m = 0;
    for (let t = i * block; t < Math.min(n, (i + 1) * block); t++) if (flux[t] > m) m = flux[t];
    return m;
  });
  // At least as much as a soft guitar's: in a steady tone or hum nothing starts.
  const whole = Math.max(LEAST, percentile(tops.filter((v) => v > 0), 75));
  const near = tops.map((_, i) => percentile(tops.slice(Math.max(0, i - 5), i + 6), 70));
  const loudest = percentile(loud, 98);
  const wide = Math.round(fps * 0.024);
  const dip = Math.round(fps * 0.05);
  const [before, after] = [Math.round(fps * 0.1), Math.round(fps * 0.06)];
  const sums = new Float64Array(n + 1);
  for (let t = 0; t < n; t++) sums[t + 1] = sums[t] + flux[t];
  const out: SongNote[] = [];
  for (let t = 1; t < n - 1; t++) {
    const v = flux[t];
    if (v <= 0) continue;
    const ref = Math.max(whole * 0.35, 0.55 * near[Math.floor(t / block)] + 0.45 * whole);
    if (v < ref * CLEAR) continue;
    let top = true;
    for (let k = Math.max(0, t - wide); k <= Math.min(n - 1, t + wide) && top; k++) if (flux[k] > v || (flux[k] === v && k < t)) top = false;
    if (!top) continue;
    const [a, b] = [Math.max(0, t - before), Math.min(n, t + after + 1)];
    const mean = (sums[b] - sums[a]) / (b - a);
    // It rises out of what is around it: far above the average, or with a clear dip on both sides (fast notes).
    let [l0, r0] = [v, v];
    for (let k = t - 1; k >= Math.max(0, t - dip); k--) l0 = Math.min(l0, flux[k]);
    for (let k = t + 1; k <= Math.min(n - 1, t + dip); k++) r0 = Math.min(r0, flux[k]);
    const rise = v - Math.max(l0, r0);
    if (rise < v * 0.45 || rise < ref * CLEAR * 0.8 || (v < mean * 1.45 && rise < v * 0.62)) continue;
    // Nothing is heard in what is far softer than the song.
    if (loud[Math.min(n - 1, t + 4)] < loudest * 3e-5) continue;
    // Between the steps: the top of a curve through the three values.
    const [l, r] = [flux[t - 1], flux[t + 1]];
    const bend = l - 2 * v + r;
    const time = (t + (bend < 0 ? (0.5 * (l - r)) / bend : 0)) / fps + LATE;
    const strength = Math.min(1, v / ref);
    const prev = out[out.length - 1];
    if (prev && time - prev.time < APART) {
      if (strength > prev.strength) out[out.length - 1] = { time, strength };
    } else out.push({ time, strength });
  }
  return out.map((o) => ({ time: r3(Math.max(0, o.time)), strength: r3(o.strength) }));
}
