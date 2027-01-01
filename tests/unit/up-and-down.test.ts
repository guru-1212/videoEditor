import { describe, expect, it } from "vitest";
import { calmTubes, firstSteps, fitView, newSteps, sampleClips, sampleSong, STEP_LOOKS, surprise, viewOf, withPreset, withStep, withTubes, withWay } from "@/lib/engine/beat-steps";
import { dot3, flatLook, view3, type V3 } from "@/lib/engine/beat-steps-3d";
import { ballAt, cameraAt, goesUp, UP_SIZE, type Step, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { newFloor, newPair, secondLook } from "@/lib/engine/beat-steps-story";
import { gravityOf, tileGap } from "@/lib/engine/beat-steps-throw";
import type { BeatStepsLook, StepHit, StepsKind } from "@/lib/engine/types";

const look = (l: Partial<BeatStepsLook> = {}): BeatStepsLook => ({ ...withPreset(newSteps().look, "updown"), ...l });
/** Seconds to the next beat, for songs of every kind. */
const songs: Record<string, (i: number) => number> = {
  even: () => 0.5,
  slow: () => 0.8,
  slower: () => 1.1,
  quick: () => 0.3,
  fast: () => 0.15,
  mixed: (i) => [0.5, 0.25, 0.25, 0.5, 0.15, 0.15, 0.2, 0.5, 1][i % 9],
  silent: (i) => (i % 8 === 7 ? 3.4 : 0.42),
  rails: (i) => (i % 4 === 3 ? 1.7 : 0.5),
  holes: (i) => (i % 9 === 8 ? 6 : 0.4),
  roll: (i) => (i % 12 < 8 ? 0.0885 : 0.354),
  any: (i) => 0.13 + 1.1 * ((Math.abs(Math.sin(i * 12.9898)) * 43758.5) % 1) ** 2,
};
const layout = (kind: string, l: BeatStepsLook = look(), seed = "a", ratio = 9 / 16, secs = 20, from = 0.6): StepsLayout => {
  const song = sampleSong(secs);
  const hits: StepHit[] = [];
  for (let t = from, i = 0; t < secs - 0.3; t += songs[kind](i++)) hits.push({ t: Math.round(t * 1000) / 1000, p: [0.95, 0.4, 0.7, 0.5][i % 4] });
  song.hits = hits;
  const clips = sampleClips(l, song, secs, seed);
  return stepsScene(clips[0], clips, ratio).layout;
};
const all = Object.keys(songs).flatMap((k) => ["a", "b", "c"].map((seed) => [k, seed] as const));
/** How far the ball goes into a tile at the worst moment of the reel, and when. */
const deepest = (l: StepsLayout) => {
  let worst = { deep: 0, at: 0 };
  for (let t = l.start; t < (l.ending?.from ?? l.end); t += 0.01) {
    const b = ballAt(l, t);
    if (b) for (const s of l.steps) if (Math.abs(s.y - b.y) < 2 && l.r - gapTo(s, b.x, b.y) > worst.deep) worst = { deep: l.r - gapTo(s, b.x, b.y), at: t };
  }
  return worst;
};
const gapTo = (s: Step, x: number, y: number) => tileGap({ x: s.x, y: s.y, nx: -Math.sin(s.tilt), ny: Math.cos(s.tilt), len: s.len, h: s.h, ...(s.round && s.len === s.h && { round: true }) }, x, y);
const KINDS: StepsKind[] = ["tile", "plate", "tube", "chrome", "rainbow", "band", "glass", "piano", "drum", "guitar", "bars", "wood", "neon", "disc", "laser", "crystal"];
/** The same way of the ball, with another kind of step. */
const withKind = (step: StepsKind, more: Partial<BeatStepsLook> = {}) => look({ ...withStep(look(), step), ...more });

describe("Up and down: the way of the ball", () => {
  it("strikes the face of a tile on every beat", () => {
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      expect(l.steps.length, kind).toBeGreaterThan(5);
      for (const s of l.steps) {
        const b = ballAt(l, s.at)!;
        // On the side the tile looks to, half its thickness and the ball's radius away.
        const out = (b.x - s.x) * -Math.sin(s.tilt) + (b.y - s.y) * Math.cos(s.tilt);
        expect(Math.abs(out - l.r - s.h / 2), `${kind} ${seed} at ${s.at}`).toBeLessThan(0.02);
      }
    }
  });
  it("really goes up: many strikes are on an underside, in slow and in fast songs", () => {
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      const under = l.steps.filter((s) => Math.cos(s.tilt) < -0.5);
      expect(under.length / l.steps.length, kind + seed).toBeGreaterThan(0.15);
      for (const s of under) expect(ballAt(l, s.at)!.y).toBeLessThan(s.y);
    }
  });
  it("never goes through a tile", () => {
    const bad: string[] = [];
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      let worst = 9;
      for (let t = l.start; t < (l.ending?.from ?? l.end); t += 0.01) {
        const b = ballAt(l, t);
        if (b) for (const s of l.steps) if (Math.abs(s.y - b.y) < 2) worst = Math.min(worst, gapTo(s, b.x, b.y) - l.r);
      }
      if (worst < -0.15) bad.push(`${kind} ${seed} ${worst.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
  });
  it("comes in past the tiles when the song starts late, and leaves past them when nothing is formed at the end", () => {
    const bad: string[] = [];
    for (const kind of ["even", "mixed", "quick"])
      for (const from of [0.6, 2.5, 4])
        for (const seed of ["a", "b", "c", "d"]) {
          const { deep, at } = deepest(layout(kind, look({ ending: "none" }), seed, 9 / 16, 14, from));
          if (deep > 0.12) bad.push(`${kind} ${from} ${seed}: ${deep.toFixed(2)} at ${at.toFixed(1)}`);
        }
    expect(bad).toEqual([]);
  });
  it("a big ball gets smaller where fast notes leave no room, and sliding its size plans only a few ways", () => {
    const big = layout("mixed", look({ ballSize: 1.5 }));
    expect(big.r).toBeLessThanOrEqual(0.46 * 0.74 * UP_SIZE + 1e-6);
    expect(deepest(big).deep).toBeLessThan(0.15);
    expect(new Set([0.8, 0.81, 0.83, 0.85, 0.87, 0.89].map((ballSize) => layout("even", look({ ballSize })).r)).size).toBe(1);
  });
  it("falls as things fall: one gravity, and never torn along", () => {
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      const [first, last] = [l.steps[0].at, l.steps[l.steps.length - 1].at];
      const G = gravityOf(l.steps.map((s) => s.at));
      for (const leg of l.legs) {
        if (leg.rail || !leg.way || leg.to > last + 1e-6) continue;
        const [a, b, c] = [leg.way(0.25).y, leg.way(0.5).y, leg.way(0.75).y];
        expect((2 * b - a - c) / ((leg.to - leg.from) / 4) ** 2, `${kind} ${seed}`).toBeCloseTo(G, 3);
      }
      for (let t = first + 0.01; t < last; t += 0.02) {
        const b = ballAt(l, t)!;
        expect(Math.hypot(b.vx, b.vy), `${kind} ${seed} at ${t}`).toBeLessThan(19);
      }
    }
  });
  it("is always in the picture, and the camera doesn't jump", () => {
    for (const ratio of [9 / 16, 4 / 5, 1, 16 / 9])
      for (const kind of Object.keys(songs)) {
        const l = layout(kind, look(), "a", ratio);
        const [first, last] = [l.steps[0].at, l.steps[l.steps.length - 1].at];
        let was = cameraAt(l, first);
        for (let t = first; t < last; t += 1 / 30) {
          const b = ballAt(l, t)!;
          const cam = cameraAt(l, t);
          const v = view3(cam, "high", t);
          const p: V3 = [b.x - v.pos[0], b.y - v.pos[1], -v.pos[2]];
          const k = 1 / Math.tan(v.fov / 2) / dot3(p, v.fwd);
          expect(Math.abs(dot3(p, v.right)) * k, `${kind} ${ratio} at ${t}`).toBeLessThan(ratio * 0.95);
          expect(Math.abs(dot3(p, v.up)) * k, `${kind} ${ratio} at ${t}`).toBeLessThan(0.85);
          expect(Math.hypot(cam.x - was.x, cam.y - was.y) * 30, `${kind} at ${t}`).toBeLessThan(9);
          was = cam;
        }
      }
  });
  it("on the whole it goes down, and rolls on curved rails where nothing is played", () => {
    for (const kind of Object.keys(songs)) {
      const l = layout(kind);
      expect(l.steps[l.steps.length - 1].y, kind).toBeLessThan(l.steps[0].y - 5);
    }
    expect(layout("silent").rails.length).toBeGreaterThan(3);
    expect(layout("even").rails.length).toBeLessThan(3);
  });
  it("is the same every time, and the same at every size of the picture", () => {
    const places = (l: StepsLayout) => l.steps.map((s) => [s.x, s.y, s.tilt]);
    expect(places(layout("mixed"))).toEqual(places(layout("mixed", look({ glow: 1, colors: ["#ffffff"] }))));
    expect(places(layout("mixed", look(), "a", 300 / 533))).toEqual(places(layout("mixed", look(), "a", 1080 / 1920)));
    expect(places(layout("mixed"))).not.toEqual(places(layout("mixed", look(), "b")));
  });
  it("no beat, one beat or only two are no problem", () => {
    for (const n of [0, 1, 2]) {
      const song = sampleSong(8);
      song.hits = [{ t: 1, p: 1 }, { t: 1.6, p: 1 }].slice(0, n);
      const clips = sampleClips(look(), song, 8, "a");
      const l = stepsScene(clips[0], clips, 9 / 16).layout;
      expect(l.steps.length).toBe(n);
      if (n) expect(ballAt(l, 1)).toBeTruthy();
    }
  });
});

describe("Up and down with every kind of step", () => {
  it.each(KINDS)("%s: struck on every beat from its own side, never gone through, and many from below", (step) => {
    for (const kind of Object.keys(songs)) {
      const l = layout(kind, withKind(step));
      expect(l.steps.length, kind).toBeGreaterThan(5);
      for (const s of l.steps) {
        const b = ballAt(l, s.at)!;
        expect(Math.abs(gapTo(s, b.x, b.y) - l.r), `${kind} at ${s.at}`).toBeLessThan(0.02);
      }
      expect(l.steps.filter((s) => Math.cos(s.tilt) < -0.5).length / l.steps.length, kind).toBeGreaterThan(0.1);
      const { deep, at } = deepest(l);
      expect(deep, `${kind} at ${at.toFixed(2)}`).toBeLessThan(0.15);
    }
  }, 60_000);
  it.each(["tube", "plate", "drum"] as const)("%s: the ball stays in the picture, whichever its camera", (step) => {
    const lk = withKind(step);
    for (const ratio of [9 / 16, 1, 16 / 9])
      for (const kind of ["even", "mixed", "silent", "any"]) {
        const l = layout(kind, lk, "a", ratio);
        for (let t = l.steps[0].at; t < l.steps[l.steps.length - 1].at; t += 1 / 20) {
          const b = ballAt(l, t)!;
          const v = view3(cameraAt(l, t), lk.camera!, t);
          const p: V3 = [b.x - v.pos[0], b.y - v.pos[1], -v.pos[2]];
          const k = 1 / Math.tan(v.fov / 2) / dot3(p, v.fwd);
          expect(Math.abs(dot3(p, v.right)) * k, `${kind} ${ratio} at ${t}`).toBeLessThan(ratio * 0.97);
          expect(Math.abs(dot3(p, v.up)) * k, `${kind} ${ratio} at ${t}`).toBeLessThan(0.9);
        }
      }
  });
  it("another kind of step keeps the way, and brings its own camera and rail", () => {
    const up = look();
    expect(look(withStep(up, "glass"))).toMatchObject({ step: "glass", way: "updown", camera: "high", rail: "curve" });
    expect(look(withStep(up, "tube"))).toMatchObject({ step: "tube", way: "updown", camera: "wide", rail: "curve" });
    expect(look(withStep(up, "plate"))).toMatchObject({ step: "plate", way: "updown", camera: "deep", rail: "curve" });
    const falls: BeatStepsLook = { ...newSteps().look, way: "stairs", step: "tube", camera: "wide", rail: "pins" };
    expect({ ...falls, ...withStep(falls, "glass") }).toMatchObject({ way: "stairs", camera: "tilt", rail: "ladder" });
    // A camera the user has chosen stays.
    expect(withStep({ ...falls, camera: "swing" }, "glass").camera).toBeUndefined();
    // Small tiles of 1.0.72 that only go down were seen from above.
    expect(withStep(look({ way: "mix" }), "chrome")).toMatchObject({ camera: "tilt", rail: "ladder" });
  });
  it("a camera and a rail the user has chosen stay", () => {
    const mine = { camera: "swing", rail: "pipe" } as const;
    const flat: BeatStepsLook = { ...newSteps().look, step: "chrome", style: "glow", ...mine };
    expect({ ...flat, ...withStep(flat, "chrome") }).toMatchObject({ style: "3d", step: "chrome", ...mine });
    const mix: BeatStepsLook = { ...flat, style: "3d", way: "mix" };
    expect({ ...mix, ...withWay(mix, "updown") }).toMatchObject({ way: "updown", ...mine });
  });
  it("two balls only go down: their camera too, and it comes back without them", () => {
    const up = look();
    const two = { ...up, pair: newPair() };
    const seen = { ...two, ...fitView(up, two) };
    expect(seen).toMatchObject({ camera: "tilt", rail: "ladder" });
    expect(withWay(seen, "updown").camera).toBeUndefined();
    const one = { ...seen, pair: null };
    expect({ ...one, ...fitView(seen, one) }).toMatchObject({ camera: "high", rail: "curve" });
  });
  it("chosen by hand it is seen right after the flat look as well", () => {
    const flat: BeatStepsLook = { ...look(withWay(look(), "updown")), style: "glow" };
    expect({ ...withPreset(flat, "neon"), style: "3d" }).toMatchObject({ way: "updown", camera: "high", rail: "curve" });
  });
  it("chosen by hand it stays with every ready look and “Surprise me”, and goes when another way is chosen", () => {
    const mine: BeatStepsLook = { ...newSteps().look, ...withWay(newSteps().look, "updown") };
    expect(mine).toMatchObject({ way: "updown", ...viewOf(mine.step, true) });
    for (const { id, look: l } of STEP_LOOKS) expect(withPreset(mine, id), id).toMatchObject({ way: "updown", step: l.step ?? newSteps().look.step, ...viewOf(l.step ?? newSteps().look.step, true) });
    expect(withPreset(withPreset(mine, "updown"), "chrome").way).toBe("updown");
    let n = 9;
    const pick = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let i = 0, l = mine; i < 100; i++) expect((l = surprise(l, pick)).way).toBe("updown");
    const back = { ...mine, ...withWay(mine, "mix") };
    expect(back).toMatchObject({ way: "mix", ...viewOf(mine.step, false) });
    expect(withPreset(back, "chrome").way).toBe("mix");
  });
  it("in the flat look a 3D step, or going up, switches to real 3D", () => {
    const flat: BeatStepsLook = { ...newSteps().look, style: "glow", step: "glass" };
    expect({ ...flat, ...withStep(flat, "neon") }).toMatchObject({ style: "glow", step: "neon" });
    expect({ ...flat, ...withStep(flat, "tube") }).toMatchObject({ style: "3d", step: "tube", camera: "wide", rail: "pins" });
    expect({ ...flat, ...withWay(flat, "updown") }).toMatchObject({ style: "3d", way: "updown", camera: "high", rail: "curve" });
  });
  it("light tubes and calm tubes are two choices", () => {
    const calm = look(withTubes(look(), true));
    expect(calm.tile, "the warm tiles' own colours are gone").toBeNull();
    expect(calmTubes(calm)).toBe(true);
    const light = { ...calm, ...withTubes(calm, false) };
    expect(light.step).toBe("tube");
    expect(calmTubes(light)).toBe(false);
  });
});

describe("Two balls with every kind of step", () => {
  it.each(KINDS)("%s: each on its own side, on the beat, and never through a step", (step) => {
    for (const kind of ["even", "mixed", "fast", "silent", "any"]) {
      const base = withPreset(newSteps().look, "tubes");
      const l = layout(kind, { ...base, ...(step !== "tube" && withStep(base, step)), pair: newPair() });
      expect(l.steps.length, kind).toBeGreaterThan(5);
      for (const s of l.steps) {
        if (s.who == null) continue;
        const b = ballAt(l, s.at, s.who)!;
        expect(Math.abs(gapTo(s, b.x, b.y) - l.r), `${kind} at ${s.at}`).toBeLessThan(0.06);
      }
      let worst = { deep: 0, at: 0 };
      for (let t = l.start; t < (l.ending?.from ?? l.end); t += 0.01)
        for (const who of [0, 1] as const) {
          const b = ballAt(l, t, who);
          if (b) for (const s of l.steps) if (Math.abs(s.y - b.y) < 2 && l.r - gapTo(s, b.x, b.y) > worst.deep) worst = { deep: l.r - gapTo(s, b.x, b.y), at: t };
        }
      // (Dropping past the corner of its own board it has always brushed it a little.)
      expect(worst.deep, `${kind} at ${worst.at.toFixed(2)}`).toBeLessThan(step === "tube" ? 0.1 : 0.22);
    }
  });
});

describe("Up and down: where it is used", () => {
  it("“Surprise me” finds it, and never leaves its way, camera or rail behind", () => {
    let n = 5;
    const pick = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const seen = new Set<string>();
    let l = look();
    for (let i = 0; i < 400; i++) {
      l = surprise(l, pick);
      seen.add(l.step);
      if (l.way === "updown") expect({ camera: l.camera, rail: l.rail }).toEqual(viewOf(l.step, true));
      else expect([l.step, l.camera]).not.toEqual([l.step, "high"]);
      if (l.step !== "plate") expect(l.camera).not.toBe("deep");
    }
    expect([...seen]).toEqual(expect.arrayContaining(["tile", "plate", "tube", "chrome"]));
  });
  it("with every kind of step in 3D, and not with what needs steps to lie on", () => {
    for (const step of KINDS) expect(goesUp(withKind(step)), step).toBe(true);
    expect(goesUp(look())).toBe(true);
    for (const l of [look({ style: "glow" }), look({ way: "mix" }), look({ almost: true }), look({ pair: newPair() }), look({ floor: { ...newFloor(), on: true } })]) expect(goesUp(l)).toBe(false);
  });
  it("the user's own way comes back after it", () => {
    const stairs: BeatStepsLook = { ...newSteps().look, way: "stairs" };
    const up = withPreset(stairs, "updown");
    expect(up.way).toBe("updown");
    expect(withPreset(withPreset(up, "updowncool"), "chrome").way).toBe("stairs");
    expect(withPreset(up, "chrome").wayWas).toBeUndefined();
  });
  it("nothing hangs on the smooth wall, and the user's own photos are not lost", () => {
    const mine: BeatStepsLook = { ...newSteps().look, art: { on: true, set: "mine", photos: ["p1"] } };
    for (const id of ["updown", "updowncool", "plates"]) {
      expect(withPreset(mine, id).art, id).toMatchObject({ on: false, photos: ["p1"] });
      expect(withPreset(withPreset(mine, id), "tubes").art, id).toMatchObject({ on: true, photos: ["p1"] });
    }
  });
  it("two cricket balls are two colours", () => {
    const pair = { ...newPair(), color: "#2244aa" };
    expect(secondLook(look(), pair).ballColors[0]).toBe("#2244aa");
    expect(secondLook(look({ ball: "chrome" }), pair).ballColors[0]).toBe(look().ballColors[0]);
  });
  it("a ready look brings its way, and takes it away again", () => {
    expect(look().way).toBe("updown");
    for (const { id, look: l } of STEP_LOOKS) expect(withPreset(look(), id).way, id).toBe(l.way ?? "mix");
    expect(withPreset({ ...newSteps().look, way: "stairs" }, "chrome").way).toBe("stairs");
    expect(withPreset(look(), "chrome").tile).toBeUndefined();
  });
  it("without 3D there is something flat for everything new", () => {
    expect(flatLook(look())).toMatchObject({ ball: "swirl", step: "glass", wall: "plain" });
    expect(flatLook(withPreset(newSteps().look, "plates"))).toMatchObject({ step: "disc", wall: "plain" });
  });
});

describe("Curved plates", () => {
  it("are struck on every beat", () => {
    const plates = withPreset(firstSteps().look, "plates");
    for (const [kind, seed] of all) {
      const l = layout(kind, plates, seed);
      const struck = l.steps.filter((s) => s.round);
      expect(struck.length, kind).toBeGreaterThan(5);
      for (const s of struck) {
        const b = ballAt(l, s.at)!;
        expect(Math.abs(Math.hypot(b.x - s.x, b.y - s.y) - s.h / 2 - l.r), `${kind} ${seed} at ${s.at}`).toBeLessThan(0.02);
      }
    }
  });
  it("are not touched on the way where fast notes turn slow", () => {
    const plates = withPreset(firstSteps().look, "plates");
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) expect(deepest(layout("roll", plates, seed)).deep, seed).toBeLessThan(0.12);
  });
  it("are never gone through", () => {
    const plates = withPreset(firstSteps().look, "plates");
    const bad: string[] = [];
    for (const [kind, seed] of all) {
      const l = layout(kind, plates, seed);
      let worst = 9;
      for (let t = l.start; t < (l.ending?.from ?? l.end); t += 0.01) {
        const b = ballAt(l, t);
        if (b) for (const s of l.steps) if (s.round && Math.abs(s.y - b.y) < 2) worst = Math.min(worst, gapTo(s, b.x, b.y) - l.r);
      }
      if (worst < -0.15) bad.push(`${kind} ${seed} ${worst.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
  });
});
