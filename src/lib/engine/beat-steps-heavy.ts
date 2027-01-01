/**
 * "Heavy" in a "Beat Steps" reel: the user says which sounds are loud enough for a step. They choose a
 * range of pitch (Hz) and a line (dB); a sound that reaches the line in this range is a landing, and until
 * the next one the ball rolls on a rail. Pure.
 */
import type { BeatStepsSetup, StepsHeavy } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Seconds without a landing after which the ball rolls. */
export const ROLL = 0.65;
/** How far down the line goes (dB), and the pitches there are to choose from (Hz). */
export const LINE_MIN = -30;
export const HZ_MIN = 20;
export const HZ_MAX = 11000;
/** The two ends of the range stay this far apart (times). */
export const HZ_APART = 1.5;

/** Ranges that are one tap away. */
export const HEAVY_RANGES: { id: "deep" | "middle" | "high" | "all"; label: string; title: string; low: number; high: number }[] = [
  { id: "deep", label: "Deep", title: "Kick drum and bass", low: HZ_MIN, high: 160 },
  { id: "middle", label: "Middle", title: "Voices, guitar, piano and the body of a snare", low: 160, high: 4300 },
  { id: "high", label: "High", title: "Hi-hats, claps and shakers", low: 4300, high: HZ_MAX },
  { id: "all", label: "All", title: "Every pitch together: how loud the sound is as a whole", low: HZ_MIN, high: HZ_MAX },
];

/** The heavy beats: the kick drum. */
export const newHeavy = (): StepsHeavy => ({ line: -10, low: HEAVY_RANGES[0].low, high: HEAVY_RANGES[0].high });

/** What is set, inside what is possible. */
export function heavyOf(setup: Pick<BeatStepsSetup, "heavy">): StepsHeavy {
  const h = { ...newHeavy(), ...setup.heavy };
  const low = clamp(h.low, HZ_MIN, HZ_MAX / HZ_APART);
  return { line: clamp(h.line, LINE_MIN, 0), low, high: clamp(h.high, low * HZ_APART, HZ_MAX) };
}

/** The pitch bands every sound is measured in (Hz): one between each two of these. */
export const BAND_EDGES = [20, 54, 97, 161, 269, 441, 764, 1300, 2380, 4318, 7332, 11025];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUE = new Map([...LETTERS].map((c, i) => [c, i]));
/** One letter for each band, 1 dB apart: "_" is as loud as the loudest of the song, "A" nothing. */
export const encodeBands = (power: ArrayLike<number>, top: number): string =>
  Array.from(power, (v) => LETTERS[v > 0 && top > 0 ? Math.max(0, 63 + Math.round(10 * Math.log10(v / top))) : 0]).join("");

/** How much of each band lies in the range (pitch is heard in octaves, so it is measured in them). */
export const bandShares = (low: number, high: number): number[] =>
  BAND_EDGES.slice(1).map((to, i) => Math.max(0, Math.log(Math.min(to, high) / Math.max(BAND_EDGES[i], low))) / Math.log(to / BAND_EDGES[i]));

/** Songs listened to by an older version don't know the pitch of their sounds. */
export const knowsPitch = (notes: readonly { bands?: string }[] | undefined) => !!notes?.some((n) => n.bands);

/** Notes found earlier, with the pitch of the same sounds heard again. */
export function withBands<T extends { time: number; bands?: string }>(notes: readonly T[], again: readonly { time: number; bands?: string }[]): T[] {
  let k = 0;
  return notes.map((n) => {
    while (k + 1 < again.length && Math.abs(again[k + 1].time - n.time) <= Math.abs(again[k].time - n.time)) k++;
    const bands = again[k] && Math.abs(again[k].time - n.time) < 0.04 ? again[k].bands : undefined;
    return bands ? { ...n, bands } : n;
  });
}

/**
 * How loud every sound is in this range, in dB: 0 = the loudest of the song there, -Infinity = not heard
 * there. As long as the pitch isn't known: how much it stands out, whatever the range.
 */
export function heavyLevels(sounds: readonly { strength: number; bands?: string }[], low: number, high: number): number[] {
  const shares = bandShares(low, high);
  const power = knowsPitch(sounds)
    ? sounds.map(({ bands }) => shares.reduce((sum, k, i) => {
        const v = (bands && VALUE.get(bands[i])) || 0;
        return k > 0 && v ? sum + k * 10 ** ((v - 63) / 10) : sum;
      }, 0))
    : sounds.map((s) => s.strength ** 2);
  const top = power.reduce((a, b) => Math.max(a, b), 0);
  // (Rounded, so that a sound that lies right on the line reaches it.)
  return power.map((p) => (top > 0 && p > 0 ? Math.round(1000 * Math.log10(p / top)) / 100 : -Infinity));
}

/** How hard the ball lands on a sound of this loudness: just at the line softly, on the loudest with all its weight. */
export function heavyWeight(level: number, line: number): number {
  const from = Math.min(line, -6);
  return clamp(0.35 + (0.65 * (level - from)) / -from, 0.35, 1);
}
