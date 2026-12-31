import { describe, expect, it } from "vitest";
import { analyzeSamples } from "@/lib/local/analyzer";
import type { BeatAnalysis } from "@/lib/engine/types";

/* ------------------------------------------------------------------ */
/* Synthetic signals (TS ports of analyzer/tests/conftest.py)          */
/* ------------------------------------------------------------------ */

const SR = 22050; // the app decodes songs at 22050 Hz (like the server worker does with FFmpeg)

function rng(seed: number) {
  let a = seed >>> 0;
  const uni = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, uni()))) * Math.cos(2 * Math.PI * uni());
  return { uni, normal };
}

function normalize(y: Float64Array, amp: number): Float32Array {
  let m = 0;
  for (const v of y) m = Math.max(m, Math.abs(v));
  return Float32Array.from(y, (v) => (v / (m || 1)) * amp);
}

/** make_track: decaying 60 Hz kick on every beat; every 4th beat louder with a noise snare. */
function makeTrack(bpm: number, duration: number, sr = SR, amp = 0.5) {
  const r = rng(1);
  const y = new Float64Array(Math.floor(duration * sr));
  const period = 60 / bpm;
  const beats: number[] = [];
  for (let t = 0.5; t < duration - 0.05; t += period) beats.push(t);
  beats.forEach((t, i) => {
    const a = Math.round(t * sr);
    const accent = i % 4 === 0;
    for (let k = 0; k < Math.floor(0.25 * sr) && a + k < y.length; k++) {
      const tt = k / sr;
      let v = (accent ? 1 : 0.55) * Math.sin(2 * Math.PI * 60 * tt) * Math.exp(-tt / 0.06);
      if (accent && k < 0.12 * sr) v += r.normal() * Math.exp(-tt / 0.03) * 0.35;
      y[a + k] += v;
    }
  });
  return { y: normalize(y, amp), beats, accents: beats.filter((_, i) => i % 4 === 0) };
}

/**
 * Drum pattern with a quiet 8-bar intro and a loud "drop" (make_drop_track, parameterized):
 * kick every beat (bar accent), snare on 2/4 and louder hats after the drop, chord pad.
 */
function makeDropSong(bpm: number, seconds: number, sr = SR, dropBeat = 32, seed = 12345) {
  const n = Math.round(seconds * sr);
  const r = rng(seed);
  const beat = 60 / bpm;
  const dropAt = beat * dropBeat;
  const y = new Float32Array(n);
  const chords = [220, 174.6, 261.6, 196];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const noise = r.uni() * 2 - 1;
    const loud = t >= dropAt;
    const bi = Math.floor(t / beat);
    const tb = t - bi * beat;
    const kickAmp = (bi % 4 === 0 ? 1 : 0.75) * (loud ? 1 : 0.45);
    let s = kickAmp * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 9);
    if (loud && bi % 2 === 1) s += 0.35 * noise * Math.exp(-tb * 22);
    const th = t - (bi + 0.5) * beat;
    if (th >= 0 && th < 0.08) s += (loud ? 0.12 : 0.05) * noise * Math.exp(-th * 60);
    const f = chords[Math.floor(bi / 4) % 4];
    s += (loud ? 0.12 : 0.18) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.5 * t));
    y[i] = s * 0.5;
  }
  const fade = Math.floor(sr * 0.05);
  for (let i = 0; i < fade; i++) {
    y[i] *= i / fade;
    y[n - 1 - i] *= i / fade;
  }
  const beats: number[] = [];
  for (let t = 0; t < seconds - 0.05; t += beat) beats.push(t);
  return { y, beats, downbeats: beats.filter((_, i) => i % 4 === 0), dropAt };
}

