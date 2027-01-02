import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/client/api";
import { setSteps } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { generateSteps, heavySounds, newSteps, refreshSteps, restyleSteps, sampleClips, sampleSong, songOf, stepsClips, withPreset, withStep } from "@/lib/engine/beat-steps";
import { BAND_EDGES, bandShares, encodeBands, HEAVY_RANGES, heavyLevels, heavyOf, heavyWeight, HZ_APART, HZ_MAX, HZ_MIN, knowsPitch, LINE_MIN, ROLL, withBands } from "@/lib/engine/beat-steps-heavy";
import { ballAt, type Leg, openRails, type Rail, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { newPair } from "@/lib/engine/beat-steps-story";
import { throwBall, tileGap } from "@/lib/engine/beat-steps-throw";
import { createProject } from "@/lib/engine/project";
import type { Asset, BeatMarker, BeatStepsLook, Project, StepHit, StepsHeavy, StepsOn } from "@/lib/engine/types";
import { analyzeSamples } from "@/lib/local/analyzer";
import { findNotes } from "@/lib/local/analyzer/notes";
import { addBands } from "@/lib/local/analyzer/pitch";
import { resample } from "@/lib/local/analyzer/dsp";

/* A song of three sounds, one at a time: a loud 60 Hz kick, a quieter note in the middle and a soft hi-hat. */
const SR = 44100;
const SECS = 24;
const TAU = Math.PI * 2;
const every = (from: number, gap: number) => Array.from({ length: Math.ceil((SECS - 0.6 - from) / gap) }, (_, i) => from + i * gap);
const KICKS = every(0.5, 1);
const MIDS = every(0.75, 1);
const HATS = every(1, 0.5).map((t) => t + 0.125);
const samples = (() => {
  const x = new Float32Array(SR * SECS);
  let seed = 5;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const put = (at: number, len: number, f: (t: number, i: number) => number) => {
    for (let i = 0, from = Math.round(at * SR); i < len * SR && from + i < x.length; i++) x[from + i] += f(i / SR, i);
  };
  // Every second kick is a little softer.
  KICKS.forEach((t, k) => put(t, 0.22, (s) => (k % 2 ? 0.45 : 0.8) * Math.sin(TAU * 60 * s) * Math.exp(-s * 18) * Math.min(1, s * 500)));
  MIDS.forEach((t, k) => put(t, 0.3, (s) => [0.3, 0.2, 0.13][k % 3] * Math.sin(TAU * 620 * s) * Math.exp(-s * 16) * Math.min(1, s * 300)));
  let last = 0;
  HATS.forEach((t, k) => put(t, 0.05, (s) => {
    const v = noise();
    const out = v - last;
    last = v;
    return [0.12, 0.08][k % 2] * out * Math.exp(-s * 80);
  }));
  return x;
})();
const analysis = analyzeSamples(samples, SR, { sensitivity: 0.5, manualBpm: null });

/** The same sound as an older version kept it. */
const unpitched = (n: { time: number; strength: number }) => ({ time: n.time, strength: n.strength });
const marker = (time: number, more: Partial<BeatMarker> = {}) => ({ id: `b${time}`, time, strength: 0.6, downbeat: false, manual: false, locked: false, selected: true, ...more }) as BeatMarker;
const asset = (id: string) => ({ id, kind: "audio", name: id, status: "ready", duration: SECS, files: { original: `assets/${id}/o` } }) as Asset;
/** A reel with this song. */
function reel(on: StepsOn = "heavy", heavy?: Partial<StepsHeavy>): Project {
  const p = createProject("p", "t");
  p.analysis = structuredClone(analysis);
  p.beats = analysis.beats.map((b) => marker(b.time, { strength: b.strength }));
  p.audioAssetId = "song";
  p.analysisStatus = "done";
  p.style = { ...p.style, reelLength: 15, songPart: "best" };
  p.steps = { ...newSteps(), on, ...(heavy && { heavy: { ...heavyOf({}), ...heavy } }) };
  return p;
}
const range = (id: (typeof HEAVY_RANGES)[number]["id"]) => {
  const { low, high } = HEAVY_RANGES.find((r) => r.id === id)!;
  return { low, high };
};
const landings = (p: Project) => songOf(p, 0, SECS).hits.map((h) => h.t);
/** Every time has one of these sounds under it, and every one of the sounds is there. */
const same = (times: number[], sounds: number[]) => {
  for (const t of times) expect(Math.min(...sounds.map((s) => Math.abs(s - t))), `${t}`).toBeLessThan(0.03);
  for (const s of sounds) expect(Math.min(...times.map((t) => Math.abs(s - t))), `sound at ${s}`).toBeLessThan(0.03);
};

describe("Heavy beats: how deep or high a sound is", () => {
  it("measures every sound without moving it", () => {
    const y = resample(samples, SR, 22050);
    const plain = findNotes(y, 22050);
    expect(analysis.notes!.map(unpitched)).toEqual(addBands(y, 22050, plain).map(unpitched));
    expect(addBands(y, 22050, plain).map(unpitched)).toEqual(plain);
    expect(analysis.notes!.every((n) => /^[\w-]{11}$/.test(n.bands!))).toBe(true);
    same(plain.map((n) => n.time), [...KICKS, ...MIDS, ...HATS]);
  });

  it("tells deep sounds 40 Hz apart from each other", () => {
    for (const [f, band] of [[40, 0], [75, 1], [125, 2], [210, 3], [350, 4]]) {
      const y = new Float32Array(22050);
      for (let i = 11025; i < y.length; i++) y[i] = Math.sin((TAU * f * i) / 22050) * Math.exp(-(i - 11025) / 4000);
      const [{ bands }] = addBands(y, 22050, [{ time: 0.5, strength: 1 }]);
      const loud = [...Array(11).keys()].map((b) => heavyLevels([{ strength: 1, bands }, { strength: 1, bands: "_".repeat(11) }], BAND_EDGES[b], BAND_EDGES[b + 1])[0]);
      expect(loud.indexOf(Math.max(...loud)), `${f} Hz`).toBe(band);
    }
  });

  it("a deep note that is held doesn't make the hi-hat over it deep", () => {
    const y = new Float32Array(44100);
    let last = 0;
    for (let i = 0; i < y.length; i++) {
      y[i] = 0.5 * Math.sin((TAU * 60 * i) / 22050);
      const v = Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1;
      if (i >= 22050 && i < 23000) y[i] += 0.2 * (v - last) * Math.exp(-(i - 22050) / 300);
      last = v;
    }
    const [hat] = addBands(y, 22050, [{ time: 1, strength: 1 }]);
    const both = [hat, { strength: 1, bands: "_".repeat(11) }];
    expect(heavyLevels(both, 20, 160)[0]).toBeLessThan(heavyLevels(both, 4300, 11000)[0] - 15);
  });

  it("notes sung or held right after each other are all heard, not only the ones that change the band", () => {
    const tune = [330, 370, 392, 440, 494, 440, 392, 330, 294, 330, 392, 330];
    const y = new Float32Array(22050 * 7);
    let ph = 0;
    for (let i = 0; i < y.length; i++) {
      const t = i / 22050 - 0.5;
      const k = Math.floor(t / 0.5);
      if (t < 0 || k >= tune.length) continue;
      const s = t - k * 0.5;
      ph += (tune[k] * (1 + 0.006 * Math.sin(TAU * 5.5 * t))) / 22050;
      for (const [j, a] of [1, 0.8, 0.6, 0.4, 0.3, 0.2].entries()) y[i] += 0.3 * a * Math.min(1, s / 0.04, (0.5 - s) / 0.02) * Math.sin(TAU * ph * (j + 1));
    }
    const sounds = addBands(y, 22050, tune.map((_, k) => ({ time: 0.5 + k * 0.5, strength: 0.8 })));
    expect(Math.min(...heavyLevels(sounds, 160, 4300))).toBeGreaterThan(-8);
  });

  it("writes one letter for each band and reads it back, a band that is only partly in the range counts partly", () => {
    const loud = encodeBands([1, 0.1, 0.01, 0, 0, 0, 0, 0, 0, 0, 0], 1);
    expect(loud.slice(0, 4)).toBe("_1rA");
    expect(heavyLevels([{ strength: 1, bands: loud }, { strength: 1, bands: encodeBands(Array(11).fill(1), 1) }], 54, 97)).toEqual([-10, 0]);
    expect(bandShares(HZ_MIN, 11025)).toEqual(Array(11).fill(1));
    const middle = Math.sqrt(97 * 161);
    expect(bandShares(97, middle)[2]).toBeCloseTo(0.5, 6);
    expect(bandShares(97, middle).filter((s) => s > 0)).toHaveLength(1);
  });

  it("keeps what is set inside what is possible", () => {
    expect(heavyOf({})).toEqual({ line: -10, low: 20, high: 160 });
    expect(heavyOf({ heavy: { line: 5, low: 1, high: 99999 } })).toEqual({ line: 0, low: HZ_MIN, high: HZ_MAX });
    expect(heavyOf({ heavy: { line: -99, low: 500, high: 100 } })).toEqual({ line: LINE_MIN, low: 500, high: 500 * HZ_APART });
  });
});

describe("Heavy beats: which sounds get a step", () => {
  it("Deep lands only on the kicks, High only on the hi-hats, Middle only on the notes between", () => {
    same(landings(reel("heavy", { line: -12, ...range("deep") })), KICKS);
    same(landings(reel("heavy", { line: -12, ...range("high") })), HATS);
    same(landings(reel("heavy", { line: -12, ...range("middle") })), MIDS);
    // All together: what is loudest as a whole.
    same(landings(reel("heavy", { line: -6, ...range("all") })), KICKS);
  });

  it("lands exactly where the sounds are found", () => {
    const times = new Set(analysis.notes!.map((n) => n.time));
    for (const t of landings(reel("heavy", { line: -20, ...range("all") }))) expect(times.has(t)).toBe(true);
  });

  it("the lower the line, the more steps: none is ever lost on the way down", () => {
    for (const { low, high } of HEAVY_RANGES) {
      let before: number[] = [];
      const counts: number[] = [];
      for (let line = 0; line >= LINE_MIN; line--) {
        const now = landings(reel("heavy", { line, low, high }));
        for (const t of before) expect(now).toContain(t);
        before = now;
        counts.push(now.length);
      }
      expect(counts[0]).toBeGreaterThan(0);
      expect(counts[counts.length - 1]).toBeGreaterThan(counts[0]);
    }
  });

  it("the softer of two kicks is 5 dB down: a line between them takes every second one", () => {
    const loud = landings(reel("heavy", { line: -2.5, ...range("deep") }));
    same(loud, KICKS.filter((_, i) => i % 2 === 0));
  });

  it("a sound that lies right on the line gets its step", () => {
    for (const { low, high } of [...HEAVY_RANGES, { low: 4400, high: 7300 }, { low: 60, high: 95 }]) {
      const levels = heavyLevels(analysis.notes!, low, high);
      for (let line = 0; line >= LINE_MIN; line--) {
        const on = heavySounds(reel("heavy", { line, low, high })).filter((n) => n.on).length;
        expect(on).toBe(levels.filter((v) => v > line - 1e-6).length);
      }
    }
  });

  it("a loud sound that rings on is one step, exactly where it starts", () => {
    const p = reel("heavy", { line: -10, ...range("deep") });
    p.beats = [];
    const sound = (time: number, strength: number, deep: number) => ({ time, strength, bands: encodeBands([deep, 0, 0, 0, 0, 0, 0, 0, 0, strength, 0], 1) });
    p.beats = [];
    p.analysis!.beats = [];
    // A kick and its echo, which fills the lowest band only now: too close for two steps, and a little further.
    p.analysis!.notes = [sound(1, 1, 0.8), sound(1.058, 0.3, 1), sound(2, 1, 0.5), sound(2.09, 0.3, 0.7), sound(3, 1, 0), sound(3.09, 0.4, 1), sound(4, 0.9, 1), sound(4.1, 0.8, 1)];
    // (Right after a hi-hat, or as strong as the one before: another kick.)
    expect(landings(p)).toEqual([1, 2, 3.09, 4, 4.1]);
    // (The kick of second 2 counts as loud as its echo.)
    p.steps!.heavy = { line: -2, ...range("deep") };
    expect(landings(p)).toEqual([1, 2, 3.09, 4, 4.1]);
    p.steps!.heavy = { line: -1, ...range("deep") };
    expect(landings(p)).toEqual([1, 3.09, 4, 4.1]);
    // Two that fall together: the louder one, whatever the line.
    p.analysis!.notes = [sound(1, 0.7, 0.5), sound(1.06, 0.6, 1)];
    for (const line of [0, -5, -30]) expect(landings((p.steps!.heavy!.line = line, p))).toEqual([1.06]);
  });

  it("lands harder the further a sound is above the line", () => {
    const hits = songOf(reel("heavy", { line: -12, ...range("deep") }), 0, SECS).hits;
    const at = (t: number) => hits.find((h) => Math.abs(h.t - t) < 0.03)!.p;
    expect(at(KICKS[6])).toBeGreaterThan(at(KICKS[7]) + 0.15);
    expect(heavyWeight(0, -12)).toBe(1);
    expect(heavyWeight(-12, -12)).toBe(0.35);
  });

  it("a beat set by hand always gets a step, one taken away never", () => {
    const p = reel("heavy", { line: -6, ...range("deep") });
    p.beats.push(marker(3.4, { manual: true }), marker(MIDS[5], { locked: true }));
    p.beats.sort((a, b) => a.time - b.time);
    const times = landings(p);
    expect(times).toContain(3.4);
    expect(times.some((t) => Math.abs(t - MIDS[5]) < 0.03)).toBe(true);
    expect(heavySounds(p).filter((s) => s.keep)).toHaveLength(2);

    const less = reel("heavy", { line: -6, ...range("deep") });
    less.analysis!.beats = KICKS.map((time) => ({ ...analysis.beats[0], time }));
    less.beats = KICKS.filter((_, i) => i !== 6).map((t) => marker(t));
    same(landings(less), KICKS.filter((_, i) => i !== 6));
  });

  it("a song from before pitch was known goes by how much a sound stands out, whatever the range", () => {
    const p = reel("heavy", { line: -8, ...range("deep") });
    p.analysis!.notes = p.analysis!.notes!.map(unpitched);
    const times = landings(p);
    const strong = p.analysis!.notes!.filter((n) => 20 * Math.log10(n.strength / Math.max(...p.analysis!.notes!.map((x) => x.strength))) >= -8);
    expect(times).toEqual(strong.map((n) => n.time));
    p.steps!.heavy = { line: -8, ...range("high") };
    expect(landings(p)).toEqual(times);
    // Older still: only the onsets.
    delete p.analysis!.notes;
    expect(landings(p).length).toBeGreaterThan(0);
  });

  it("pitch heard later is put to the same sounds only", () => {
    const notes: { time: number; strength: number; bands?: string }[] = [{ time: 1, strength: 0.5 }, { time: 1.2, strength: 0.4 }, { time: 2, strength: 0.9 }];
    const got = withBands(notes, [{ time: 1.01, bands: "a" }, { time: 1.5, bands: "b" }, { time: 2, bands: "c" }]);
    expect(got).toEqual([{ ...notes[0], bands: "a" }, notes[1], { ...notes[2], bands: "c" }]);
    expect(knowsPitch(notes)).toBe(false);
  });

  it("every other choice comes out the same, whatever is set for Heavy and whether pitch is known", () => {
    for (const on of ["auto", "all", "beats", "half", "strong"] as const) {
      const plain = reel(on);
      plain.analysis!.notes = plain.analysis!.notes!.map(unpitched);
      const song = songOf(plain, 0, 15);
      expect(songOf(reel(on, { line: -3, ...range("high") }), 0, 15)).toEqual(song);
      expect("roll" in song).toBe(false);
    }
    expect(songOf(reel("heavy"), 0, 15).roll).toBe(ROLL);
  });
});

describe("Heavy beats: the reel", () => {
  const assets = { song: asset("song") };
  const ball = (p: Project) => stepsClips(p.clips)[0];
  const made = (p: Project) => {
    const g = generateSteps(p, assets, { seed: "s", mode: "full" });
    p.clips = g.clips;
    p.generation = g.generation;
    return g;
  };

  it("moving the line or the range changes a reel that is made already, and going back brings the old one back", () => {
    const p = reel("auto");
    made(p);
    const before = ball(p).fx!.steps!.song;
    const go = (to: Partial<Project["steps"]>) => {
      const was = p.steps!;
      p.steps = { ...was, ...to } as Project["steps"];
      p.clips = restyleSteps(was, p, assets);
      return ball(p).fx!.steps!.song;
    };
    const deep = go({ on: "heavy", heavy: { line: -12, ...range("deep") } });
    expect(deep.roll).toBe(ROLL);
    const fewer = go({ heavy: { line: -2.5, ...range("deep") } });
    expect(fewer.hits.length).toBeLessThan(deep.hits.length);
    same(go({ heavy: { line: -12, ...range("high") } }).hits.map((h) => h.t), HATS);
    expect(go({ on: "auto" })).toEqual(before);
  });

  it("says so when nothing reaches the line, and the ball rolls all the way", () => {
    const p = reel("heavy", { line: -6, ...range("deep") });
    // Only the first kick is loud, and the reel starts after it.
    p.analysis!.notes = p.analysis!.notes!.map((n, i) => ({ ...n, bands: (i ? "r" : "_").repeat(11) }));
    p.style = { ...p.style, songStart: 5 };
    expect(made(p).warnings.join()).toMatch(/Pull the line down/);
    // Nothing of this pitch at all: the line can't help.
    const none = { ...p, analysis: { ...p.analysis!, notes: p.analysis!.notes!.map((n, i) => (i ? { ...n, bands: "AAAA_______" } : n)) } };
    expect(made(none).warnings.join()).toMatch(/only rolls. Choose Middle or All/);
    for (const look of [p.steps!.look, withPreset(p.steps!.look, "updown"), { ...p.steps!.look, pair: newPair() }]) {
      const clips = p.clips.map((c) => (c.fx?.steps ? { ...c, fx: { ...c.fx, steps: { ...look, song: c.fx.steps.song } } } : c));
      const l = stepsScene(stepsClips(clips)[0], clips, 9 / 16).layout;
      for (let t = 1; t < (l.ending?.from ?? l.end) - 0.5; t += 0.25) {
        const b = ballAt(l, t)!;
        expect(Number.isFinite(b.x + b.y)).toBe(true);
      }
      expect(l.rails.length).toBeGreaterThan(0);
    }
  });
});

describe("Heavy beats: rolling between the steps", () => {
  const SONGS: Record<string, (i: number) => number> = {
    even: () => 0.7,
    slower: () => 1,
    kick: (i) => [0.5, 0.5, 0.75, 0.25][i % 4],
    far: (i) => [1.3, 0.9, 0.68, 2.1][i % 4],
    mixed: (i) => [0.3, 0.66, 0.15, 0.15, 1.2, 0.5, 0.7][i % 7],
  };
  const LEN = 20;
  const times = (kind: string) => {
    const out: number[] = [];
    for (let t = 0.6, i = 0; t < LEN - 0.3; t += SONGS[kind](i++)) out.push(Math.round(t * 1000) / 1000);
    return out;
  };
  const lay = (look: BeatStepsLook, kind: string, seed = "a", roll: number | undefined = ROLL): StepsLayout => {
    const hits: StepHit[] = times(kind).map((t, i) => ({ t, p: [0.95, 0.4, 0.7, 0.5][i % 4] }));
    const clips = sampleClips(look, { ...sampleSong(LEN), hits, ...(roll && { roll }) }, LEN, seed);
    return stepsScene(clips[0], clips, 9 / 16).layout;
  };
  const base = { ...newSteps().look, there: true as const };
  const up = withPreset(base, "updown");
  const LOOKS: Record<string, BeatStepsLook> = {
    falling: base,
    stairs: { ...base, way: "stairs" },
    "light tubes": withPreset(base, "tubes"),
    "up & down": up,
    "up & down, tubes": { ...up, ...withStep(up, "tube") },
    "two balls": { ...base, pair: newPair() },
  };
  const gapTo = (s: StepsLayout["steps"][number], x: number, y: number) => tileGap({ x: s.x, y: s.y, nx: -Math.sin(s.tilt), ny: Math.cos(s.tilt), len: s.len, h: s.h, ...(s.round && s.len === s.h && { round: true }) }, x, y);
  const cases = Object.keys(LOOKS).flatMap((k) => Object.keys(SONGS).map((s) => [k, s] as const));

  it.each(cases)("%s, %s: on every sound exactly in time, and never through a step", (k, s) => {
    for (const seed of ["a", "b"]) {
      const l = lay(LOOKS[k], s, seed);
      const end = l.ending?.from ?? l.end;
      for (const x of l.steps) {
        const b = ballAt(l, x.at, x.who ?? 0)!;
        expect(Math.abs(gapTo(x, b.x, b.y) - l.r), `step at ${x.at}`).toBeLessThan(0.02);
      }
      const landed = new Set(l.steps.map((x) => x.at.toFixed(3)));
      for (const t of times(s)) if (t >= l.steps[0].at && t <= l.steps[l.steps.length - 1].at) expect(landed.has(t.toFixed(3)), `sound at ${t}`).toBe(true);
      expect(l.steps[l.steps.length - 1].at).toBeGreaterThan(end - 3);
      let worst = { deep: 0, where: "" };
      for (const who of l.legs2 ? ([0, 1] as const) : ([0] as const))
        for (let t = l.start; t < end; t += 0.01) {
          const b = ballAt(l, t, who)!;
          for (const x of l.steps) {
            const deep = Math.abs(x.y - b.y) < 2 ? l.r - gapTo(x, b.x, b.y) : 0;
            if (deep > worst.deep) worst = { deep, where: `${seed} at ${t.toFixed(2)}, step ${x.at}` };
          }
        }
      expect(worst.deep, worst.where).toBeLessThan(0.22);
    }
  });

  /** How much of a rail is really drawn, of the time the ball is on it in the reel. */
  const shown = (l: StepsLayout, r: StepsLayout["rails"][number]) => {
    let [on, all] = [0, 0];
    for (let t = Math.max(l.start, r.from) + 0.005; t < Math.min(r.to, l.ending?.from ?? l.end); t += 0.01) {
      const k = r.k(t);
      all++;
      if (r.parts.some((p) => k >= p.a - 1e-6 && k <= p.b + 1e-6)) on++;
    }
    return all ? on / all : 1;
  };

  it.each(cases)("%s, %s: a rail wherever it waits long enough, really there under the ball, and none in a shorter gap", (k, s) => {
    let [waits, rolls] = [0, 0];
    for (const seed of ["a", "b", "c"]) {
      const l = lay(LOOKS[k], s, seed);
      for (let i = 1; i < l.steps.length; i++) {
        const [a, b] = [l.steps[i - 1].at, l.steps[i].at];
        const on = l.rails.some((r) => r.from > a - 1e-3 && r.to < b + 1e-3);
        if (b - a > ROLL) [waits, rolls] = [waits + 1, rolls + Number(on)];
        else expect(on, `${a}–${b}`).toBe(false);
      }
      for (const r of l.rails) if (r.from < (l.ending?.from ?? l.end) - 0.02) expect(shown(l, r), `${seed}: rail at ${r.from.toFixed(2)}`).toBeGreaterThan(0.4);
    }
    expect(waits).toBeGreaterThan(9);
    // Two balls: after the long step they meet on, a short gap is jumped. Up & down: a rail without room is, now and then.
    expect(rolls / waits).toBeGreaterThan(k === "two balls" ? 0.8 : k.startsWith("up") ? 0.97 : 0.999);
  });

  it("the last rail before the shape stays whole, though the ball flies back past it into the shape", () => {
    for (const k of Object.keys(LOOKS))
      for (const last of [10.8, 11, 11.1, 11.2]) {
        const hits: StepHit[] = [];
        for (let t = last; t > 0.4; t -= 0.6) hits.unshift({ t: Math.round(t * 1000) / 1000, p: 0.7 });
        const clips = sampleClips(LOOKS[k], { ...sampleSong(15), hits, drop: null, roll: ROLL }, 15, "a");
        const l = stepsScene(clips[0], clips, 9 / 16).layout;
        const r = l.rails.find((x) => x.to > l.ending!.from - 1e-3)!;
        expect(r.to - r.from, `${k}, ${last}`).toBeGreaterThan(0.9);
        expect(shown(l, r), `${k}, ${last}`).toBeGreaterThan(0.6);
      }
  });

  it("looking at another ending changes nothing in the rails of an older reel", () => {
    const { there: _there, ...old } = up;
    for (const seed of ["a", "b", "c", "d"]) {
      const parts = (look: BeatStepsLook) => JSON.stringify(lay(look, "far", seed).rails.map((r) => r.parts));
      const before = parts(old);
      parts({ ...old, ending: "none" });
      parts({ ...old, ending: "star" });
      expect(parts({ ...old })).toBe(before);
    }
  });

  it("up & down: finding a way is not much more work than for the other choices, and grows only with the length", () => {
    // (Counted, not timed: how often it asks for a step's shape.)
    const work = (len: number, seed: number, ride?: number) => {
      let asked = 0;
      const gaps = [0.25, 0.5, 1, 0.5, 0.75, 1.5, 0.5, 0.25, 0.75, 1, 1];
      const at: number[] = [];
      for (let t = 0.5, i = seed; t < len; t += gaps[i++ % gaps.length]) at.push(t);
      throwBall({ at, seed, half: 2.64, r: 0.289, solid: () => (asked++, { h: 0.13 }), come: [], leave: () => ({ vx: 1, vy: 4 }), ...(ride && { ride }) });
      return asked;
    };
    const all = (len: number, ride?: number) => [1, 2, 3, 4, 5, 6].map((seed) => work(len, seed, ride));
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const [half, whole, other] = [all(30, ROLL), all(60, ROLL), all(60)];
    expect(sum(whole) / sum(other)).toBeLessThan(3);
    expect(sum(whole) / sum(half)).toBeLessThan(3);
    // No song is much harder than the others either.
    expect(Math.max(...whole)).toBeLessThan(sum(whole) / 2);
  });

  it("every stretch of the way is looked at once, however many rails there are", () => {
    let looks = 0;
    const rail = (y: number): Rail => ({ from: -y, to: -y + 0.5, length: 1, at: (k) => (looks++, { x: k, y, hx: 1, hy: 0 }), k: (t) => t + y, time: (k) => k - y, parts: [{ a: 0, b: 1, side: 1 }] });
    const rails = Array.from({ length: 80 }, (_, i) => rail(-i));
    const ways: Leg[] = rails.map((r) => ({ from: r.from, to: r.to, x0: 0, y0: -r.from, x1: 1, y1: -r.from, peak: 0, rail: r }));
    openRails(rails, ways, 0.3);
    // (43 places on each way, and the rail itself.)
    expect(looks).toBeLessThan(80 * 70);
    expect(rails.every((r) => r.parts.length === 1)).toBe(true);
  });

  it.each(Object.keys(LOOKS))("%s: the same gaps are jumped in every other choice", (k) => {
    const l = lay(LOOKS[k], "even", "a", 0);
    expect(l.rails.filter((r) => r.from > l.steps[0].at && r.to < l.steps[l.steps.length - 1].at)).toEqual([]);
  });

  it("the ball never flies through a rail it isn't on", () => {
    for (const k of ["falling", "up & down", "two balls"]) for (const s of ["far", "mixed"]) {
      const l = lay(LOOKS[k], s);
      let near = { far: Infinity, where: "" };
      for (const who of l.legs2 ? ([0, 1] as const) : ([0] as const))
        for (let t = l.start; t < (l.ending?.from ?? l.end); t += 1 / 60) {
          const b = ballAt(l, t, who)!;
          for (const r of l.rails) {
            if (b.rail === r || Math.abs(t - r.from) < 0.12 || Math.abs(t - r.to) < 0.12) continue;
            for (const p of r.parts) for (let u = p.a; u <= p.b; u += 0.1 / r.length) {
              const q = r.at(u);
              const h = Math.hypot(q.hx, q.hy);
              const far = Math.hypot(q.x + ((p.side * q.hy) / h) * l.r - b.x, q.y - ((p.side * q.hx) / h) * l.r - b.y) / l.r;
              if (far < near.far) near = { far, where: `${k}, ${s} at ${t.toFixed(2)}` };
            }
          }
        }
      expect(near.far, near.where).toBeGreaterThan(0.5);
    }
  });
});

describe("Heavy beats: in the editor", () => {
  const S = () => useEditor.getState();
  afterEach(() => vi.restoreAllMocks());
  const open = (on: StepsOn, notes = true) => {
    // (What the last one still listened to is given up.)
    S().reset();
    const p = reel(on);
    p.analysis!.notes = notes ? p.analysis!.notes!.map(unpitched) : p.analysis!.notes;
    const assets = { song: asset("song") };
    p.clips = generateSteps(p, assets, { seed: "s", mode: "full" }).clips;
    useEditor.setState({ project: p, assets, selection: [], past: [], future: [], txBase: null, time: 0, wizardOpen: false, jobs: {} });
    let n = 0;
    const analyze = vi.spyOn(api, "analyze").mockImplementation(async () => ({ id: `heavy${++n}`, type: "analyze", status: "running", progress: 0 }) as never);
    vi.spyOn(api, "job").mockImplementation(async (id: string) => ({ id, type: "analyze", status: "running", progress: 0 }) as never);
    vi.spyOn(api, "listAssets").mockResolvedValue([]);
    vi.spyOn(api, "saveProject").mockResolvedValue({ updatedAt: "" } as never);
    return { p, analyze };
  };
  const choose = (heavy: StepsHeavy) => setSteps((s) => void ((s.on = "heavy"), (s.heavy = heavy)));
  const hits = () => stepsClips(S().project!.clips)[0].fx!.steps!.song.hits.map((h) => h.t);

  it("choosing Heavy for a song from before listens to it once more, and only the pitch is taken over", async () => {
    const { p, analyze } = open("auto");
    expect(analyze).not.toHaveBeenCalled();
    choose({ line: -12, ...range("high") });
    await vi.waitFor(() => expect(S().jobs.heavy1).toBeTruthy());
    choose({ line: -11, ...range("high") });
    await Promise.resolve();
    expect(analyze).toHaveBeenCalledTimes(1);
    const again = { ...structuredClone(analysis), beats: [] };
    again.notes!.push({ time: SECS - 0.1, strength: 1, bands: "_".repeat(11) });
    S().trackJob({ id: "heavy1", type: "analyze", status: "done", result: { analysis: again } } as never);
    const now = S().project!;
    expect(now.analysis!.notes!.map(unpitched)).toEqual(p.analysis!.notes);
    expect(knowsPitch(now.analysis!.notes)).toBe(true);
    expect(now.beats).toEqual(p.beats);
    same(hits(), HATS);
    // Now it is known: not again.
    choose({ line: -10, ...range("deep") });
    await Promise.resolve();
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  const known = () => ({ result: { analysis: structuredClone(analysis) }, type: "analyze", status: "done" });
  const lit = () => heavySounds(S().project!).filter((n) => n.on).map((n) => n.time);

  it("leaving a reel while its song is listened to: the next one is listened to, and so is this one when it is opened again", async () => {
    const { p, analyze } = open("heavy");
    const reels: Record<string, Project> = { a: p, b: { ...structuredClone(p), id: "b", audioAssetId: "song2" } };
    vi.spyOn(api, "getProject").mockImplementation(async (id: string) => structuredClone(reels[id]));
    vi.spyOn(api, "listAssets").mockResolvedValue([asset("song"), asset("song2")]);
    vi.spyOn(api, "jobs").mockResolvedValue([]);
    // The answer for the first one comes only when the second one is open.
    let answer = (_: unknown) => {};
    analyze.mockImplementationOnce(() => new Promise((r) => (answer = r)) as never);
    await S().load("a");
    expect(analyze).toHaveBeenCalledTimes(1);
    await S().load("b");
    expect(analyze).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(S().jobs.heavy1).toBeTruthy());
    answer({ id: "late", type: "analyze", status: "running", progress: 0 });
    await Promise.resolve();
    expect(S().jobs.late).toBeUndefined();
    S().trackJob({ id: "heavy1", ...known() } as never);
    expect(knowsPitch(S().project!.analysis!.notes)).toBe(true);
    await S().load("a");
    await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(3));
  });

  it("Undo and Redo after the pitch has arrived: the ball lands on what the picture shows", async () => {
    open("auto");
    choose({ line: -3, ...range("high") });
    await vi.waitFor(() => expect(S().jobs.heavy1).toBeTruthy());
    choose({ line: -12, ...range("deep") });
    S().trackJob({ id: "heavy1", ...known() } as never);
    expect(hits()).toEqual(lit());
    S().undo();
    expect(S().project!.steps!.heavy!.line).toBe(-3);
    expect(hits()).toEqual(lit());
    S().redo();
    same(hits(), KICKS);
    expect(hits()).toEqual(lit());
  });

  it("Heavy taken back while it listens: the pitch is kept for the next time", async () => {
    const { analyze } = open("auto");
    const before = hits();
    choose({ line: -12, ...range("deep") });
    await vi.waitFor(() => expect(S().jobs.heavy1).toBeTruthy());
    S().undo();
    S().trackJob({ id: "heavy1", ...known() } as never);
    expect(hits()).toEqual(before);
    choose({ line: -12, ...range("deep") });
    same(hits(), KICKS);
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("a song whose pitch is known isn't listened to again", async () => {
    const { analyze } = open("auto", false);
    choose({ line: -12, ...range("deep") });
    await Promise.resolve();
    expect(analyze).not.toHaveBeenCalled();
    same(hits(), KICKS);
    expect(refreshSteps(S().project!)).toEqual(S().project!.clips);
  });
});
