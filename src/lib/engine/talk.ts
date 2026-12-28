/** Where someone talks in a recording, so the silent gaps of the chat can be cut out. Pure. */
import type { AskSetup, Asset } from "./types";
import { validCut } from "./cuts";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Loudness is measured in steps of this many seconds. */
const HOP = 0.03;
/** A pause shorter than this is part of talking and stays. */
const PAUSE = 0.5;
/** Kept before and after each talking part, so no word is clipped. */
const PAD = 0.14;
/** Shorter sounds (a knock, a click) are not talking. */
const SHORTEST = 0.18;

/** The talking parts [start, end] of mono samples. Empty when the recording is silent. */
export function talkParts(samples: Float32Array, rate: number): [number, number][] {
  const step = Math.max(1, Math.round(HOP * rate));
  const n = Math.floor(samples.length / step);
  const level = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * step; k < (i + 1) * step; k++) s += samples[k] * samples[k];
    level[i] = Math.sqrt(s / step);
  }
  if (!n) return [];
  const sorted = Float32Array.from(level).sort();
  const noise = sorted[Math.floor(n * 0.15)];
  const loud = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
  if (loud < 0.003) return [];
  const total = samples.length / rate;
  // No clear difference between loud and quiet (talking all the time, or a noisy gym): keep all of it.
  if (loud < noise * 2.5) return [[0, r3(total)]];
  // A third of the way up from the room's noise to the voice, counted in loudness steps (log).
  const gate = noise > 0 ? Math.max(loud * 0.06, noise * Math.pow(loud / noise, 0.35)) : loud * 0.06;

  const raw: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (level[i] < gate) continue;
    const a = i * HOP;
    const last = raw[raw.length - 1];
    if (last && a - last[1] <= PAUSE) last[1] = a + HOP;
    else raw.push([a, a + HOP]);
  }
  const out: [number, number][] = [];
  for (const [a, b] of raw) {
    if (b - a < SHORTEST) continue;
    const s = Math.max(0, a - PAD);
    const e = Math.min(total, b + PAD);
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = r3(e);
    else out.push([r3(s), r3(e)]);
  }
  return out;
}

/** The pieces of the chat video that play: the part the user picked, without its silent gaps. */
export function chatPieces(chat: NonNullable<AskSetup["chat"]>, asset: Asset): [number, number][] {
  const cut = validCut(chat.cut, asset) ?? { in: 0, out: asset.duration ?? 0 };
  const whole: [number, number][] = [[cut.in, cut.out]];
  if (!chat.tight || !chat.talk?.length) return whole;
  const parts = chat.talk.map(([a, b]): [number, number] => [r3(Math.max(a, cut.in)), r3(Math.min(b, cut.out))]).filter(([a, b]) => b - a >= 0.2);
  return parts.length ? parts : whole;
}

export const chatLength = (pieces: [number, number][]) => r3(pieces.reduce((s, [a, b]) => s + b - a, 0));
