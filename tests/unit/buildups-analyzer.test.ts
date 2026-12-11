import { describe, expect, it } from "vitest";
import { findBuildUps } from "@/lib/engine/buildups";
import { analyzeSamples } from "@/lib/local/analyzer";

const SR = 22050;

/** A 26 s beat at 120 BPM: kick on every beat, snare every bar half, hi-hats; optionally a snare roll. */
function song(opts: { hats: number; roll?: [number, number] }) {
  const dur = 26;
  const y = new Float32Array(SR * dur);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hit = (t: number, len: number, amp: number, f: (i: number) => number) => {
    const s0 = Math.floor(t * SR);
    for (let i = 0; i < len * SR && s0 + i < y.length; i++) y[s0 + i] += amp * Math.exp(-i / (len * SR * 0.25)) * f(i);
  };
  const inRoll = (t: number) => !!opts.roll && t >= opts.roll[0] && t < opts.roll[1];
  for (let t = 0.25; t < dur; t += 0.5) hit(t, 0.2, 0.5, (i) => Math.sin((2 * Math.PI * 60 * i) / SR));
  for (let t = 0.5; t < dur; t += 1) if (!inRoll(t)) hit(t, 0.12, 0.3, noise);
  for (let t = 0.25; t < dur; t += opts.hats) hit(t, 0.03, 0.08, noise);
  if (opts.roll) for (let t = opts.roll[0]; t < opts.roll[1]; t += 0.0625) hit(t, 0.05, 0.15 + ((t - opts.roll[0]) / 2) * 0.35, noise);
  return analyzeSamples(y, SR, { sensitivity: 0.5, manualBpm: null });
}

describe("drum rolls in real audio", () => {
  it("finds a snare roll", () => {
    const a = song({ hats: 0.25, roll: [14, 16] });
    expect(a.rolls).toHaveLength(1);
    const b = findBuildUps(a);
    expect(b).toHaveLength(1);
    expect(b[0].start).toBeCloseTo(14, 0);
    expect(b[0].end).toBeGreaterThan(15.8);
    expect(b[0].end).toBeLessThan(16.3);
  }, 120_000);

  it("fast hi-hats all through are not a roll", () => {
    expect(findBuildUps(song({ hats: 0.125 }))).toEqual([]);
  }, 120_000);
});
