import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it } from "vitest";
import { moved, newSteps, sampleClips, sampleSong, surprise, withPreset, withStep, withWay } from "@/lib/engine/beat-steps";
import { dot3, setSteps3D, shadeReach, view3, WALL3, type Frame3, type V3 } from "@/lib/engine/beat-steps-3d";
import { ballAt, cameraAt, railLight, zoomMax, zoomOf } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { newPair, newPlace } from "@/lib/engine/beat-steps-story";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { AspectRatio, BeatStepsLook, Clip, Project, StepHit, StepsCamera } from "@/lib/engine/types";

const surface = (w: number, h: number): Surface => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
};
const SECS = 14;
const song = (gap: (i: number) => number) => {
  const s = sampleSong(SECS);
  const hits: StepHit[] = [];
  for (let t = 0.6, i = 0; t < SECS - 0.3; t += gap(i++)) hits.push({ t: Math.round(t * 1000) / 1000, p: [0.95, 0.4, 0.7, 0.5][i % 4] });
  s.hits = hits;
  return s;
};
const SONGS = { even: () => 0.5, quick: () => 0.24, rails: (i: number) => (i % 5 === 4 ? 2.6 : 0.4) };
const looks: Record<string, BeatStepsLook> = {
  tubes: withPreset(newSteps().look, "tubes"),
  plates: withPreset(newSteps().look, "plates"),
  updown: withPreset(newSteps().look, "updown"),
  chrome: withPreset(newSteps().look, "chrome"),
};
const clipsOf = (look: BeatStepsLook, kind: keyof typeof SONGS) => sampleClips(look, song(SONGS[kind]), SECS, "there");

/** The pictures of a whole reel, as the 3D scene is asked for them. */
function frames(clips: Clip[], [W, H]: [number, number], fps: number): { t: number; f: Frame3 }[] {
  const got: { t: number; f: Frame3 }[] = [];
  const s = surface(W, H);
  const pool = new SurfacePool(surface, W, H);
  const project = { tracks: defaultTracks(), clips, settings: { aspectRatio: "9:16" as AspectRatio, fps: 30, background: "#000000", safeZones: false } } as unknown as Project;
  let now = 0;
  // (Something comes back, so it isn't drawn flat as well.)
  const blank = createCanvas(2, 2) as unknown as CanvasImageSource;
  setSteps3D({ draw: (f) => (got.push({ t: now, f }), blank) });
  for (let i = 0; i < SECS * fps; i++) renderFrame(s, project, (now = i / fps), { pool, factory: surface, assets: {}, quality: "export", getFrame: () => null });
  return got;
}
/** Where something is in the picture, -1..1 both ways. */
const seenAt = (f: Frame3, p: V3): [number, number] => {
  const d = p.map((v, i) => v - f.view.pos[i]) as V3;
  const k = 1 / (dot3(d, f.view.fwd) * Math.tan(f.view.fov / 2));
  return [(dot3(d, f.view.right) * k * f.H) / f.W, dot3(d, f.view.up) * k];
};
const inside = (f: Frame3, p: V3) => {
  const [x, y] = seenAt(f, p);
  return Math.abs(x) < 1.02 && Math.abs(y) < 1.02;
};

afterEach(() => setSteps3D(null));

