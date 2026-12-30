/**
 * Makes recorded talking sound clear: the voice gets a little bass and clarity, and a quiet voice
 * (ChatGPT from a phone's speaker) is brought up to a loud one. The noise is normally gone already
 * (deepfilter.ts, `denoised`). On a phone that can't run that, steady noise (a fan, hum) is taken
 * down here; music or other people talking stay then. Pure, mono in and mono out, same length.
 */
import { ComplexFFT } from "../analyzer/dsp";

const N = 2048;
const HOP = N / 4;
/** Noise is turned down to this, not to nothing: total silence between words sounds broken. */
const FLOOR = 0.1;
/** Loudness of talking afterwards (RMS). A song on top of it is a little louder, as reels are. */
const TARGET = 0.158; // -16 dBFS
const PEAK = 0.89;

const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
const undb = (x: number) => Math.pow(10, x / 20);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function cleanVoice(input: Float32Array, rate: number, onProgress: (f: number) => void = () => {}, denoised = false): Float32Array {
  if (input.length < N * 2) return Float32Array.from(input);
  const x = Float32Array.from(input);
  biquad(x, highpass(75, rate));
  const quiet = denoised ? x : reduceNoise(x, rate, (f) => onProgress(0.05 + f * 0.8));
  biquad(quiet, peaking(180, 0.8, 3, rate)); // body
  biquad(quiet, peaking(420, 1, -2, rate)); // less "in a box"
  biquad(quiet, peaking(3000, 0.8, 3.5, rate)); // clearer words
  level(quiet, rate);
  onProgress(0.95);
  limit(quiet, rate);
  onProgress(1);
  return quiet;
}

/* ------------------------------------------------------------------ */
/* Noise                                                               */
/* ------------------------------------------------------------------ */

/** Runs `visit` over overlapping windowed frames, two at a time (one FFT for both). `visit` sets how much of each bin stays. */
function eachFrame(x: Float32Array, out: Float32Array | null, visit: (frame: number, power: Float64Array, gain: Float64Array) => void, onProgress: (f: number) => void) {
  const fft = new ComplexFFT(N);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sin((Math.PI * (i + 0.5)) / N); // squared, these add up to 2
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const H = N / 2;
  const pa = new Float64Array(H + 1);
  const pb = new Float64Array(H + 1);
  const ga = new Float64Array(H + 1);
  const gb = new Float64Array(H + 1);
  // Starts before the first sample, so the beginning is covered by as many frames as the rest.
  const frames = Math.ceil((x.length + N) / HOP);
  for (let f = 0; f < frames; f += 2) {
    const a = f * HOP - N + HOP;
    const b = a + HOP;
    for (let i = 0; i < N; i++) {
      re[i] = (x[a + i] || 0) * win[i];
      im[i] = (x[b + i] || 0) * win[i];
    }
    fft.transform(re, im);
    for (let k = 0; k <= H; k++) {
      const m = (N - k) % N;
      const ar = (re[k] + re[m]) / 2;
      const ai = (im[k] - im[m]) / 2;
      const br = (im[k] + im[m]) / 2;
      const bi = (re[m] - re[k]) / 2;
      pa[k] = ar * ar + ai * ai;
      pb[k] = br * br + bi * bi;
    }
    visit(f, pa, ga);
    visit(f + 1, pb, gb);
    if (out) {
      for (let k = 0; k <= H; k++) {
        const m = (N - k) % N;
        const ar = ((re[k] + re[m]) / 2) * ga[k];
        const ai = ((im[k] - im[m]) / 2) * ga[k];
        const br = ((im[k] + im[m]) / 2) * gb[k];
        const bi = ((re[m] - re[k]) / 2) * gb[k];
        re[k] = ar - bi;
        im[k] = ai + br;
        if (m !== k) {
          re[m] = ar + bi;
          im[m] = br - ai;
        }
      }
      // Backwards: the same transform with the two parts swapped.
      fft.transform(im, re);
      const s = 1 / (N * 2);
      for (let i = 0; i < N; i++) {
        if (a + i >= 0 && a + i < out.length) out[a + i] += re[i] * win[i] * s;
        if (b + i >= 0 && b + i < out.length) out[b + i] += im[i] * win[i] * s;
      }
    }
    if (f % 200 === 0) onProgress(f / frames);
  }
}