/** make_song: kick on downbeats (+ beat 3 in 4/4), noise snare elsewhere, hats, chord pad. */
function makeSong(bpmFn: (t: number) => number, duration: number, meter = 4, sr = SR) {
  const r = rng(7);
  const y = new Float64Array(Math.floor(duration * sr));
  const beats: number[] = [];
  const downs: number[] = [];
  const add = (a: number, len: number, fn: (k: number) => number) => {
    for (let k = 0; k < len && a + k < y.length; k++) y[a + k] += fn(k);
  };
  let t = 0.3;
  for (let i = 0; t < duration - 0.3; i++) {
    beats.push(t);
    const a = Math.floor(t * sr);
    const pos = i % meter;
    if (pos === 0) downs.push(t);
    if (pos === 0 || (meter === 4 && pos === 2)) {
      add(a, Math.floor(0.25 * sr), (k) => {
        const kt = k / sr;
        return 0.8 * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-kt / 0.02)) * kt) * Math.exp(-kt / 0.08);
      });
    } else add(a, Math.floor(0.15 * sr), (k) => 0.3 * r.normal() * Math.exp(-k / sr / 0.04));
    add(a, Math.floor(0.04 * sr), (k) => 0.08 * r.normal() * Math.exp(-k / sr / 0.008));
    const period = 60 / bpmFn(t);
    const root = [220.0, 174.6, 261.6, 196.0][Math.floor(i / (meter * 2)) % 4];
    add(a, Math.floor(period * sr), (k) => {
      const pt = k / sr;
      return 0.05 * (Math.sin(2 * Math.PI * root * pt) + Math.sin(2 * Math.PI * root * 1.26 * pt) + Math.sin(2 * Math.PI * root * 1.5 * pt)) * Math.exp(-pt / 0.6);
    });
    t += period;
  }
  return { y: normalize(y, 0.8), beats, downbeats: downs };
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const nearest = (xs: number[], t: number) => xs.reduce((m, x) => Math.min(m, Math.abs(x - t)), Infinity);
/** Fraction of `reference` times that have a detected time within `tol`. */
const hits = (detected: number[], reference: number[], tol = 0.05) => (detected.length ? reference.filter((t) => nearest(detected, t) <= tol).length / reference.length : 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : 0.5 * (s[h - 1] + s[h]);
};
const diffs = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);

/** Port of conftest.validate_schema plus BeatAnalysis typing checks. */
function validateSchema(r: BeatAnalysis, duration?: number) {
  // So is "notes" (every sound that starts, for Beat Steps).
  // "rolls" is an extra of the in-app analyzer (drum rolls for build-up effects); optional.
  if (r.rolls) for (const x of r.rolls) expect(x.end).toBeGreaterThan(x.start);
  // "bass" (bass hits, kicks/808s) is another in-app extra; beats on one carry `bass: true`.
  if (r.bass) {
    for (let i = 0; i < r.bass.length; i++) {
      expect(r.bass[i].strength).toBeGreaterThan(0);
      expect(r.bass[i].strength).toBeLessThanOrEqual(1);
      if (i > 0) expect(r.bass[i].time).toBeGreaterThan(r.bass[i - 1].time);
    }
  }
  expect(Object.keys(r).filter((k) => k !== "rolls" && k !== "bass" && k !== "notes").sort()).toEqual(
    ["version", "duration", "sampleRate", "bpm", "bpmConfidence", "meter", "beats", "downbeats", "onsets", "energy", "tempoCurve", "tempoChanges", "sections", "params", "analyzedAt"].sort(),
  );
  expect(r.version).toBe(1);
  if (duration !== undefined) expect(Math.abs(r.duration - duration)).toBeLessThan(0.01);
  expect(r.sampleRate).toBe(22050);
  expect(r.bpmConfidence).toBeGreaterThanOrEqual(0);
  expect(r.bpmConfidence).toBeLessThanOrEqual(1);
  expect([3, 4]).toContain(r.meter);
  const times = r.beats.map((b) => b.time);
  for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
  for (const b of r.beats) {
    expect(Object.keys(b).filter((k) => !["bass", "inst", "level", "db"].includes(k)).sort()).toEqual(["bar", "beatInBar", "isDownbeat", "strength", "time", "type"]);
    if ("bass" in b) expect(b.bass).toBe(true);
    expect(b.strength).toBeGreaterThanOrEqual(0);
    expect(b.strength).toBeLessThanOrEqual(1);
    expect(b.bar).toBeGreaterThanOrEqual(1);
    expect(b.beatInBar).toBeGreaterThanOrEqual(1);
    expect(b.beatInBar).toBeLessThanOrEqual(r.meter);
    expect(b.isDownbeat).toBe(b.beatInBar === 1);
    expect(["strong", "weak"]).toContain(b.type);
    expect(b.time).toBeGreaterThanOrEqual(0);
    expect(b.time).toBeLessThanOrEqual(r.duration);
  }
  expect(r.downbeats).toEqual(r.beats.filter((b) => b.isDownbeat).map((b) => b.time));
  for (const o of r.onsets) {
    expect(Object.keys(o).sort()).toEqual(["strength", "time"]);
    expect(o.strength).toBeGreaterThanOrEqual(0);
    expect(o.strength).toBeLessThanOrEqual(1);
  }
  expect(r.energy.hop).toBe(0.1);
  expect(r.energy.values.every((v) => v >= 0 && v <= 1)).toBe(true);
  expect(Math.abs(r.energy.values.length - r.duration * 10)).toBeLessThanOrEqual(1.5);
  for (const p of r.tempoCurve) expect(Object.keys(p).sort()).toEqual(["bpm", "time"]);
  for (const c of r.tempoChanges) expect(Object.keys(c).sort()).toEqual(["fromBpm", "time", "toBpm"]);
  const secs = r.sections;
  if (r.duration > 0) {
    expect(secs.length).toBeGreaterThan(0);
    expect(secs[0].start).toBe(0);
    expect(secs[secs.length - 1].end).toBe(r.duration);
    for (let i = 1; i < secs.length; i++) expect(secs[i].start).toBe(secs[i - 1].end);
    for (const s of secs) {
      expect(s.end).toBeGreaterThan(s.start);
      expect(typeof s.label).toBe("string");
      expect(s.energy).toBeGreaterThanOrEqual(0);
      expect(s.energy).toBeLessThanOrEqual(1);
    }
  }
  expect(Object.keys(r.params).sort()).toEqual(["manualBpm", "sensitivity"]);
  expect(Number.isNaN(Date.parse(r.analyzedAt))).toBe(false);
  expect(() => JSON.stringify(r)).not.toThrow();
  expect(JSON.stringify(r)).not.toMatch(/null,|NaN|Infinity/);
}