describe("All steps are there from the start", () => {
  const cases = Object.keys(looks).flatMap((k) => (["even", "rails"] as const).flatMap((s) => [1, 0.5].map((z) => [k, s, z] as const)));
  it.each(cases)("%s, song %s, size %s: nothing comes or goes inside the picture", (name, kind, zoom) => {
    const clips = clipsOf({ ...looks[name], hits: ["light"], zoom }, kind);
    const { ending } = stepsScene(clips[0], clips, 9 / 16).layout;
    let was: { steps: Map<number, V3[]>; rails: Map<object, V3[]>; f: Frame3 } | null = null;
    for (const { t, f } of frames(clips, [54, 96], 15)) {
      if (ending && t >= ending.from) break;
      const steps = new Map(f.blocks.map((b) => [b.n, ([-0.5, 0, 0.5] as const).map((k): V3 => [b.x + k * b.len * Math.cos(b.tilt), b.y + k * b.len * Math.sin(b.tilt), b.z])]));
      const rails = new Map(f.rails.map((r) => [r.rail as object, [0, 0.25, 0.5, 0.75, 1].map((k): V3 => [r.rail.at(k).x, r.rail.at(k).y, 0])]));
      for (const b of f.blocks) expect(b.out === 1 && b.z + 0 === 0 && b.size === 1, `step ${b.n} at ${t}`).toBe(true);
      for (const r of f.rails) expect(r.out).toBe(1);
      if (was)
        for (const key of ["steps", "rails"] as const) {
          for (const [n, at] of { steps, rails }[key] as Map<unknown, V3[]>) if (!(was[key] as Map<unknown, V3[]>).has(n)) expect(at.some((p) => inside(f, p)), `${key} ${String(n)} comes at ${t}`).toBe(false);
          for (const [n, at] of was[key]) if (!({ steps, rails }[key] as Map<unknown, V3[]>).has(n)) expect(at.some((p) => inside(was!.f, p)), `${key} ${String(n)} goes at ${t}`).toBe(false);
        }
      was = { steps, rails, f };
    }
  });

  it("every step that could be seen is really there", () => {
    for (const camera of ["tilt", "high", "wide", "deep", "swing", "front", "close"] as StepsCamera[])
      for (const zoom of [1, 0.5]) {
        const clips = clipsOf({ ...looks.chrome, camera, zoom }, "quick");
        const l = stepsScene(clips[0], clips, 9 / 16).layout;
        for (const { t, f } of frames(clips, [54, 96], 1)) {
          if (l.ending && t >= l.ending.from) break;
          const has = new Set(f.blocks.map((b) => b.n));
          l.steps.forEach((s, i) => s.on == null && inside(f, [s.x, s.y, 0]) && expect(has.has(i), `${camera} ${zoom} step ${i} at ${t}`).toBe(true));
        }
      }
  });

  it("a rail that waits is dark, and lights up with the ball", () => {
    const clips = clipsOf(looks.chrome, "rails");
    const { rails } = stepsScene(clips[0], clips, 9 / 16).layout;
    expect(rails.length).toBeGreaterThan(1);
    let waited = 0;
    for (const { t, f } of frames(clips, [54, 96], 4))
      for (const r of f.rails) {
        const near = Math.max(...Array.from({ length: 21 }, (_, i) => r.lit(i / 20)));
        if (t < r.rail.from - 0.5) expect(near, `at ${t}`).toBeLessThan(0.02), waited++;
        if (t > r.rail.from + 0.05 && t < r.rail.to - 0.05) expect(near).toBeGreaterThan(0.5);
      }
    expect(waited).toBeGreaterThan(3);
    for (const r of rails) for (const t of [r.from, (r.from + r.to) / 2, r.to]) expect(railLight(r, t)).toBeCloseTo(r.k(t), 6);
  });

  it("reels from before keep their steps coming out of the wall", () => {
    const { there: _there, ...old } = looks.chrome;
    const got = frames(clipsOf(old, "even"), [54, 96], 10);
    expect(got.every(({ f }) => !f.band && f.zoom === 1)).toBe(true);
    expect(got.some(({ f }) => f.blocks.some((b) => b.out! > 0 && b.out! < 1))).toBe(true);
  });

  it("going up and down the ball never flies through a rail", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const clips = sampleClips({ ...looks.updown, step: "glass" }, song(SONGS.rails), SECS, seed);
      const l = stepsScene(clips[0], clips, 9 / 16).layout;
      expect(l.rails.length).toBeGreaterThan(0);
      for (const r of l.rails) for (const p of r.parts) {
        expect((p.b - p.a) * r.length).toBeGreaterThan(0.38);
        for (let t = l.start; t < l.end; t += 1 / 60) {
          const b = ballAt(l, t)!;
          if (!b || b.rail) continue;
          for (let k = p.a; k <= p.b; k += 0.1 / r.length) {
            const q = r.at(k);
            expect(Math.hypot(q.x + p.side * q.hy * l.r - b.x, q.y - p.side * q.hx * l.r - b.y), `${seed} at ${t}`).toBeGreaterThan(l.r * 0.75);
          }
        }
      }
    }
  });

  it("the gaps are only where something crosses, and never come into an older reel", () => {
    const { there: _there, ...old } = { ...looks.updown, step: "glass" as const };
    const parts = (look: BeatStepsLook, seed: string) => {
      const clips = sampleClips(look, song(SONGS.rails), SECS, seed);
      return stepsScene(clips[0], clips, 9 / 16).layout.rails.map((r) => r.parts.map((p) => [p.a, p.b]));
    };
    let [kept, all] = [0, 0];
    for (const seed of ["a", "b", "c", "d"]) {
      const before = parts(old, seed);
      for (const rail of parts({ ...old, there: true }, seed)) [kept, all] = [kept + rail.reduce((v, [a, b]) => v + b - a, 0), all + 1];
      expect(parts({ ...old }, seed)).toEqual(before);
      expect(before.every((r) => r.length === 1 && r[0][0] === 0 && r[0][1] === 1)).toBe(true);
    }
    expect(kept / all).toBeGreaterThan(0.65);
  });

  it("the shape at the end comes out of the steps, or from above the picture", () => {
    for (const name of ["chrome", "tubes", "updown"])
      for (const zoom of [1, 0.6, 0.5]) {
        const clips = clipsOf({ ...looks[name], zoom }, "even");
        const { ending } = stepsScene(clips[0], clips, 9 / 16).layout;
        const got = frames(clips, [54, 96], 30);
        const i = got.findIndex(({ t }) => t >= ending!.from);
        const was = got[i - 1].f.blocks;
        for (const b of got[i].f.blocks.filter((x) => x.small || x.out == null))
          if (inside(got[i].f, [b.x, b.y, 0])) expect(Math.min(...was.map((s) => Math.hypot(s.x - b.x, s.y - b.y))), `${name} ${zoom}`).toBeLessThan(1.2);
      }
  });

  it("is switched on by what moves the steps, not by colours and sliders", () => {
    const { there: _there, ...old } = looks.chrome;
    expect(withStep(old, "tube").there).toBe(true);
    expect(withWay(old, "stairs").there).toBe(true);
    expect(moved(old, { ...old, glow: 1, bright: 0.1, camera: "high", colors: ["#fff"] })).toBe(false);
    expect(moved(old, { ...old, pair: { ...newPair(), on: true } })).toBe(true);
    expect(moved(old, { ...old, almost: true })).toBe(true);
  });
});

