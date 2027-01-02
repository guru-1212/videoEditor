/** A name on the wall in reels that leave it little room: fast songs, short reels, other shapes, titles, no landing at all. */
import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it } from "vitest";
import { encodeLevels } from "@/lib/engine/ai-talk";
import { bare, newSteps, sampleClips, STEP_LOOKS, withPreset } from "@/lib/engine/beat-steps";
import { setSteps3D, WALL3 } from "@/lib/engine/beat-steps-3d";
import { newArt } from "@/lib/engine/beat-steps-art";
import { inPicture, seenAt } from "@/lib/engine/beat-steps-camera";
import { ballAt, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { signNote } from "@/lib/engine/beat-steps-sign-reel";
import type { SignSpot } from "@/lib/engine/beat-steps-sign-way";
import { newSign, signShown } from "@/lib/engine/beat-steps-signs";
import { newPair } from "@/lib/engine/beat-steps-story";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { drawWatermark, renderFrame } from "@/lib/engine/compositor";
import { defaultTracks } from "@/lib/engine/project";
import type { BeatStepsLook, BeatStepsSong, Clip, Project, StepsSign } from "@/lib/engine/types";

const REEL = 9 / 16;
/** A landing every `gap` seconds from `first` on; none when `gap` is 0. */
const song = (seconds: number, first: number, gap: number): BeatStepsSong => ({
  assetId: "x",
  from: 0,
  hits: gap ? Array.from({ length: Math.ceil((seconds - first) / gap) }, (_, i) => ({ t: first + i * gap, p: 0.5 })) : [],
  drop: null,
  level: encodeLevels(Array.from({ length: seconds * 10 + 1 }, () => 0.5)),
});
interface Reel {
  look: BeatStepsLook;
  clips: Clip[];
  l: StepsLayout;
  ratio: number;
}
function reel(o: { id?: string; seconds?: number; first?: number; gap?: number; ratio?: number; more?: Partial<BeatStepsLook>; sign?: Partial<StepsSign>; title?: { y: number; at: number; time: number } }): Reel {
  const { id = "chrome", seconds = 15, first = 0.6, gap = 0.5, ratio = REEL } = o;
  const look: BeatStepsLook = { ...withPreset(newSteps().look, id), ...o.more, sign: { ...newSign("@your_name"), ...o.sign } };
  const clips = sampleClips(look, song(seconds, first, gap), seconds, "hard");
  if (o.title) clips.push(title(clips[0], o.title));
  return { look, clips, ratio, l: stepsScene(clips[0], clips, ratio).layout };
}
const title = (like: Clip, { y, at, time }: { y: number; at: number; time: number }) => ({ ...like, id: "title", type: "text", fx: undefined, start: at, duration: time, text: { content: "My title", size: 0.08 }, transform: { ...like.transform, x: 0, y: y - 0.5 } }) as unknown as Clip;
const spot = (r: Reel, k: SignSpot["k"]) => r.l.signs!.find((s) => s.k === k);
const time = (r: Reel, k: SignSpot["k"]) => {
  const s = spot(r, k);
  return s ? Math.min(r.l.end, s.to) - Math.max(r.l.start, s.from) : 0;
};
/** From top to bottom and side to side of the picture, 0..1. */
function place(r: Reel, s: SignSpot, t: number) {
  const v = seenAt(r.l, r.look, t, r.ratio).seen;
  const all = [-0.5, 0.5].flatMap((a) => [-0.5, 0.5].map((b) => inPicture(v, r.ratio, s.x + a * s.w, s.y + b * s.h, WALL3)));
  const [x, y] = [all.map((p) => p[0]), all.map((p) => p[1])];
  return { left: Math.min(...x), right: Math.max(...x), top: Math.min(...y), low: Math.max(...y) };
}
const LOOKS = ["toys", ...STEP_LOOKS.filter((l) => l.id !== "toys").filter((_, i) => i % 4 === 0).map((l) => l.id)];

describe("A name on the wall: little room", () => {
  it("is there in fast songs too, and every landing stays in the picture", () => {
    for (const gap of [0.12, 0.16, 0.2, 0.25])
      for (const id of LOOKS)
        for (const style of ["trident", "metal"] as const) {
          const r = reel({ id, gap, first: 0, sign: { style, where: "start" } });
          expect(time(r, "start"), `${id} ${style} ${gap}`).toBeGreaterThan(0.75);
          const s = spot(r, "start")!;
          const at = place(r, s, 0);
          expect(at.right - at.left).toBeGreaterThan(0.28);
          for (const x of r.l.steps) {
            const b = ballAt(r.l, x.at)!;
            expect(inPicture(seenAt(r.l, r.look, x.at, REEL).seen, REEL, b.x, b.y, 0)[1]).toBeLessThan(0.95);
          }
        }
  });
  it("is there with Up & down in every shape", () => {
    for (const ratio of [REEL, 4 / 5, 1, 16 / 9])
      for (const id of ["updown", "updowncool"])
        for (const style of ["trident", "metal", "lava"] as const) expect(time(reel({ id, ratio, sign: { style } }), "start"), `${ratio} ${id} ${style}`).toBeGreaterThan(0.75);
  });
  it("is there in short reels, at the end without a shape", () => {
    for (const seconds of [4, 5, 6, 8])
      for (const id of LOOKS) {
        const r = reel({ id, seconds, first: 0.3 });
        expect(time(r, "start"), `${id} ${seconds}`).toBeGreaterThan(0.6);
        expect(time(r, "end"), `${id} ${seconds}`).toBeGreaterThan(0.9);
      }
  });
  it("says so when there is really no room", () => {
    const r = reel({ seconds: 2, first: 0.3 });
    expect(signNote(r.look, r.l)).toMatch(/^[A-Z][^.]*\. .*\.$/);
    const good = reel({});
    expect(signNote(good.look, good.l)).toBeNull();
    expect(signNote({ ...good.look, sign: null }, good.l)).toBeNull();
    const gone = { start: 0, end: 15, signs: [] };
    for (const where of ["start", "end", "both"] as const) expect(signNote({ ...good.look, sign: { ...newSign("Name"), where } }, gone)).toMatch(/no room/);
  });
  it("is there in a song without a single landing: the ball rolls by", () => {
    for (const seconds of [6, 10, 15, 30])
      for (const id of ["chrome", "updown", "tubes"])
        for (const pair of [false, true]) {
          const r = reel({ id, seconds, gap: 0, more: pair ? { pair: newPair() } : {} });
          expect(r.l.steps).toHaveLength(0);
          expect(time(r, "start"), `${id} ${seconds} ${pair}`).toBeGreaterThan(0.75);
          expect(time(r, "end"), `${id} ${seconds} ${pair}`).toBeGreaterThan(0.9);
        }
  });
  it("is never cut at the end, however late the song starts", () => {
    for (const [seconds, zoom, first] of [[10, 0.5, 7.3], [8, 0.5, 6], [8, 1, 6], [5.3, 0.5, 3], [6, 1, 2]])
      for (const id of LOOKS) {
        const r = reel({ id, seconds, first, more: { zoom } });
        const s = spot(r, "end")!;
        expect(s, `${id} ${seconds}`).toBeDefined();
        for (let t = s.from + 0.3; t < r.l.end; t += 0.05) {
          const at = place(r, s, t);
          expect(Math.min(at.left, at.top, 1 - at.right, 1 - at.low), `${id} ${seconds} at ${t.toFixed(2)}`).toBeGreaterThan(-0.002);
        }
      }
  });
  it("the camera never jumps, also when the first beat comes late", () => {
    for (const ratio of [REEL, 4 / 5])
      for (const zoom of [0.5, 0.6, 1])
        for (const first of [7, 9, 12]) {
          const r = reel({ seconds: 30, first, ratio, more: { zoom } });
          for (let t = 0; t < 16; t += 1 / 30) {
            const [a, b] = [seenAt(r.l, r.look, t, ratio), seenAt(r.l, r.look, t + 1 / 30, ratio)];
            const [y0, y1] = [a, b].map((v) => inPicture(v.seen, ratio, 0, a.cam.y, WALL3)[1]);
            expect(Math.abs(y1 - y0), `z${zoom} first ${first} at ${t.toFixed(2)}`).toBeLessThan(0.02);
          }
        }
  });
});

describe("A name on the wall: the user's title", () => {
  it("in the middle of the picture is never over it", () => {
    for (const where of ["start", "end"] as const)
      for (const y of [0.14, 0.45, 0.5])
        for (const style of ["trident", "castle", "metal"] as const)
          for (const id of LOOKS) {
            const at = where === "start" ? 0 : 12;
            const r = reel({ id, sign: { style, where }, title: { y, at, time: 3 } });
            const s = spot(r, where)!;
            expect(s, `${where} ${y} ${style} ${id}`).toBeDefined();
            for (let t = Math.max(at, s.from); t < Math.min(at + 3, s.to, r.l.end); t += 0.05) {
              const p = place(r, s, t);
              expect(p.top > y + 0.045 || p.low < y - 0.045, `${where} ${y} ${style} ${id} at ${t.toFixed(2)}`).toBe(true);
            }
          }
  });
  it("moved where it can't meet the name, nothing is laid out again", () => {
    const r = reel({});
    const scene = (y: number, at: number) => stepsScene(r.clips[0], [...r.clips, title(r.clips[0], { y, at, time: 2 })], REEL);
    expect(scene(0.3, 7)).toBe(scene(0.6, 7));
    expect(scene(0.301, 0)).toBe(scene(0.302, 0));
    expect(scene(0.3, 0)).not.toBe(scene(0.6, 0));
    const way = reel({ sign: { way: true } });
    expect(stepsScene(way.clips[0], [...way.clips, title(way.clips[0], { y: 0.3, at: 7, time: 2 })], REEL)).not.toBe(stepsScene(way.clips[0], way.clips, REEL));
  });
});

describe("A name on the wall and the user's own mark", () => {
  afterEach(() => setSteps3D(null));
  const surface = (w: number, h: number): Surface => {
    const canvas = createCanvas(w, h);
    return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
  };
  const [W, H] = [135, 240];
  const mark = { text: "@your_name", corner: true, endCard: true, position: "tl" as const };
  const draw = (clips: Clip[], t: number, watermark: typeof mark | undefined) => {
    const s = surface(W, H);
    renderFrame(s, { tracks: defaultTracks(), clips, settings: { aspectRatio: "9:16", fps: 30, background: "#000000", safeZones: false, watermark } } as unknown as Project, t, { pool: new SurfacePool(surface, W, H), factory: surface, assets: {}, quality: "export", getFrame: () => null });
    return s;
  };
  const bytes = (s: Surface) => Buffer.from(s.ctx.getImageData(0, 0, W, H).data.buffer).toString("base64");
  it("the end card is left out, and the corner waits while the name shows", () => {
    setSteps3D({ draw: () => createCanvas(4, 4) as unknown as CanvasImageSource });
    const r = reel({});
    const s = spot(r, "start")!;
    for (const t of [0, s.to / 2, 14, 14.9]) expect(bytes(draw(r.clips, t, mark)), `at ${t}`).toBe(bytes(draw(r.clips, t, undefined)));
    const between = s.to + 1.5;
    expect(signShown(s, between)).toBe(0);
    const plain = draw(r.clips, between, undefined);
    expect(bytes(draw(r.clips, between, mark))).not.toBe(bytes(plain));
    // A name at the start alone: the end card comes as ever.
    const start = reel({ sign: { where: "start" } });
    expect(bytes(draw(start.clips, 14.8, mark))).not.toBe(bytes(draw(start.clips, 14.8, undefined)));
  });
  it("without a 3D name, or drawn flat, both are as they were", () => {
    for (const solid of [true, false]) {
      setSteps3D(solid ? { draw: () => createCanvas(4, 4) as unknown as CanvasImageSource } : null);
      const { clips } = reel({ sign: { on: !solid } });
      for (const t of [0, 1, 7, 13.7, 14.9]) {
        const old = draw(clips, t, undefined);
        drawWatermark(old.ctx, mark, t, 15, W, H);
        expect(bytes(draw(clips, t, mark)), `${solid} ${t}`).toBe(bytes(old));
      }
    }
  });
});

describe("3D objects on the wall", () => {
  it("come back after a look with the smooth wall, unless they were switched off", () => {
    const steps = STEP_LOOKS.filter((l) => l.id !== "toys");
    const smooth = steps.find((l) => l.look.wall === "smooth")!.id;
    const other = steps.find((l) => l.look.wall !== "smooth" && l.look.wall !== "sky")!.id;
    const look: BeatStepsLook = { ...newSteps().look, style: "3d", art: { ...newArt("objects"), objects: ["crown"] } };
    for (const id of [smooth, "toys"]) {
      const there = withPreset(look, id);
      expect(there.art, id).toMatchObject({ on: false, set: "objects" });
      expect(withPreset(there, other).art, id).toMatchObject({ on: true, set: "objects", objects: ["crown"] });
    }
    const off = { ...look, wall: "plain" as const, ...bare(look) };
    const quiet = STEP_LOOKS.find((l) => l.look.wall !== "smooth" && !l.look.art)!.id;
    expect(withPreset(off, quiet).art).toMatchObject({ on: false });
  });
});
