import { describe, expect, it } from "vitest";
import { analyzeSamples } from "@/lib/local/analyzer";
import { markersFromAnalysis } from "@/lib/engine/project";

const SR = 22050;

function noise(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** One-pole low-pass, in place. */
function lowpass(x: Float64Array, hz: number): Float64Array {
  const a = Math.exp((-2 * Math.PI * hz) / SR);
  const out = new Float64Array(x.length);
  let y = 0;
  for (let i = 0; i < x.length; i++) out[i] = y = (1 - a) * x[i] + a * y;
  return out;
}

/**
 * A drum loop, one hit per beat: kick, snare, kick, hi-hat. Odd bars are played softer.
 * Returns the samples and, for each beat, which drum and whether the bar is loud.
 */
function drumLoop(bpm = 100, bars = 10) {
  const period = 60 / bpm;
  const y = new Float64Array(Math.ceil((0.5 + bars * 4 * period + 1) * SR));
  const rnd = noise(7);
  const hits: { t: number; drum: "kick" | "snare" | "hat"; loud: boolean }[] = [];
  for (let i = 0; i < bars * 4; i++) {
    const t = 0.5 + i * period;
    const drum = (["kick", "snare", "kick", "hat"] as const)[i % 4];
    const loud = Math.floor(i / 4) % 2 === 0;
    hits.push({ t, drum, loud });
    const gain = loud ? 1 : 0.3;
    const a = Math.round(t * SR);
    const len = Math.round((drum === "kick" ? 0.3 : drum === "snare" ? 0.18 : 0.06) * SR);
    const raw = new Float64Array(len);
    for (let k = 0; k < len; k++) raw[k] = rnd();
    // Snare: noise between ~300 Hz and ~3 kHz plus a 190 Hz body. Hi-hat: noise above ~6 kHz.
    const lo3k = lowpass(raw, 3000);
    const lo300 = lowpass(raw, 300);
    const lo6k = lowpass(raw, 6000);
    for (let k = 0; k < len && a + k < y.length; k++) {
      const s = k / SR;
      let v = 0;
      if (drum === "kick") v = Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-s / 0.03)) * s) * Math.exp(-s / 0.09);
      else if (drum === "snare") v = ((lo3k[k] - lo300[k]) * 2.2 + 0.4 * Math.sin(2 * Math.PI * 190 * s)) * Math.exp(-s / 0.05);
      else v = (raw[k] - lo6k[k]) * 0.9 * Math.exp(-s / 0.015);
      y[a + k] += v * gain;
    }
  }
  let m = 0;
  for (const v of y) m = Math.max(m, Math.abs(v));
  return { samples: Float32Array.from(y, (v) => (v / m) * 0.6), hits };
}

