/**
 * What each beat sounds like, from the spectrum at that moment:
 *  - instrument: "kick" (kick drum / 808, below ~150 Hz), "snare" (snare / clap, ~200 Hz–2.5 kHz),
 *    "hat" (hi-hat / cymbal, above ~5 kHz): the band whose sound jumps the most at the beat,
 *    relative to how much that band usually jumps in this song;
 *  - level: how loud the beat is compared with the song's other beats (0 = softest, 1 = loudest).
 * It is an estimate from frequency bands, not a separation of the instruments.
 */
import type { BeatInstrument } from "@/lib/engine/types";
import { melFrequencies } from "./dsp";
import { N_MELS, type Features } from "./features";

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Rising energy per frame in mel bands [lo, hi). */
function bandFlux(melDb: Float64Array, n: number, lo: number, hi: number): Float64Array {
  const out = new Float64Array(n);
  const w = Math.max(1, hi - lo);
  for (let t = 1; t < n; t++) {
    let s = 0;
    const cur = t * N_MELS;
    const prev = (t - 1) * N_MELS;
    for (let f = lo; f < hi; f++) {
      const d = melDb[cur + f] - melDb[prev + f];
      if (d > 0) s += d;
    }
    out[t] = s / w;
  }
  return out;
}

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const a = [...values].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor((a.length - 1) * q)))];
}

/** Mel band range [lo, hi) covering fromHz..toHz. */
function bands(freqs: Float64Array, fromHz: number, toHz: number): [number, number] {
  let lo = -1;
  let hi = -1;
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] >= fromHz && lo < 0) lo = i;
    if (freqs[i] <= toHz) hi = i + 1;
  }
  lo = Math.max(0, lo);
  return [lo, Math.max(lo + 1, hi)];
}

export interface BeatSound {
  inst?: BeatInstrument;
  level: number;
  /** dB against the song's loudest beats (0 = the loudest). */
  db: number;
}

export function beatSounds(feat: Features, melDb: Float64Array, beats: { time: number; bass?: boolean }[]): BeatSound[] {
  const { n, sr, hop, rms, active } = feat;
  if (!beats.length || n < 4) return beats.map(() => ({ level: 0.5, db: 0 }));
  const freqs = melFrequencies(N_MELS, 0, sr / 2);
  const [l0, l1] = bands(freqs, 0, 150);
  const [m0, m1] = bands(freqs, 200, 2500);
  const [h0, h1] = bands(freqs, 5000, sr / 2);
  const low = bandFlux(melDb, n, l0, l1);
  const mid = bandFlux(melDb, n, m0, m1);
  const high = bandFlux(melDb, n, h0, h1);
  // What a strong jump is in each band for this song (louder frames only).
  const norm = (env: Float64Array) => {
    const vals: number[] = [];
    for (let t = 0; t < n; t++) if (active[t] && env[t] > 0) vals.push(env[t]);
    return quantile(vals, 0.95) || 1;
  };
  const nl = norm(low);
  const nm = norm(mid);
  const nh = norm(high);
  const fps = sr / hop;
  // The hit can sit a little before or after the beat time.
  const peak = (env: Float64Array, f: number) => {
    let m = 0;
    for (let t = Math.max(0, f - 2); t <= Math.min(n - 1, f + 3); t++) m = Math.max(m, env[t]);
    return m;
  };
  const loud = beats.map((b) => {
    const f = Math.round(b.time * fps);
    let m = 0;
    for (let t = Math.max(0, f - 1); t <= Math.min(n - 1, f + 4); t++) m = Math.max(m, rms[t]);
    return 20 * Math.log10(m + 1e-9);
  });
  // Loudness as a rank among the song's beats, so every song uses the whole colour range.
  const order = loud.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const level = new Array<number>(beats.length).fill(0.5);
  if (beats.length > 1) order.forEach(([, i], k) => (level[i] = k / (beats.length - 1)));
  // Real loudness too, in dB under the loudest beats (the top 5 %, so one odd peak doesn't set it).
  const top = order.length ? order[Math.min(order.length - 1, Math.floor((order.length - 1) * 0.95))][0] : 0;
  const db = loud.map((v) => Math.round(Math.max(-60, Math.min(0, v - top)) * 10) / 10 || 0);

  return beats.map((b, i) => {
    const f = Math.round(b.time * fps);
    const L = peak(low, f) / nl;
    const M = peak(mid, f) / nm;
    const H = peak(high, f) / nh;
    let inst: BeatInstrument | undefined;
    // The band that jumps the most decides. A snare's body also rings low (and can count as a bass
    // hit), so the bass mark only settles beats where no band stands out.
    if (L >= 0.45 && L >= M * 0.9 && L >= H * 0.8) inst = "kick";
    else if (M >= 0.4 && M >= H * 0.9) inst = "snare";
    else if (H >= 0.4) inst = "hat";
    else if (b.bass) inst = "kick";
    else if (Math.max(L, M, H) >= 0.25) inst = L >= M && L >= H ? "kick" : M >= H ? "snare" : "hat";
    return inst ? { inst, level: r2(level[i]), db: db[i] } : { level: r2(level[i]), db: db[i] };
  });
}
