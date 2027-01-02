import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it } from "vitest";
import { shotOf, TILES, WALLS } from "@/lib/client/steps-shots";
import { newSteps, sampleClips, sampleSong, STEP_LOOKS, surprise, withPreset } from "@/lib/engine/beat-steps";
import { dot3, flatLook, setSteps3D, view3, type Frame3 } from "@/lib/engine/beat-steps-3d";
import { inPicture } from "@/lib/engine/beat-steps-camera";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { BeatStepsLook, Project } from "@/lib/engine/types";

const surface = (w: number, h: number): Surface => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
};
const draw = (look: BeatStepsLook, t: number, [W, H] = [90, 160], quality: "export" | "preview" = "export") => {
  const s = surface(W, H);
  const project = { tracks: defaultTracks(), clips: sampleClips(look, sampleSong(12), 12), settings: { aspectRatio: "9:16", fps: 30, background: "#000000", safeZones: false } } as unknown as Project;
  renderFrame(s, project, t, { pool: new SurfacePool(surface, W, H), factory: surface, assets: {}, quality, getFrame: () => null });
  return s.ctx.getImageData(0, 0, W, H).data as unknown as Uint8ClampedArray;
};
const sum = (d: Uint8ClampedArray) => d.reduce((a, v) => a + v, 0);
const look3 = (l: Partial<BeatStepsLook> = {}): BeatStepsLook => ({ ...newSteps().look, ...l });

afterEach(() => setSteps3D(null));