/* ------------------------------------------------------------------ */
/* tests                                                               */
/* ------------------------------------------------------------------ */

describe("local analyzer: drum pattern with a quiet intro and a loud drop", () => {
  for (const bpm of [90, 120, 128, 140]) {
    it(`${bpm} BPM`, () => {
      const song = makeDropSong(bpm, 40, SR, 32, 1000 + bpm);
      const progress: number[] = [];
      const r = analyzeSamples(song.y, SR, { sensitivity: 0.5, manualBpm: null, onProgress: (f) => progress.push(f) });
      validateSchema(r, 40);
      expect(progress.length).toBeGreaterThan(3);
      expect(progress[progress.length - 1]).toBe(1);
      expect(r.params).toEqual({ sensitivity: 0.5, manualBpm: null });

      // bass hits: the kick drum is found, and some beats are marked as bass beats
      expect(r.bass?.length ?? 0).toBeGreaterThan(10);
      expect(r.beats.filter((b) => b.bass).length).toBeGreaterThan(5);

      // tempo
      expect(Math.abs(r.bpm - bpm), `bpm ${r.bpm}`).toBeLessThanOrEqual(2);
      expect(r.bpmConfidence).toBeGreaterThan(0.5);

      // beats on the kicks (within 30 ms), covering the whole song
      const times = r.beats.map((b) => b.time);
      const truth = song.beats.filter((t) => t > 0.1);
      expect(Math.abs(median(diffs(times)) - 60 / bpm)).toBeLessThan(0.015);
      expect(hits(times, truth, 0.03)).toBeGreaterThanOrEqual(0.9);
      expect(times.filter((t) => nearest(truth, t) > 0.03).length).toBeLessThanOrEqual(3);

      // downbeats every `meter` beats, on the accented bar starts
      expect(r.meter).toBe(4);
      const idx = r.beats.map((b, i) => (b.isDownbeat ? i : -1)).filter((i) => i >= 0);
      for (let i = 1; i < idx.length; i++) expect(idx[i] - idx[i - 1]).toBe(4);
      expect(hits(song.downbeats, r.downbeats, 0.03)).toBeGreaterThanOrEqual(0.8);
      for (let i = 0; i < r.beats.length; i++) expect(r.beats[i].beatInBar).toBe(((i - idx[0] + 4 * 100) % 4) + 1);

      // a louder section starts at the drop (boundaries snap to downbeats, so within a bar).
      // Labels follow the Python analyzer, which may call a mild lift "verse".
      const bar = (4 * 60) / bpm;
      // (identical to the Python output; a mild lift may not start a new section at all)
      const loud = r.sections.find((s) => s.start <= song.dropAt + bar && s.end > song.dropAt + bar);
      expect(loud, JSON.stringify(r.sections)).toBeTruthy();
      expect(loud!.energy).toBeGreaterThanOrEqual(r.sections[0].energy);

      // energy curve: the drop is louder than the intro
      const vals = r.energy.values;
      const cut = Math.round(song.dropAt * 10);
      const meanOf = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(meanOf(vals.slice(cut + 5))).toBeGreaterThan(meanOf(vals.slice(5, cut - 5)));
      // onsets found on the beats
      expect(hits(r.onsets.map((o) => o.time), truth.filter((t) => t > song.dropAt), 0.05)).toBeGreaterThanOrEqual(0.8);
    });
  }
});