function reduceNoise(x: Float32Array, rate: number, onProgress: (f: number) => void): Float32Array {
  const noise = noiseOf(x, rate, (f) => onProgress(f * 0.4));
  const out = new Float32Array(x.length);
  const before = new Float64Array(noise.length); // the last frame's cleaned power, per bin
  const raw = new Float64Array(noise.length);
  eachFrame(
    x,
    out,
    (_, power, gain) => {
      for (let k = 0; k < power.length; k++) {
        const n = noise[k];
        if (n <= 0) {
          raw[k] = 1;
          continue;
        }
        // How far the sound stands above the noise, steadied by the frame before: without that,
        // leftover noise turns into chirps.
        const now = Math.max(0, power[k] / n - 1);
        const snr = 0.94 * (before[k] / n) + 0.06 * now;
        raw[k] = snr / (1 + snr);
        before[k] = raw[k] * raw[k] * power[k];
      }
      for (let k = 0; k < power.length; k++) {
        const g = (raw[Math.max(0, k - 1)] + 2 * raw[k] + raw[Math.min(raw.length - 1, k + 1)]) / 4;
        gain[k] = Math.max(FLOOR, g);
      }
    },
    (f) => onProgress(0.4 + f * 0.6),
  );
  return out;
}

/** The steady noise's power per bin: what is there while nobody talks. */
function noiseOf(x: Float32Array, rate: number, onProgress: (f: number) => void): Float64Array {
  const H = N / 2;
  const frames = Math.ceil((x.length + N) / HOP);
  const every = Math.max(1, Math.ceil(frames / 1500)); // enough to know the noise, little memory
  const kept: Float32Array[] = [];
  const loud: number[] = [];
  const smooth = new Float64Array(H + 1);
  const lo = Math.round((200 * N) / rate);
  const hi = Math.min(H, Math.round((4000 * N) / rate));
  eachFrame(
    x,
    null,
    (f, power) => {
      for (let k = 0; k <= H; k++) smooth[k] = f ? 0.8 * smooth[k] + 0.2 * power[k] : power[k];
      // Frames that hang over the ends of the recording are partly empty.
      if (f % every || f < 8 || f > frames - 6) return;
      kept.push(Float32Array.from(smooth));
      let s = 0;
      for (let k = lo; k <= hi; k++) s += smooth[k];
      loud.push(s);
    },
    onProgress,
  );
  const noise = new Float64Array(H + 1);
  if (!kept.length) return noise;
  // The quietest frames, averaged: the room without the voice.
  const order = loud.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const calm = order.slice(0, Math.max(3, Math.floor(order.length * 0.1))).map(([, i]) => kept[i]);
  // Someone who never pauses has no quiet frames, but each single bin does fall silent between sounds.
  const col = new Float32Array(kept.length);
  const at = Math.floor(kept.length * 0.15);
  for (let k = 0; k <= H; k++) {
    let mean = 0;
    for (const c of calm) mean += c[k];
    mean /= calm.length;
    for (let i = 0; i < kept.length; i++) col[i] = kept[i][k];
    col.sort();
    noise[k] = Math.min(mean, col[at] * 1.8) * 1.4;
  }
  return noise;
}

/* ------------------------------------------------------------------ */
/* Loudness                                                            */
/* ------------------------------------------------------------------ */

