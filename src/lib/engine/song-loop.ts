/**
 * "Continue video" with a song shorter than the videos: the song plays again from its start
 * (as many times as needed) instead of parts of the videos being dropped. The beats, the song's
 * analysis and the music clips repeat with it, so cuts and beat effects stay on the beats to
 * the end of the videos.
 */
import type { BeatAnalysis, BeatMarker } from "./types";

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** How many times the song plays for `want` seconds of reel (1 = once, no repeat). */
export function songRepeats(songLength: number, want: number): number {
  if (!(songLength > 1) || !(want > songLength + 0.25)) return 1;
  return Math.min(50, Math.ceil((want - 0.25) / songLength));
}

/** Copy k of a repeated beat marker gets its own id (copy 0 keeps the song's own). */
export const loopBeatId = (id: string, k: number) => (k ? `${id}@${k}` : id);
/** The song's own beat marker for a (possibly repeated) id. */
export const baseBeatId = (id: string) => id.replace(/@\d+$/, "");

/** The song's beat markers played `n` times in a row (each copy `songLength` later). */
export function loopMarkers(beats: BeatMarker[], songLength: number, n: number): BeatMarker[] {
  if (n <= 1) return beats;
  const out: BeatMarker[] = [];
  for (let k = 0; k < n; k++) {
    for (const b of beats) {
      // A beat right at the end of the song is the next copy's first beat.
      if (k < n - 1 && b.time > songLength - 0.05) continue;
      out.push({ ...b, id: loopBeatId(b.id, k), time: r3(b.time + k * songLength) });
    }
  }
  return out;
}

/** The song's analysis as if the song were `n` times as long (it plays again from its start). */
export function loopAnalysis(a: BeatAnalysis, n: number): BeatAnalysis {
  if (n <= 1) return a;
  const D = a.duration;
  const shift = <T extends { time: number }>(xs: T[] | undefined) => {
    const out: T[] = [];
    for (let k = 0; k < n; k++) for (const x of xs ?? []) if (k === n - 1 || x.time < D - 0.05) out.push({ ...x, time: r3(x.time + k * D) });
    return out;
  };
  const spans = <T extends { start: number; end: number }>(xs: T[] | undefined) => {
    const out: T[] = [];
    for (let k = 0; k < n; k++) for (const x of xs ?? []) out.push({ ...x, start: r3(x.start + k * D), end: r3(x.end + k * D) });
    return out;
  };
  const hop = a.energy.hop;
  const values: number[] = [];
  const total = Math.ceil((n * D) / hop);
  for (let i = 0; i < total; i++) {
    const t = (i * hop) % D;
    values.push(a.energy.values[Math.min(a.energy.values.length - 1, Math.floor(t / hop))] ?? 0);
  }
  const barsPerCopy = (a.beats.at(-1)?.bar ?? 0) + 1;
  const beats: BeatAnalysis["beats"] = [];
  for (let k = 0; k < n; k++) for (const b of a.beats) if (k === n - 1 || b.time < D - 0.05) beats.push({ ...b, time: r3(b.time + k * D), bar: b.bar + k * barsPerCopy });
  const downbeats: number[] = [];
  for (let k = 0; k < n; k++) for (const t of a.downbeats) if (k === n - 1 || t < D - 0.05) downbeats.push(r3(t + k * D));
  return {
    ...a,
    duration: r3(n * D),
    beats,
    downbeats,
    onsets: shift(a.onsets),
    energy: { hop, values },
    tempoCurve: shift(a.tempoCurve),
    tempoChanges: shift(a.tempoChanges),
    sections: spans(a.sections),
    ...(a.rolls ? { rolls: spans(a.rolls) } : {}),
    ...(a.bass ? { bass: shift(a.bass) } : {}),
  };
}
