/**
 * Frame-level features (port of reel_analyzer/analysis.py `_features` and `energy_curve`):
 * STFT power -> log-mel, HPSS percussive mel, spectral-flux onset envelopes, bass level,
 * chroma, frame RMS and the "music present" mask.
 */
import {
  chromaFilterBank,
  medianFilterAxisReflect,
  melFilterBank,
  melFrequencies,
  percentile,
  powerToDbInPlace,
  RealFFT,
  hannPeriodic,
  uniformFilterNearest,
} from "./dsp";

export const HOP = 512;
export const N_FFT = 2048;
export const N_MELS = 128;
export const ENERGY_HOP_S = 0.1;
export const SILENCE_DB = -70.0;
export const ACTIVE_RANGE_DB = 45.0;
const ONSET_LAG_FRAMES = 1;

export interface Features {
  sr: number;
  hop: number;
  /** number of frames */
  n: number;
  onsetEnv: Float64Array;
  bassEnv: Float64Array;
  bassDb: Float64Array;
  percEnv: Float64Array;
  rms: Float64Array;
  active: Uint8Array;
  /** frame-major chroma: chroma[t * 12 + c] */
  chroma: Float64Array;
}

export interface FeatureResult {
  feat: Features;
  /** frame-major log-mel: melDb[t * N_MELS + m] */
  melDb: Float64Array;
  peakDb: number;
}

/** Prefix sums of y^2 (float64) for fast framed RMS. */
function squarePrefix(y: Float32Array): Float64Array {
  const c = new Float64Array(y.length + 1);
  let s = 0;
  for (let i = 0; i < y.length; i++) {
    s += y[i] * y[i];
    c[i + 1] = s;
  }
  return c;
}

/** librosa.feature.rms(y, frame_length, hop_length, center=True, pad_mode="constant"). */
export function frameRms(y: Float32Array, frameLength: number, hop: number, prefix?: Float64Array): Float64Array {
  const c = prefix ?? squarePrefix(y);
  const n = 1 + Math.floor(y.length / hop);
  const half = frameLength >> 1;
  const out = new Float64Array(n);
  const len = y.length;
  for (let t = 0; t < n; t++) {
    const a = Math.max(0, Math.min(len, t * hop - half));
    const b = Math.max(0, Math.min(len, t * hop - half + frameLength));
    out[t] = Math.sqrt(Math.max(0, c[b] - c[a]) / frameLength);
  }
  return out;
}

/** RMS sampled every hop_s seconds, lightly smoothed and normalized to 0..1. */
export function energyCurve(y: Float32Array, sr: number, hopS = ENERGY_HOP_S): Float64Array {
  const duration = sr ? y.length / sr : 0;
  const n = duration > 0 ? Math.ceil(duration / hopS - 1e-9) : 0;
  if (n === 0) return new Float64Array(0);
  const hop = Math.round(hopS * sr);
  const raw = frameRms(y, 2 * hop, hop);
  const rms = new Float64Array(n);
  for (let i = 0; i < n; i++) rms[i] = raw[Math.min(i, raw.length - 1)];
  const sm = uniformFilterNearest(rms, 3);
  const top = percentile(sm, 99);
  const out = new Float64Array(n);
  if (top > 1e-9) for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.max(0, sm[i] / top));
  return out;
}

/**
 * librosa.onset.onset_strength(S=specDb) over bands [0, nBands) (lag 1, mean aggregate,
 * centered: shifted by 1 + n_fft // (2 * hop) frames), then re-aligned one frame earlier.
 */
function flux(specDb: Float64Array, n: number, stride: number, nBands: number): Float64Array {
  const out = new Float64Array(n);
  const shift = 1 + Math.floor(N_FFT / (2 * HOP)) - ONSET_LAG_FRAMES; // = 2
  // out[t] = mean_f max(0, S[t-shift+1] - S[t-shift]) for valid t, last frame 0
  for (let t = shift; t < n - ONSET_LAG_FRAMES; t++) {
    const cur = (t - shift + 1) * stride;
    const prev = (t - shift) * stride;
    let s = 0;
    for (let f = 0; f < nBands; f++) {
      const d = specDb[cur + f] - specDb[prev + f];
      if (d > 0) s += d;
    }
    out[t] = s / nBands;
  }
  return out;
}

