/**
 * Small DSP toolkit for the in-browser beat analyzer: FFT, windows, resampling, filters and the
 * numpy/scipy/librosa helpers the analysis needs (percentile, median, power_to_db, ...).
 * Pure TypeScript (no DOM), typed arrays only.
 */

/* ------------------------------------------------------------------ */
/* FFT                                                                 */
/* ------------------------------------------------------------------ */

/** In-place iterative radix-2 complex FFT (forward, unnormalized). */
export class ComplexFFT {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(n: number) {
    if (n < 1 || (n & (n - 1)) !== 0) throw new Error(`FFT size must be a power of two (got ${n})`);
    this.n = n;
    this.rev = new Uint32Array(n);
    let bits = 0;
    while (1 << bits < n) bits++;
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n >> 1);
    this.sin = new Float64Array(n >> 1);
    for (let i = 0; i < n >> 1; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
  }

  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    const cosT = this.cos;
    const sinT = this.sin;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, tw = 0; k < half; k++, tw += step) {
          const a = start + k;
          const b = a + half;
          const wr = cosT[tw];
          const wi = sinT[tw];
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

/** Real-input FFT of size n (power of two) via one complex FFT of size n/2. */
export class RealFFT {
  readonly n: number;
  private readonly half: ComplexFFT;
  private readonly zr: Float64Array;
  private readonly zi: Float64Array;
  private readonly wr: Float64Array;
  private readonly wi: Float64Array;

  constructor(n: number) {
    if (n < 4) throw new Error("RealFFT size must be >= 4");
    this.n = n;
    const m = n >> 1;
    this.half = new ComplexFFT(m);
    this.zr = new Float64Array(m);
    this.zi = new Float64Array(m);
    this.wr = new Float64Array(m + 1);
    this.wi = new Float64Array(m + 1);
    for (let k = 0; k <= m; k++) {
      this.wr[k] = Math.cos((2 * Math.PI * k) / n);
      this.wi[k] = -Math.sin((2 * Math.PI * k) / n);
    }
  }

  /** Spectrum bins 0..n/2 of `input` (length n) into outRe/outIm (length n/2 + 1). */
  forward(input: Float64Array, outRe: Float64Array, outIm: Float64Array): void {
    const m = this.n >> 1;
    const zr = this.zr;
    const zi = this.zi;
    for (let k = 0; k < m; k++) {
      zr[k] = input[2 * k];
      zi[k] = input[2 * k + 1];
    }
    this.half.transform(zr, zi);
    for (let k = 0; k <= m; k++) {
      const a = k === m ? 0 : k;
      const b = k === 0 ? 0 : m - k;
      const ar = zr[a];
      const ai = zi[a];
      const br = zr[b];
      const bi = -zi[b]; // conj(Z[m-k])
      const er = 0.5 * (ar + br);
      const ei = 0.5 * (ai + bi);
      // O = (Z[k] - conj(Z[m-k])) / (2i)
      const dr = ar - br;
      const di = ai - bi;
      const or = 0.5 * di;
      const oi = -0.5 * dr;
      const wr = this.wr[k];
      const wi = this.wi[k];
      outRe[k] = er + wr * or - wi * oi;
      outIm[k] = ei + wr * oi + wi * or;
    }
  }
}

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/* ------------------------------------------------------------------ */
/* Windows                                                             */
/* ------------------------------------------------------------------ */

/** scipy.signal.get_window("hann", n, fftbins=True): periodic Hann. */
export function hannPeriodic(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** numpy.hanning(n): symmetric Hann. */
export function hanningSymmetric(n: number): Float64Array {
  const w = new Float64Array(n);
  if (n === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 200; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

/* ------------------------------------------------------------------ */
/* Resampling                                                          */
/* ------------------------------------------------------------------ */

const RS_ZERO_CROSSINGS = 12;
const RS_TABLE_RES = 512;
const RS_BETA = 9;
const RS_ROLLOFF = 0.96;
let rsTable: Float64Array | null = null;

function resampleTable(): Float64Array {
  if (rsTable) return rsTable;
  const N = RS_ZERO_CROSSINGS;
  const size = N * RS_TABLE_RES + 2;
  const t = new Float64Array(size);
  const i0b = besselI0(RS_BETA);
  for (let i = 0; i < size; i++) {
    const u = i / RS_TABLE_RES;
    if (u >= N) {
      t[i] = 0;
      continue;
    }
    const sinc = u === 0 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
    const r = u / N;
    t[i] = (sinc * besselI0(RS_BETA * Math.sqrt(1 - r * r))) / i0b;
  }
  rsTable = t;
  return t;
}

/**
 * Band-limited (Kaiser-windowed sinc) resampling, like FFmpeg's swresample, which the server
 * pipeline uses to convert uploads to 22.05 kHz before analysis.
 */
export function resample(x: Float32Array, srIn: number, srOut: number): Float32Array {
  if (srIn === srOut) return x;
  const ratio = srOut / srIn;
  const outLen = Math.max(0, Math.round(x.length * ratio));
  const out = new Float32Array(outLen);
  const fc = Math.min(1, ratio) * RS_ROLLOFF; // cutoff, as a fraction of the input Nyquist
  const reach = RS_ZERO_CROSSINGS / fc; // kernel half-width in input samples
  const table = resampleTable();
  const res = RS_TABLE_RES;
  const n = x.length;
  for (let j = 0; j < outLen; j++) {
    const c = j / ratio;
    let i0 = Math.ceil(c - reach);
    let i1 = Math.floor(c + reach);
    if (i0 < 0) i0 = 0;
    if (i1 > n - 1) i1 = n - 1;
    let acc = 0;
    for (let i = i0; i <= i1; i++) {
      const u = Math.abs(i - c) * fc * res;
      const k = u | 0;
      const f = u - k;
      const h = table[k] + f * (table[k + 1] - table[k]);
      acc += x[i] * h;
    }
    out[j] = acc * fc;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Rounding (Python semantics)                                         */
/* ------------------------------------------------------------------ */

/** Python round(x) / numpy.round for integers: round half to even. */
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  if (Math.abs(x % 1) === 0.5 && r % 2 !== 0) return r - 1;
  return r;
}

/** numpy.round(x, decimals). */
export function npRound(x: number, decimals: number): number {
  const s = 10 ** decimals;
  return roundHalfEven(x * s) / s;
}

/** Python round(float(x), d) (correctly rounded decimal). */
export function pyRound(x: number, d: number): number {
  if (!Number.isFinite(x)) return x;
  const v = Number(x.toFixed(d));
  return v === 0 ? 0 : v;
}

export const r3 = (x: number): number => pyRound(x, 3);

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

function sortedCopy(x: ArrayLike<number>): Float64Array {
  const s = Float64Array.from(x as ArrayLike<number>);
  s.sort();
  return s;
}

/** numpy.percentile (linear interpolation). */
export function percentile(x: ArrayLike<number>, q: number): number {
  const n = x.length;
  if (n === 0) return NaN;
  const s = sortedCopy(x);
  const pos = (q / 100) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  const f = pos - lo;
  return s[lo] + (s[hi] - s[lo]) * f;
}

export function median(x: ArrayLike<number>): number {
  const n = x.length;
  if (n === 0) return NaN;
  const s = sortedCopy(x);
  const h = n >> 1;
  return n % 2 ? s[h] : 0.5 * (s[h - 1] + s[h]);
}

export function mean(x: ArrayLike<number>, a = 0, b = x.length): number {
  if (b <= a) return NaN;
  let s = 0;
  for (let i = a; i < b; i++) s += x[i];
  return s / (b - a);
}

/** Population standard deviation (ddof = 0) or sample (ddof = 1). */
export function std(x: ArrayLike<number>, ddof = 0): number {
  const n = x.length;
  const m = mean(x);
  let s = 0;
  for (let i = 0; i < n; i++) s += (x[i] - m) * (x[i] - m);
  return Math.sqrt(s / (n - ddof));
}

export function maxOf(x: ArrayLike<number>, a = 0, b = x.length): number {
  let m = -Infinity;
  for (let i = a; i < b; i++) if (x[i] > m) m = x[i];
  return m;
}

/** First index of the maximum (numpy.argmax). */
export function argmax(x: ArrayLike<number>, a = 0, b = x.length): number {
  let m = -Infinity;
  let idx = a;
  for (let i = a; i < b; i++) {
    if (x[i] > m) {
      m = x[i];
      idx = i;
    }
  }
  return idx;
}

/* ------------------------------------------------------------------ */
/* Filters (scipy.ndimage semantics)                                   */
/* ------------------------------------------------------------------ */

/** scipy "reflect" boundary (d c b a | a b c d | d c b a). */
export function reflectIndex(i: number, n: number): number {
  if (n === 1) return 0;
  const p = 2 * n;
  let k = i % p;
  if (k < 0) k += p;
  return k >= n ? p - 1 - k : k;
}

function nearestIndex(i: number, n: number): number {
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

/**
 * Running median with an odd window over a strided series (sorted sliding window).
 * `get(i)` reads element i of the series; boundary handled by `bound`.
 */
function runningMedian(
  n: number,
  size: number,
  read: (i: number) => number,
  bound: (i: number, n: number) => number,
  write: (i: number, v: number) => void,
): void {
  const h = size >> 1;
  const win = new Float64Array(size);
  for (let k = 0; k < size; k++) win[k] = read(bound(k - h, n));
  win.sort();
  for (let i = 0; i < n; i++) {
    write(i, win[h]);
    if (i === n - 1) break;
    const out = read(bound(i - h, n));
    const inn = read(bound(i + h + 1, n));
    if (out === inn) continue;
    // remove `out`
    let lo = 0;
    let hi = size - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (win[mid] < out) lo = mid + 1;
      else hi = mid;
    }
    let pos = lo;
    // insert `inn` keeping order
    if (inn > out) {
      while (pos + 1 < size && win[pos + 1] < inn) {
        win[pos] = win[pos + 1];
        pos++;
      }
      win[pos] = inn;
    } else {
      while (pos > 0 && win[pos - 1] > inn) {
        win[pos] = win[pos - 1];
        pos--;
      }
      win[pos] = inn;
    }
  }
}

/** scipy.ndimage.median_filter on a 1-D array (odd size) with mode "nearest". */
export function medianFilterNearest(x: ArrayLike<number>, size: number): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  runningMedian(n, size, (i) => x[i], nearestIndex, (i, v) => (out[i] = v));
  return out;
}

/**
 * 2-D median filter along one axis of a row-major matrix with scipy "reflect" boundaries.
 * The matrix has `outer` rows of `inner` columns; axis "inner" filters within a row, "outer"
 * filters down a column.
 */
export function medianFilterAxisReflect(
  src: Float64Array,
  outer: number,
  inner: number,
  size: number,
  axis: "inner" | "outer",
): Float64Array {
  const out = new Float64Array(src.length);
  if (axis === "outer") {
    for (let c = 0; c < inner; c++) {
      runningMedian(outer, size, (i) => src[i * inner + c], reflectIndex, (i, v) => (out[i * inner + c] = v));
    }
  } else {
    for (let r = 0; r < outer; r++) {
      const base = r * inner;
      runningMedian(inner, size, (i) => src[base + i], reflectIndex, (i, v) => (out[base + i] = v));
    }
  }
  return out;
}

/** scipy.ndimage.uniform_filter1d with mode "nearest". */
export function uniformFilterNearest(x: ArrayLike<number>, size: number): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  const left = size >> 1; // scipy origin 0: window [i - size//2, i + (size-1) - size//2]
  const right = size - 1 - left;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i - left; k <= i + right; k++) s += x[nearestIndex(k, n)];
    out[i] = s / size;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* librosa helpers                                                     */
/* ------------------------------------------------------------------ */

/** librosa.power_to_db(S, ref=ref, amin=1e-10, top_db=80) in place. */
export function powerToDbInPlace(S: Float64Array, ref: number, amin = 1e-10, topDb: number | null = 80): Float64Array {
  const off = 10 * Math.log10(Math.max(amin, Math.abs(ref)));
  let mx = -Infinity;
  for (let i = 0; i < S.length; i++) {
    const v = 10 * Math.log10(Math.max(amin, S[i])) - off;
    S[i] = v;
    if (v > mx) mx = v;
  }
  if (topDb != null) {
    const floor = mx - topDb;
    for (let i = 0; i < S.length; i++) if (S[i] < floor) S[i] = floor;
  }
  return S;
}

/** librosa.autocorrelate(x, max_size) computed directly (exact, O(n * maxSize)). */
export function autocorrelate(x: ArrayLike<number>, maxSize: number): Float64Array {
  const n = x.length;
  const m = Math.min(maxSize, n);
  const out = new Float64Array(m);
  for (let lag = 0; lag < m; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += x[i] * x[i - lag];
    out[lag] = s;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Filter banks                                                        */
/* ------------------------------------------------------------------ */

function hzToMel(f: number): number {
  const fSp = 200 / 3;
  const minLogHz = 1000;
  const minLogMel = minLogHz / fSp;
  const logstep = Math.log(6.4) / 27;
  return f >= minLogHz ? minLogMel + Math.log(f / minLogHz) / logstep : f / fSp;
}

function melToHz(m: number): number {
  const fSp = 200 / 3;
  const minLogHz = 1000;
  const minLogMel = minLogHz / fSp;
  const logstep = Math.log(6.4) / 27;
  return m >= minLogMel ? minLogHz * Math.exp(logstep * (m - minLogMel)) : fSp * m;
}

/** librosa.mel_frequencies(n_mels, fmin, fmax, htk=False). */
export function melFrequencies(nMels: number, fmin: number, fmax: number): Float64Array {
  const a = hzToMel(fmin);
  const b = hzToMel(fmax);
  const out = new Float64Array(nMels);
  for (let i = 0; i < nMels; i++) out[i] = melToHz(nMels === 1 ? a : a + ((b - a) * i) / (nMels - 1));
  return out;
}

export interface SparseFilter {
  lo: number;
  weights: Float64Array;
}

/** librosa.filters.mel(sr, n_fft, n_mels, fmin=0, fmax, norm="slaney") as sparse rows. */
export function melFilterBank(sr: number, nFft: number, nMels: number, fmax: number): SparseFilter[] {
  const nBins = 1 + (nFft >> 1);
  const fftFreqs = new Float64Array(nBins);
  for (let k = 0; k < nBins; k++) fftFreqs[k] = (k * (sr / 2)) / (nBins - 1);
  const melF = melFrequencies(nMels + 2, 0, fmax);
  const out: SparseFilter[] = [];
  for (let i = 0; i < nMels; i++) {
    const d0 = melF[i + 1] - melF[i];
    const d1 = melF[i + 2] - melF[i + 1];
    const enorm = 2 / (melF[i + 2] - melF[i]);
    const row = new Float64Array(nBins);
    let lo = -1;
    let hi = -1;
    for (let k = 0; k < nBins; k++) {
      const lower = -(melF[i] - fftFreqs[k]) / d0;
      const upper = (melF[i + 2] - fftFreqs[k]) / d1;
      const w = Math.max(0, Math.min(lower, upper));
      if (w > 0) {
        row[k] = w * enorm;
        if (lo < 0) lo = k;
        hi = k;
      }
    }
    out.push(lo < 0 ? { lo: 0, weights: new Float64Array(0) } : { lo, weights: row.slice(lo, hi + 1) });
  }
  return out;
}

/** librosa.filters.chroma(sr, n_fft, n_chroma=12, tuning=0, ctroct=5, octwidth=2, norm=2, base_c=True). Row-major (12 x nBins). */
export function chromaFilterBank(sr: number, nFft: number, nChroma = 12): Float64Array {
  const ctroct = 5.0;
  const octwidth = 2;
  const frqbins = new Float64Array(nFft);
  const a440 = 440.0; // tuning 0
  for (let k = 1; k < nFft; k++) {
    const f = (k * sr) / nFft;
    frqbins[k] = nChroma * Math.log2(f / (a440 / 16));
  }
  frqbins[0] = frqbins[1] - 1.5 * nChroma;
  const binwidth = new Float64Array(nFft);
  for (let k = 0; k < nFft - 1; k++) binwidth[k] = Math.max(frqbins[k + 1] - frqbins[k], 1.0);
  binwidth[nFft - 1] = 1;
  const nChroma2 = roundHalfEven(nChroma / 2);
  const wts = new Float64Array(nChroma * nFft);
  for (let c = 0; c < nChroma; c++) {
    for (let k = 0; k < nFft; k++) {
      let D = frqbins[k] - c;
      const v = D + nChroma2 + 10 * nChroma;
      D = (((v % nChroma) + nChroma) % nChroma) - nChroma2;
      wts[c * nFft + k] = Math.exp(-0.5 * ((2 * D) / binwidth[k]) ** 2);
    }
  }
  // normalize each column (L2), then octave weighting
  for (let k = 0; k < nFft; k++) {
    let s = 0;
    for (let c = 0; c < nChroma; c++) s += wts[c * nFft + k] ** 2;
    const nrm = Math.sqrt(s);
    const g = Math.exp(-0.5 * ((frqbins[k] / nChroma - ctroct) / octwidth) ** 2);
    for (let c = 0; c < nChroma; c++) wts[c * nFft + k] = (nrm > 0 ? wts[c * nFft + k] / nrm : wts[c * nFft + k]) * g;
  }
  // base_c: roll rows by -3
  const nBins = 1 + (nFft >> 1);
  const out = new Float64Array(nChroma * nBins);
  const shift = 3 * Math.floor(nChroma / 12);
  for (let c = 0; c < nChroma; c++) {
    const src = (c + shift) % nChroma;
    for (let k = 0; k < nBins; k++) out[c * nBins + k] = wts[src * nFft + k];
  }
  return out;
}