describe("Minus and plus: the size in the video", () => {
  it("moves no step, no beat and no picture", () => {
    for (const name of Object.keys(looks)) {
      const at = [0.5, 0.8, 1, 1.2].map((zoom) => {
        const clips = clipsOf({ ...looks[name], zoom }, "rails");
        const { steps, legs, r, view, art } = stepsScene(clips[0], clips, 9 / 16).layout;
        return JSON.stringify({ steps, legs, r, view, art });
      });
      expect(new Set(at).size, name).toBe(1);
    }
  });
  it("shows twice as much at 50 %, and the shape at the end stays easy to read", () => {
    const clips = clipsOf(looks.tubes, "even");
    const l = stepsScene(clips[0], clips, 9 / 16).layout;
    expect(cameraAt(l, 3, 0.5).view / cameraAt(l, 3).view).toBeCloseTo(2, 5);
    expect(cameraAt(l, 3, 1)).toEqual(cameraAt(l, 3));
    expect(cameraAt(l, l.end, 0.5).view / cameraAt(l, l.end).view).toBeCloseTo(4 / 3, 5);
    expect(cameraAt(l, l.end, 1.2).view).toBeCloseTo(cameraAt(l, l.end).view, 5);
  });
  it.each(["tilt", "high", "wide", "deep", "swing", "front", "close"] as StepsCamera[])("camera %s: the ball stays in the picture, in front of a wall, at every size", (camera) => {
    for (const [W, H] of [[54, 96], [72, 72], [96, 54]] as [number, number][])
      for (const zoom of [0.5, 1.2])
        for (const way of ["mix", "updown"] as const) {
          const clips = clipsOf({ ...looks.chrome, camera, zoom, ...(way === "updown" && { way, step: "tile" as const }) }, "even");
          const l = stepsScene(clips[0], clips, W / H).layout;
          expect(shadeReach(camera, W / H)).toBeLessThan(2.4);
          for (const { t, f } of frames(clips, [W, H], 3)) {
            const half = f.zoom < 1 ? 27 : 17;
            for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
              const k = Math.tan(f.view.fov / 2);
              const d = [0, 1, 2].map((i) => f.view.fwd[i] + (f.view.right[i] * sx * k * W) / H + f.view.up[i] * sy * k);
              const far = (f.view.pos[2] - WALL3) / -d[2];
              // (The wall goes along in whole tiles: up to half of one aside.)
              expect(Math.max(Math.abs(f.view.pos[0] + d[0] * far - f.cam.x), Math.abs(f.view.pos[1] + d[1] * far - f.cam.y)), `${camera} ${W}:${H} ${zoom}`).toBeLessThan(half - 1);
            }
            if (!f.ball || t < 0.7 || t > l.end - 0.9) continue;
            const [x, y] = seenAt(f, [f.ball.x, f.ball.y, 0]);
            expect(Math.max(Math.abs(x), Math.abs(y)), `${camera} ${W}:${H} ${zoom} ${way} at ${t}`).toBeLessThan(0.97);
          }
        }
  });
  it("keeps to what makes sense for each kind of reel", () => {
    const { chrome } = looks;
    expect(zoomOf(chrome)).toBe(1);
    expect(zoomOf({ ...chrome, zoom: 9 })).toBe(1.2);
    expect(zoomOf({ ...chrome, zoom: 0.01 })).toBe(0.5);
    expect(zoomOf({ ...chrome, zoom: NaN })).toBe(1);
    expect(zoomMax({ ...chrome, camera: "close" })).toBe(1);
    expect(zoomOf({ ...chrome, zoom: 1.2, pair: { ...newPair(), on: true } })).toBe(1);
    expect(zoomOf({ ...chrome, zoom: 0.5, place: { ...newPlace(), on: true, photo: "p" } })).toBe(1);
  });
  it("stays when another ready look is chosen", () => {
    const small = { ...looks.chrome, zoom: 0.7 };
    expect(withPreset(small, "tubes").zoom).toBe(0.7);
    expect(surprise(small, () => 0.4).zoom).toBe(0.7);
    expect("zoom" in withPreset(looks.chrome, "tubes")).toBe(false);
  });
});
