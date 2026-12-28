import { describe, expect, it } from "vitest";
import { cleanVoice } from "@/lib/local/voice/clean";

const RATE = 48000;
/** Repeatable noise, so the test always hears the same. */
function noise(n: number, amount: number) {
  let s = 12345;
  return Float32Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return (s / 0x7fffffff - 0.5) * 2 * amount;
  });
}
/** Something like a voice: a 140 Hz buzz with harmonics, in syllables. */
const voice = (t: number, amount: number) => {
  let v = 0;
  for (let h = 1; h <= 20; h++) v += Math.sin(2 * Math.PI * 140 * h * t) / h;
  return v * amount * Math.max(0, Math.sin(2 * Math.PI * 3 * t)) ** 0.5;
};
const rms = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += x[i] * x[i];
  return Math.sqrt(s / ((b - a) * RATE));
};
const db = (x: number) => 20 * Math.log10(x);
/** Loud voice 1-4 s, quiet voice 5-8 s, room noise all the time, 10 s. */
function recording(hiss: number) {
  const x = noise(RATE * 10, hiss);
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    if (t > 1 && t < 4) x[i] += voice(t, 0.2);
    if (t > 5 && t < 8) x[i] += voice(t, 0.04);
  }
  return x;
}

describe("Clean voice", () => {
  const raw = recording(0.012);
  const out = cleanVoice(raw, RATE);
  it("keeps the length and never clips", () => {
    expect(out.length).toBe(raw.length);
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThanOrEqual(0.9);
    expect(out.every(Number.isFinite)).toBe(true);
  });
  it("both voices come out about as loud, though one was 14 dB quieter", () => {
    const loud = db(rms(out, 1.5, 3.5));
    const quiet = db(rms(out, 5.5, 7.5));
    expect(db(rms(raw, 1.5, 3.5)) - db(rms(raw, 5.5, 7.5))).toBeGreaterThan(11);
    expect(Math.abs(loud - quiet)).toBeLessThan(2.5);
    expect(loud).toBeGreaterThan(-20);
    expect(loud).toBeLessThan(-12);
  });
  it("the noise is much further below the voice than before", () => {
    const gap = (x: Float32Array) => db(rms(x, 5.5, 7.5)) - db(rms(x, 8.8, 9.8));
    expect(gap(out) - gap(raw)).toBeGreaterThan(9);
  });
  it("the words stay where they were (no delay)", () => {
    let best = 0;
    let at = 0;
    for (let d = -200; d <= 200; d += 5) {
      let s = 0;
      for (let i = RATE * 2; i < RATE * 2.2; i++) s += raw[i] * out[i + d];
      if (s > best) [best, at] = [s, d];
    }
    expect(Math.abs(at)).toBeLessThanOrEqual(20); // under half a millisecond
  });
  it("silence, a very short sound and a noise-free voice are fine", () => {
    expect(cleanVoice(new Float32Array(RATE), RATE).every((v) => v === 0)).toBe(true);
    expect(cleanVoice(new Float32Array(100), RATE)).toHaveLength(100);
    const pure = cleanVoice(recording(0), RATE);
    expect(db(rms(pure, 1.5, 3.5))).toBeGreaterThan(-20);
    expect(rms(pure, 8.8, 9.8)).toBeLessThan(0.001);
  });
});