/** Brings every voice to the same loudness, slowly enough that single words keep their weight. */
function level(x: Float32Array, rate: number) {
  const step = Math.round(rate * 0.02);
  const n = Math.ceil(x.length / step);
  const power = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const end = Math.min(x.length, (i + 1) * step);
    for (let k = i * step; k < end; k++) s += x[k] * x[k];
    power[i] = s / step;
  }
  const sorted = Float64Array.from(power).sort();
  // Loud talking. Measured in what is near the loudest half second: when there are only a few words,
  // most of the recording is what is left of the noise, and that must not be made louder.
  const loudest = sorted[Math.max(0, n - 1 - Math.min(25, Math.ceil(n * 0.05)))];
  if (loudest < 1e-8) return; // silence
  const near = sorted.findIndex((p) => p >= loudest * undb(-30) ** 2);
  const top = sorted[Math.floor(near + (n - 1 - near) * 0.9)];
  // Talking: within 26 dB of the loudest parts, so a quiet second voice counts too.
  const gate = Math.max(top * undb(-26) ** 2, 1e-8);
  const W = Math.round(0.6 / 0.02);
  const want = new Float64Array(n).fill(NaN);
  let sum = 0;
  let count = 0;
  const add = (i: number, dir: 1 | -1) => {
    if (i < 0 || i >= n || power[i] < gate) return;
    sum += dir * power[i];
    count += dir;
  };
  for (let i = 0; i < W; i++) add(i, 1);
  for (let i = 0; i < n; i++) {
    add(i + W, 1);
    add(i - W - 1, -1);
    if (power[i] >= gate && count > 0) want[i] = clamp(db(TARGET) - db(Math.sqrt(Math.max(1e-12, sum / count))), -18, 20);
  }
  // Between the words the gain goes from the one before to the one after.
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(want[i])) continue;
    if (last < 0) want.fill(want[i], 0, i);
    else for (let k = last + 1; k < i; k++) want[k] = want[last] + ((want[i] - want[last]) * (k - last)) / (i - last);
    last = i;
  }
  if (last < 0) return;
  want.fill(want[last], last + 1);
  const smooth = boxMean(want, 6);
  for (let i = 0; i < x.length; i++) {
    const p = i / step - 0.5;
    const a = clamp(Math.floor(p), 0, n - 1);
    const b = Math.min(n - 1, a + 1);
    x[i] *= undb(smooth[a] + (smooth[b] - smooth[a]) * clamp(p - a, 0, 1));
  }
}

/** Catches the peaks a few milliseconds before they come, so nothing clips and nothing clicks. */
function limit(x: Float32Array, rate: number) {
  const step = Math.max(1, Math.round(rate * 0.001));
  const n = Math.ceil(x.length / step);
  const need = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let p = 0;
    for (let k = i * step; k < Math.min(x.length, (i + 1) * step); k++) p = Math.max(p, Math.abs(x[k]));
    need[i] = p > PEAK ? PEAK / p : 1;
  }
  const R = 8;
  const low = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = 1;
    for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) m = Math.min(m, need[k]);
    low[i] = m;
  }
  const g = boxMean(low, R - 1);
  for (let i = 0; i < x.length; i++) x[i] = clamp(x[i] * g[Math.floor(i / step)], -PEAK, PEAK);
}

function boxMean(v: Float64Array, r: number): Float64Array {
  const out = new Float64Array(v.length);
  for (let i = 0; i < v.length; i++) {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(v.length - 1, i + r); k++) {
      s += v[k];
      c++;
    }
    out[i] = s / c;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Tone (RBJ cookbook filters)                                         */
/* ------------------------------------------------------------------ */

type Coef = [number, number, number, number, number];

function highpass(f: number, rate: number): Coef {
  const w = (2 * Math.PI * f) / rate;
  const al = Math.sin(w) / (2 * Math.SQRT1_2);
  const c = Math.cos(w);
  const a0 = 1 + al;
  return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0];
}

function peaking(f: number, q: number, gain: number, rate: number): Coef {
  const A = Math.pow(10, gain / 40);
  const w = (2 * Math.PI * f) / rate;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al / A;
  return [(1 + al * A) / a0, (-2 * c) / a0, (1 - al * A) / a0, (-2 * c) / a0, (1 - al / A) / a0];
}

function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: Coef) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
}