describe("Beat Steps in 3D", () => {
  it("new reels are in 3D, older ones without a style stay as they were", () => {
    expect(newSteps().look.style).toBe("3d");
    let asked = 0;
    setSteps3D({ draw: () => (asked++, null) });
    draw(look3(), 5);
    expect(asked).toBe(1);
    const { style: _style, ...old } = look3();
    draw(old, 5);
    draw(look3({ style: "glow" }), 5);
    expect(asked).toBe(1);
  });

  it("a phone without 3D draws every look flat instead of nothing", () => {
    for (const { id } of STEP_LOOKS) {
      const l = withPreset(look3(), id);
      expect(sum(draw(l, 5.45)), id).toBeGreaterThan(90 * 160 * 255 + 40_000);
      const f = flatLook(l);
      expect(["swirl", "lightning", "fire", "ice", "disco", "photo"]).toContain(f.ball);
      expect(["glass", "neon", "piano", "disc", "laser", "crystal"]).toContain(f.step);
      expect(["plain", "brick", "color", "sky", "video"]).toContain(f.wall);
    }
  });

  it("the scene gets the ball, a light on each landing, and the picture's size", () => {
    const got: Frame3[] = [];
    setSteps3D({ draw: (f) => (got.push(f), null) });
    // The sample song has a beat every 0.6 s from 0.6 on.
    draw(look3(), 5.38);
    draw(look3(), 5.42);
    const [before, after] = got;
    expect([after.W, after.H, after.best]).toEqual([90, 160, true]);
    const most = (f: Frame3) => Math.max(0, ...f.lights.map((l) => l.power));
    expect(most(after)).toBeGreaterThan(most(before) * 2);
    expect(after.ball!.hot).toBeGreaterThan(0.4);
    expect(before.ball!.hot).toBeLessThan(0.1);
    // The ball touches the step it lands on: the lit one is right under it.
    const lit = [...after.blocks].sort((a, b) => b.lit - a.lit)[0];
    expect(Math.hypot(after.ball!.x - lit.x, after.ball!.y - lit.y)).toBeLessThan(1.3);
    for (const b of after.blocks) for (const v of [b.x, b.y, b.z, b.len, b.h, b.tilt, b.lit, b.size]) expect(Number.isFinite(v)).toBe(true);
  });

  it("the ball stays in the picture with every camera", () => {
    for (const camera of ["front", "tilt", "swing", "close"] as const) {
      let f: Frame3 | null = null;
      setSteps3D({ draw: (x) => ((f = x), null) });
      for (let t = 0.7; t < 11.9; t += 0.13) {
        draw(look3({ camera, loop: false }), t, [45, 80]);
        const { view, ball } = f! as Frame3;
        const to: [number, number, number] = [ball!.x - view.pos[0], ball!.y - view.pos[1], -view.pos[2]];
        const far = dot3(to, view.fwd);
        const half = Math.tan(view.fov / 2);
        const [x, y] = [dot3(to, view.right) / far / half / (9 / 16), dot3(to, view.up) / far / half];
        expect(Math.abs(x), `${camera} ${t.toFixed(2)} x`).toBeLessThan(1);
        expect(Math.abs(y), `${camera} ${t.toFixed(2)} y`).toBeLessThan(1);
      }
    }
  });

  it("draws every figure that is seen, from every camera, and none that is far out of the picture", () => {
    for (const [camera, zoom] of [["front", 1], ["high", 1], ["tilt", 1.2], ["wide", 1], ["high", 0.5]] as const) {
      let f: Frame3 | null = null;
      setSteps3D({ draw: (x) => ((f = x), null) });
      const look = { ...withPreset(look3(), "toys"), camera, zoom, ending: "none" as const };
      const clips = sampleClips(look, sampleSong(12), 12);
      const all = stepsScene(clips[0], clips, 9 / 16).layout.toys!.list;
      let [seen, left] = [0, 0];
      for (let t = 1; t < 11; t += 0.7) {
        draw(look, t, [45, 80]);
        const { view, toys } = f! as Frame3;
        for (const q of all) {
          const box = [q.body.left, q.body.right].flatMap((x) => [q.body.low, q.body.high].map((y) => inPicture(view, 9 / 16, x, y, q.at[2])));
          const drawn = toys!.list.find((v) => v.toy.at === q.at);
          if (box.some(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1)) {
            seen++;
            expect(drawn && !drawn.below, `${camera} ${zoom} ${t.toFixed(1)}`).toBe(true);
          }
          // (Half a picture away.)
          if (box.every(([, y]) => y < -0.5 || y > 1.5)) {
            left++;
            expect(!drawn || drawn.below, `${camera} ${zoom} ${t.toFixed(1)}`).toBe(true);
          }
        }
      }
      expect(seen).toBeGreaterThan(30);
      // (Zoomed out there are fewer of them.)
      expect(left).toBeGreaterThan(zoom < 1 ? 10 : 20);
    }
  });

  it("the camera's directions stand square to each other", () => {
    for (const camera of ["front", "tilt", "swing", "close"] as const)
      for (const t of [0, 3, 7.7]) {
        const v = view3({ x: 1, y: -20, view: 9 }, camera, t);
        for (const [a, b] of [[v.right, v.up], [v.up, v.fwd], [v.right, v.fwd]] as const) expect(dot3(a, b)).toBeCloseTo(0, 6);
        for (const a of [v.right, v.up, v.fwd]) expect(dot3(a, a)).toBeCloseTo(1, 6);
      }
  });

  it("what the scene draws is in the picture, and effects lie on top", () => {
    const red = surface(90, 160);
    red.ctx.fillStyle = "#c00000";
    red.ctx.fillRect(0, 0, 90, 160);
    setSteps3D({ draw: () => red.canvas as unknown as CanvasImageSource });
    const d = draw(look3({ hits: [], glow: 0 }), 3.2);
    const mid = (80 * 90 + 45) * 4;
    expect(d[mid]).toBeGreaterThan(120);
    expect(d[mid + 1]).toBeLessThan(60);
    expect(sum(draw(look3({ hits: ["sparks"], glow: 0 }), 5.5))).toBeGreaterThan(sum(draw(look3({ hits: [], glow: 0 }), 5.5)));
  });

  it("“Surprise me” keeps the style and only mixes what exists in it", () => {
    let n = 0.11;
    const pick = () => (n = (n * 7.13 + 0.37) % 1);
    const walls = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const l = surprise(look3(), pick);
      expect(l.style).toBe("3d");
      expect(l.colors.length).toBeGreaterThan(1);
      walls.add(l.wall);
      const g = surprise(look3({ style: "glow" }), pick);
      expect(g).toMatchObject({ style: "glow", ball: flatLook(g).ball, step: flatLook(g).step, wall: flatLook(g).wall });
    }
    expect(walls.size).toBeGreaterThan(5);
  });

  it("every choice has its picture in the app", () => {
    for (const id of TILES) {
      const file = path.resolve("public/steps", `${id}.jpg`);
      expect(existsSync(file) && statSync(file).size > 1500, `${id}: run node scripts/steps-tiles.mjs`).toBe(true);
      expect(shotOf("3d", id).look.style).toBe("3d");
    }
    expect(WALLS.every((w) => w.id === "video" || w.color3)).toBe(true);
  });
});