describe("instruments and loudness of each beat", () => {
  const { samples, hits } = drumLoop();
  const a = analyzeSamples(samples, SR, { sensitivity: 0.5, manualBpm: null });
  // Pair each played hit with the beat found nearest to it.
  const pairs = hits
    .map((h) => ({ h, b: a.beats.reduce((best, b) => (Math.abs(b.time - h.t) < Math.abs(best.time - h.t) ? b : best), a.beats[0]) }))
    .filter(({ h, b }) => Math.abs(b.time - h.t) < 0.07);

  it("finds the beats of the loop", () => {
    expect(pairs.length).toBeGreaterThanOrEqual(hits.length * 0.8);
  });

  it("tells kick, snare and hi-hat apart", () => {
    for (const drum of ["kick", "snare", "hat"] as const) {
      const mine = pairs.filter((p) => p.h.drum === drum);
      const right = mine.filter((p) => p.b.inst === drum).length;
      expect(right / mine.length, `${drum}: ${mine.map((p) => p.b.inst).join(",")}`).toBeGreaterThanOrEqual(0.75);
    }
  });

  it("rates loud bars louder than soft bars", () => {
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const loud = avg(pairs.filter((p) => p.h.loud).map((p) => p.b.level ?? 0));
    const soft = avg(pairs.filter((p) => !p.h.loud).map((p) => p.b.level ?? 0));
    expect(loud).toBeGreaterThan(soft + 0.3);
    for (const b of a.beats) {
      expect(b.level).toBeGreaterThanOrEqual(0);
      expect(b.level).toBeLessThanOrEqual(1);
    }
  });

  it("keeps instrument and loudness on the beat markers", () => {
    const m = markersFromAnalysis(a);
    expect(m.filter((x) => x.inst).length).toBeGreaterThan(m.length * 0.8);
    expect(m.every((x) => typeof x.level === "number")).toBe(true);
    expect(m.every((x) => typeof x.db === "number")).toBe(true);
  });

  it("measures real dB: soft bars (played at 0.3×) sit about 10 dB under the loud ones", () => {
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    // The same drum, loud bar against soft bar (a hi-hat is quieter than a kick anyway).
    for (const drum of ["kick", "snare", "hat"] as const) {
      const loud = avg(pairs.filter((p) => p.h.loud && p.h.drum === drum).map((p) => p.b.db ?? 0));
      const soft = avg(pairs.filter((p) => !p.h.loud && p.h.drum === drum).map((p) => p.b.db ?? 0));
      // 0.3× = -10.5 dB; the drums' decay and the frame size blur it a little.
      expect(loud - soft, `${drum}: loud ${loud.toFixed(1)} dB, soft ${soft.toFixed(1)} dB`).toBeGreaterThan(6);
      expect(loud - soft).toBeLessThan(15);
    }
    // 0 dB = the loudest beats.
    expect(Math.max(...a.beats.map((b) => b.db ?? -99))).toBe(0);
    for (const b of a.beats) expect(b.db).toBeLessThanOrEqual(0);
  });
});

describe("effects and transitions by instrument / loudness", () => {
  it("puts an effect only on the beats of the group, and finds the cuts on them", async () => {
    const { fakeProject } = await import("../fixtures");
    const { generateReel } = await import("@/lib/engine/generator");
    const { beatsInGroup, cutsOnBeats, fillMissingBeats, hasBeatSounds, inBeatGroup, levelTier } = await import("@/lib/engine/beat-fill");
    const { timelineBeats } = await import("@/lib/engine/timeline-ops");
    const { project, assets } = fakeProject({ duration: 60, reelLength: 15 });
    expect(hasBeatSounds(project)).toBe(false);
    // Kick, snare, kick, hat on each bar; loudness rising through the song.
    project.beats = project.beats.map((b, i) => ({ ...b, inst: (["kick", "snare", "kick", "hat"] as const)[i % 4], level: Math.round((i / (project.beats.length - 1)) * 100) / 100 }));
    expect(hasBeatSounds(project)).toBe(true);
    project.clips = generateReel(project, assets, { seed: "s1", styleId: "dynamic", mode: "full" }).clips.filter((c) => c.trackId !== "fx");
    const kicks = beatsInGroup(project, "kick");
    expect(kicks.length).toBeGreaterThan(4);
    expect(kicks.every((b) => b.inst === "kick")).toBe(true);
    const add = fillMissingBeats(project, "flash", (b) => inBeatGroup(b, "kick"));
    expect(add.length).toBe(kicks.length);
    const beatAt = new Map(timelineBeats(project).map((b) => [b.t, b]));
    expect(add.every((c) => beatAt.get(c.start)?.inst === "kick" && c.fx?.kind === "flash")).toBe(true);
    // Running it again adds nothing: those beats already have an effect.
    project.clips.push(...add);
    expect(fillMissingBeats(project, "flash", (b) => inBeatGroup(b, "kick")).length).toBe(0);
    // Cuts that land on a loud beat.
    const loudCuts = cutsOnBeats(project, "loud");
    const loudTimes = beatsInGroup(project, "loud").map((b) => b.t);
    for (const id of loudCuts) {
      const c = project.clips.find((x) => x.id === id)!;
      expect(loudTimes.some((t) => Math.abs(t - c.start) <= 0.06)).toBe(true);
    }
    expect([levelTier(0.9), levelTier(0.5), levelTier(0.1), levelTier(undefined)]).toEqual(["loud", "medium", "soft", null]);
  });
});
