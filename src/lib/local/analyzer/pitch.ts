/**
 * How deep or high every sound of a song is: for each one found by notes.ts, how much louder each pitch
 * band gets with it. Used by "Beat Steps", where the user chooses which sounds the ball lands on by their
 * pitch (Hz) and loudness (dB). The sounds themselves, their times and strengths, are not touched.
 *
 * The moment right before a sound is compared with the one right after it, so a deep note that is only
 * held doesn't make the hi-hat over it "deep". Deep bands lie close together and need a longer piece of
 * the sound than high ones, whose hits are over at once.
 */
import { BAND_EDGES, encodeBands } from "../../engine/beat-steps-heavy";
import { ComplexFFT } from "./dsp";
import type { SongNote } from "./notes";

/** Up to this pitch (Hz) the long piece is used: 93 ms, which tells sounds 20 Hz apart. */
const DEEP = 441;
const LONG = 2048;
const SHORT = 1024;
/** How fast the pieces open at the start of a sound (seconds): the time it is found at can be a little off. */
const OPEN = 0.012;

interface Ear {
  n: number;
  fft: ComplexFFT;
  /** How much each moment before the sound counts; the same mirrored after it. */
  win: Float64Array;
  open: number;
  /** Every band's share of every line of the spectrum. */
  bands: { band: number; lo: number; share: Float64Array }[];
}

function ear(n: number, sr: number, from: number, to: number): Ear {
  const open = Math.round(OPEN * sr);
  const win = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    // Steep where the sound starts, slow on the other side: what is closest to it counts most.
    win[i] = i < open ? 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / open) : 0.5 + 0.5 * Math.cos((Math.PI * (i - open + 0.5)) / (n - open));
    sum += win[i] * win[i];
  }
  const size = 1 / Math.sqrt(sum * n);
  for (let i = 0; i < n; i++) win[i] *= size;
  const line = sr / n;
  const bands: Ear["bands"] = [];
  for (let b = 0; b < BAND_EDGES.length - 1; b++) {
    const [a, z] = [BAND_EDGES[b], BAND_EDGES[b + 1]];
    if (a < from || z > to) continue;
    const lo = Math.max(1, Math.floor(a / line + 0.5));
    const hi = Math.min(n / 2 - 1, Math.ceil(z / line - 0.5));
    bands.push({ band: b, lo, share: Float64Array.from({ length: hi - lo + 1 }, (_, i) => Math.max(0, Math.min(z, (lo + i + 0.5) * line) - Math.max(a, (lo + i - 0.5) * line)) / line) });
  }
  return { n, fft: new ComplexFFT(n), win, open, bands };
}

/** The same sounds, each with its `bands`: one letter for each pitch band, 1 dB apart, against the loudest one of the song. */
export function addBands(y: Float32Array, sr: number, notes: SongNote[]): (SongNote & { bands: string })[] {
  const count = BAND_EDGES.length - 1;
  const ears = [ear(LONG, sr, 0, DEEP), ear(SHORT, sr, DEEP, Infinity)];
  const rise = notes.map(() => new Float64Array(count));
  for (const { n, fft, win, open, bands } of ears) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    /** How loud every line of the spectrum is before the sound and after it. */
    const [was, now] = [new Float64Array(n / 2 + 1), new Float64Array(n / 2 + 1)];
    notes.forEach((note, k) => {
      const at = Math.round(note.time * sr);
      // Both pieces go through one transform: before the sound as its real, after it as its imaginary part.
      for (let i = 0; i < n; i++) {
        const [a, b] = [at - 1 - i + (open >> 1), at + i - (open >> 1)];
        re[i] = a >= 0 && a < y.length ? y[a] * win[i] : 0;
        im[i] = b >= 0 && b < y.length ? y[b] * win[i] : 0;
      }
      fft.transform(re, im);
      for (let q = 1; q < n / 2; q++) {
        const o = n - q;
        was[q] = (re[q] + re[o]) ** 2 + (im[q] - im[o]) ** 2;
        now[q] = (im[q] + im[o]) ** 2 + (re[o] - re[q]) ** 2;
      }
      for (const { band, lo, share } of bands) {
        let [more, fresh] = [0, 0];
        for (let i = 0; i < share.length; i++) {
          const q = lo + i;
          more += share[i] * (now[q] - was[q]);
          // Another note right after one that was as loud: its own lines are new, where the last one stops doesn't count.
          // (Beside a line that was there: only a voice that wavers.)
          fresh += share[i] * Math.max(0, now[q] - 2 * Math.max(was[q - 1], was[q], was[q + 1]));
        }
        rise[k][band] = Math.max(0, more, fresh);
      }
    });
  }
  let top = 0;
  for (const r of rise) for (const v of r) top = Math.max(top, v);
  return notes.map((note, k) => ({ ...note, bands: encodeBands(rise[k], top) }));
}