export function computeFeatures(y: Float32Array, sr: number, onTick?: () => void): FeatureResult {
  const nBins = 1 + (N_FFT >> 1);
  const n = 1 + Math.floor(y.length / HOP);
  const win = hannPeriodic(N_FFT);
  const fft = new RealFFT(N_FFT);
  const melFb = melFilterBank(sr, N_FFT, N_MELS, sr / 2);
  const chromaFb = chromaFilterBank(sr, N_FFT, 12);
  const mel = new Float64Array(n * N_MELS);
  const chroma = new Float64Array(n * 12);
  const frame = new Float64Array(N_FFT);
  const re = new Float64Array(nBins);
  const im = new Float64Array(nBins);
  const pow = new Float64Array(nBins);
  const half = N_FFT >> 1;
  const len = y.length;

  for (let t = 0; t < n; t++) {
    const start = t * HOP - half;
    if (start >= 0 && start + N_FFT <= len) {
      for (let i = 0; i < N_FFT; i++) frame[i] = y[start + i] * win[i];
    } else {
      for (let i = 0; i < N_FFT; i++) {
        const k = start + i;
        frame[i] = k >= 0 && k < len ? y[k] * win[i] : 0;
      }
    }
    fft.forward(frame, re, im);
    for (let k = 0; k < nBins; k++) pow[k] = re[k] * re[k] + im[k] * im[k];
    const mb = t * N_MELS;
    for (let m = 0; m < N_MELS; m++) {
      const { lo, weights } = melFb[m];
      let s = 0;
      for (let k = 0; k < weights.length; k++) s += weights[k] * pow[lo + k];
      mel[mb + m] = s;
    }
    // chroma: raw projection, then max-normalized per frame (norm=inf)
    const cb = t * 12;
    let mx = 0;
    for (let c = 0; c < 12; c++) {
      const row = c * nBins;
      let s = 0;
      for (let k = 0; k < nBins; k++) s += chromaFb[row + k] * pow[k];
      chroma[cb + c] = s;
      if (Math.abs(s) > mx) mx = Math.abs(s);
    }
    if (mx > 0) for (let c = 0; c < 12; c++) chroma[cb + c] /= mx;
    if (onTick && (t & 1023) === 0) onTick();
  }

  let melMax = 0;
  for (let i = 0; i < mel.length; i++) if (mel[i] > melMax) melMax = mel[i];
  const ref = melMax > 0 ? melMax : 1.0;
  const melDb = powerToDbInPlace(Float64Array.from(mel), ref);

  const freqs = melFrequencies(N_MELS, 0, sr / 2);
  let nb = 0;
  for (let i = 0; i < N_MELS; i++) if (freqs[i] <= 200.0) nb++;
  const nBass = Math.max(4, nb);

  // HPSS on the mel spectrogram, kernel (31, 9), power 2, margin 1 (split zeros)
  const harm = medianFilterAxisReflect(mel, n, N_MELS, 31, "outer"); // along time
  const perc = medianFilterAxisReflect(mel, n, N_MELS, 9, "inner"); // along frequency
  const melPerc = new Float64Array(mel.length);
  const TINY = 2.2250738585072014e-308;
  for (let i = 0; i < mel.length; i++) {
    const h = harm[i];
    const p = perc[i];
    const z = Math.max(h, p);
    let mask: number;
    if (z < TINY) mask = 0.5;
    else {
      const a = (p / z) ** 2;
      const b = (h / z) ** 2;
      mask = a / (a + b);
    }
    melPerc[i] = mel[i] * mask;
  }
  const percDb = powerToDbInPlace(melPerc, ref);

  const onsetEnv = flux(melDb, n, N_MELS, N_MELS);
  const bassEnv = flux(melDb, n, N_MELS, nBass);
  const percEnv = flux(percDb, n, N_MELS, N_MELS);

  const bassDb = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    let s = 0;
    for (let m = 0; m < nBass; m++) s += mel[t * N_MELS + m];
    bassDb[t] = s / nBass;
  }
  powerToDbInPlace(bassDb, ref);

  const rms = frameRms(y, N_FFT, HOP);
  const rmsDb = new Float64Array(n);
  for (let t = 0; t < n; t++) rmsDb[t] = (rms[t] + 1e-10) ** 2;
  powerToDbInPlace(rmsDb, 1.0, 1e-10);
  let peakDb = -Infinity;
  for (let t = 0; t < n; t++) if (rmsDb[t] > peakDb) peakDb = rmsDb[t];
  const thr = Math.max(peakDb - ACTIVE_RANGE_DB, SILENCE_DB);
  const active = new Uint8Array(n);
  for (let t = 0; t < n; t++) active[t] = rmsDb[t] > thr ? 1 : 0;

  return {
    feat: { sr, hop: HOP, n, onsetEnv, bassEnv, bassDb, percEnv, rms, active, chroma },
    melDb,
    peakDb,
  };
}
