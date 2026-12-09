import { describe, expect, it } from "vitest";
import { cubicBezier, ease, EASINGS } from "@/lib/engine/easing";
import { interpolate, sourceTimeAt, transformAt, upsertKeyframe } from "@/lib/engine/keyframes";
import { buildMotionKeyframes, MOTION_PRESETS } from "@/lib/engine/motion";
import { makeClip } from "@/lib/engine/project";
import { hashString, Rng } from "@/lib/engine/random";
import { frameSize, type Keyframe } from "@/lib/engine/types";

const kf = (t: number, v: number, easing: Keyframe["easing"] = "linear"): Keyframe => ({ id: `${t}`, t, v, easing });

describe("easing", () => {
  it("every easing starts at 0 and ends at 1", () => {
    for (const [name, fn] of Object.entries(EASINGS)) {
      expect(fn(0), name).toBeCloseTo(0, 5);
      expect(fn(1), name).toBeCloseTo(1, 5);
    }
  });
  it("ease-in is slow at the start, ease-out fast", () => {
    expect(ease("easeIn", 0.25)).toBeLessThan(0.25);
    expect(ease("easeOut", 0.25)).toBeGreaterThan(0.25);
  });
  it("overshoot easing exceeds 1 mid-way", () => {
    const max = Math.max(...Array.from({ length: 100 }, (_, i) => ease("backOut", i / 100)));
    expect(max).toBeGreaterThan(1);
  });
  it("cubic bezier matches linear for (0,0,1,1) and CSS ease midpoint", () => {
    const lin = cubicBezier(0, 0, 1, 1);
    expect(lin(0.3)).toBeCloseTo(0.3, 3);
    const cssEase = cubicBezier(0.25, 0.1, 0.25, 1);
    expect(cssEase(0.5)).toBeCloseTo(0.8024, 2);
  });
  it("custom easing uses bezier points", () => {
    expect(ease("custom", 0.5, [0, 0, 1, 1])).toBeCloseTo(0.5, 3);
  });
});

describe("keyframes", () => {
  it("interpolates linearly and clamps outside the range", () => {
    const list = [kf(0, 0), kf(2, 10)];
    expect(interpolate(list, 1, 99)).toBeCloseTo(5);
    expect(interpolate(list, -1, 99)).toBe(0);
    expect(interpolate(list, 5, 99)).toBe(10);
    expect(interpolate(undefined, 1, 7)).toBe(7);
  });
  it("applies the easing of the segment's first keyframe", () => {
    const list = [kf(0, 0, "easeIn"), kf(1, 1)];
    expect(interpolate(list, 0.5, 0)).toBeCloseTo(0.125);
  });
  it("handles many keyframes (binary search)", () => {
    const list = Array.from({ length: 50 }, (_, i) => kf(i, i * 2));
    expect(interpolate(list, 33.5, 0)).toBeCloseTo(67);
  });
  it("upsert keeps keyframes sorted and replaces at the same time", () => {
    let map = upsertKeyframe({}, "x", { t: 1, v: 1, easing: "linear" });
    map = upsertKeyframe(map, "x", { t: 0, v: 0, easing: "linear" });
    map = upsertKeyframe(map, "x", { t: 1, v: 5, easing: "linear" });
    expect(map.x!.map((k) => [k.t, k.v])).toEqual([
      [0, 0],
      [1, 5],
    ]);
  });
  it("transformAt combines base transform and keyframes", () => {
    const clip = makeClip({ trackId: "v1", type: "media", start: 0, duration: 2, keyframes: { scaleX: [kf(0, 1), kf(2, 2)] } });
    const tr = transformAt(clip, 1);
    expect(tr.scaleX).toBeCloseTo(1.5);
    expect(tr.opacity).toBe(1);
  });
  it("speed ramps integrate source time", () => {
    const constant = makeClip({ trackId: "v1", type: "media", start: 0, duration: 4, speed: 2, sourceIn: 1 });
    expect(sourceTimeAt(constant, 2)).toBeCloseTo(5);
    // Speed ramps from 1x to 3x over 2s → integral = 4s of source.
    const ramp = makeClip({ trackId: "v1", type: "media", start: 0, duration: 2, keyframes: { speed: [kf(0, 1), kf(2, 3)] } });
    expect(sourceTimeAt(ramp, 2)).toBeCloseTo(4, 1);
  });
});

describe("motion presets", () => {
  it("every preset produces finite keyframes within the clip span", () => {
    for (const preset of MOTION_PRESETS) {
      const map = buildMotionKeyframes({ preset, intensity: 1 }, { duration: 3, beats: [0.5, 1, 1.5, 2, 2.5], seed: "s" });
      for (const list of Object.values(map)) {
        for (const k of list ?? []) {
          expect(Number.isFinite(k.v), preset).toBe(true);
          expect(k.t, preset).toBeGreaterThanOrEqual(-1e-6);
          expect(k.t, preset).toBeLessThanOrEqual(3 + 1e-6);
        }
      }
    }
  });
  it("zoom in grows and zoom out shrinks", () => {
    const zin = buildMotionKeyframes({ preset: "zoomIn", intensity: 1 }, { duration: 2 });
    expect(zin.scaleX!.at(-1)!.v).toBeGreaterThan(zin.scaleX![0].v);
    const zout = buildMotionKeyframes({ preset: "zoomOut", intensity: 1 }, { duration: 2 });
    expect(zout.scaleX!.at(-1)!.v).toBeLessThan(zout.scaleX![0].v);
  });
  it("beat pulse peaks on beats", () => {
    const map = buildMotionKeyframes({ preset: "beatPulse", intensity: 1 }, { duration: 2, beats: [0.5, 1.0, 1.5] });
    const at = (t: number) => interpolate(map.scaleX, t, 1);
    expect(at(1.0)).toBeGreaterThan(at(0.9));
    expect(at(1.0)).toBeGreaterThan(at(1.25));
  });
});

describe("random", () => {
  it("is deterministic per seed", () => {
    const a = new Rng("seed-1");
    const b = new Rng("seed-1");
    const c = new Rng("seed-2");
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(sa).toEqual(Array.from({ length: 5 }, () => b.next()));
    expect(sa).not.toEqual(Array.from({ length: 5 }, () => c.next()));
  });
  it("forks are independent and stable", () => {
    expect(new Rng("x").fork("a").next()).toBe(new Rng("x").fork("a").next());
    expect(new Rng("x").fork("a").next()).not.toBe(new Rng("x").fork("b").next());
  });
  it("weighted choice respects weights", () => {
    const r = new Rng("w");
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 4000; i++) counts[r.weighted({ a: 1, b: 3, c: 0 })!]++;
    expect(counts.c).toBe(0);
    expect(counts.b / counts.a).toBeGreaterThan(2.3);
    expect(counts.b / counts.a).toBeLessThan(3.9);
  });
  it("hash is stable", () => {
    expect(hashString("abc")).toBe(hashString("abc"));
  });
});

describe("frame sizes", () => {
  it("computes even output sizes per aspect ratio", () => {
    expect(frameSize("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
    expect(frameSize("16:9", 1080)).toEqual({ width: 1920, height: 1080 });
    expect(frameSize("1:1", 720)).toEqual({ width: 720, height: 720 });
    expect(frameSize("4:5", 1080)).toEqual({ width: 1080, height: 1350 });
    expect(frameSize("9:16", 1440)).toEqual({ width: 1440, height: 2560 });
  });
});