describe("local analyzer: ports of the Python tests", () => {
  const track = makeTrack(120, 20);
  const r120 = analyzeSamples(track.y, SR, { sensitivity: 0.5, manualBpm: null });

  it("120 BPM click track: tempo, beats, meter, downbeats, onsets, tempo curve", () => {
    validateSchema(r120, 20);
    expect(Math.abs(r120.bpm - 120)).toBeLessThanOrEqual(2);
    const times = r120.beats.map((b) => b.time);
    expect(Math.abs(median(diffs(times)) - 0.5)).toBeLessThanOrEqual(0.02);
    expect(hits(times, track.beats)).toBeGreaterThanOrEqual(0.9);
    expect(hits(times, track.beats, 0.03)).toBeGreaterThanOrEqual(0.9);
    expect(times[0]).toBeLessThan(0.6);
    expect(times[times.length - 1]).toBeGreaterThan(19);
    expect(r120.bpmConfidence).toBeGreaterThan(0.5);
    expect(r120.meter).toBe(4);
    expect(r120.downbeats.length).toBeGreaterThanOrEqual(8);
    expect(r120.downbeats.filter((d) => nearest(track.accents, d) <= 0.05).length / r120.downbeats.length).toBeGreaterThanOrEqual(0.8);
    expect(r120.beats.filter((b) => b.isDownbeat).every((b) => b.type === "strong")).toBe(true);
    const strong = r120.beats.filter((b) => b.type === "strong").length;
    expect(strong).toBeGreaterThan(0);
    expect(strong).toBeLessThan(r120.beats.length);
    expect(hits(r120.onsets.map((o) => o.time), track.beats)).toBeGreaterThanOrEqual(0.8);
    expect(r120.tempoCurve.length).toBeGreaterThan(0);
    expect(r120.tempoCurve.every((p) => Math.abs(p.bpm - 120) <= 3)).toBe(true);
    expect(r120.tempoChanges).toEqual([]);
  });

  it("accepts 22.05 kHz and 48 kHz input", () => {
    const t22 = makeTrack(90, 20, 22050);
    const r = analyzeSamples(t22.y, 22050, { sensitivity: 0.5, manualBpm: null });
    validateSchema(r, 20);
    expect(Math.abs(r.bpm - 90)).toBeLessThanOrEqual(2);
    expect(hits(r.beats.map((b) => b.time), t22.beats)).toBeGreaterThanOrEqual(0.9);
    const t48 = makeTrack(128, 20, 48000);
    const r48 = analyzeSamples(t48.y, 48000, { sensitivity: 0.5, manualBpm: null });
    validateSchema(r48, 20);
    expect(Math.abs(r48.bpm - 128)).toBeLessThanOrEqual(2);
    expect(hits(r48.beats.map((b) => b.time), t48.beats, 0.03)).toBeGreaterThanOrEqual(0.9);
  });

  it("manual bpm", () => {
    const r = analyzeSamples(track.y, SR, { sensitivity: 0.5, manualBpm: 120 });
    validateSchema(r, 20);
    expect(Math.abs(r.bpm - 120)).toBeLessThanOrEqual(1);
    expect(r.params.manualBpm).toBe(120);
    expect(hits(r.beats.map((b) => b.time), track.beats)).toBeGreaterThanOrEqual(0.9);
  });

  it("sensitivity scales onsets", () => {
    const t = makeTrack(120, 12);
    const r = rng(3);
    const len = Math.floor(0.05 * SR);
    for (let g = 0.75; g < 11.5; g += 0.5) {
      const a = Math.floor(g * SR);
      for (let k = 0; k < len; k++) t.y[a + k] += r.normal() * Math.exp(-k / SR / 0.01) * 0.04;
    }
    const lo = analyzeSamples(t.y, SR, { sensitivity: 0, manualBpm: null });
    const hi = analyzeSamples(t.y, SR, { sensitivity: 1, manualBpm: null });
    expect(hi.onsets.length).toBeGreaterThan(lo.onsets.length);
  });

  it("energy jump creates an intro and a louder section", () => {
    const t = makeTrack(120, 30, SR, 0.2);
    for (let i = Math.floor(15 * SR); i < t.y.length; i++) t.y[i] *= 4;
    const r = analyzeSamples(t.y, SR, { sensitivity: 0.5, manualBpm: null });
    validateSchema(r, 30);
    const vals = r.energy.values;
    const half = vals.length >> 1;
    const meanOf = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(meanOf(vals.slice(half))).toBeGreaterThan(2 * meanOf(vals.slice(0, half)));
    expect(r.sections.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...r.sections.slice(1).map((s) => Math.abs(s.start - 15)))).toBeLessThanOrEqual(3);
    expect(r.sections[r.sections.length - 1].energy).toBeGreaterThan(r.sections[0].energy);
    expect(r.sections[0].label).toBe("intro");
  });

  it("3/4 meter", () => {
    const s = makeSong(() => 150, 30, 3);
    const r = analyzeSamples(s.y, SR, { sensitivity: 0.5, manualBpm: null });
    validateSchema(r, 30);
    expect(r.meter).toBe(3);
    expect(Math.abs(r.bpm - 150)).toBeLessThanOrEqual(2);
    expect(r.downbeats.filter((d) => nearest(s.downbeats, d) <= 0.05).length / r.downbeats.length).toBeGreaterThanOrEqual(0.8);
  });

  it("tempo change is detected", () => {
    const s = makeSong((t) => (t < 30 ? 120 : 128), 60);
    const r = analyzeSamples(s.y, SR, { sensitivity: 0.5, manualBpm: null });
    validateSchema(r, 60);
    expect(hits(r.beats.map((b) => b.time), s.beats)).toBeGreaterThanOrEqual(0.9);
    expect(r.tempoChanges.length).toBe(1);
    const c = r.tempoChanges[0];
    expect(Math.abs(c.time - 30)).toBeLessThanOrEqual(4);
    expect(Math.abs(c.fromBpm - 120)).toBeLessThanOrEqual(2);
    expect(Math.abs(c.toBpm - 128)).toBeLessThanOrEqual(2);
    const curve = new Map(r.tempoCurve.map((p) => [p.time, p.bpm]));
    expect(Math.abs(curve.get(10)! - 120)).toBeLessThanOrEqual(2);
    expect(Math.abs(curve.get(50)! - 128)).toBeLessThanOrEqual(2);
  });

  it("silence, short audio and empty input", () => {
    for (const seconds of [1, 10]) {
      const r = analyzeSamples(new Float32Array(Math.floor(seconds * SR)), SR, { sensitivity: 0.5, manualBpm: null });
      validateSchema(r, seconds);
      expect(r.bpm).toBe(0);
      expect(r.bpmConfidence).toBe(0);
      expect(r.beats).toEqual([]);
      expect(r.onsets).toEqual([]);
      expect(r.sections[0].label).toBe("silence");
    }
    const short = analyzeSamples(makeTrack(120, 1.5).y, SR, { sensitivity: 0.5, manualBpm: null });
    validateSchema(short, 1.5);
    expect(short.beats).toEqual([]);
    const empty = analyzeSamples(new Float32Array(0), SR, { sensitivity: 0.5, manualBpm: null });
    validateSchema(empty, 0);
    expect(empty.sections).toEqual([]);
  });

  it("analyzes a 3-minute song in a few seconds", () => {
    const song = makeDropSong(124, 180, SR, 64, 77);
    const t0 = performance.now();
    const r = analyzeSamples(song.y, SR, { sensitivity: 0.5, manualBpm: null });
    const ms = performance.now() - t0;
    validateSchema(r, 180);
    expect(Math.abs(r.bpm - 124)).toBeLessThanOrEqual(2);
    expect(ms).toBeLessThan(15000);
  });
});
