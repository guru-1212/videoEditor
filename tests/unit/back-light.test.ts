import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { BACK_LOOKS, backAt, newBacklight, placedBack, swell, warmth, warmthOf } from "@/lib/engine/back-light";
import { addGlowLayer, FLASH_GAP, glowClips, glowScene, glowSong, LEVEL_HOP, newGlow } from "@/lib/engine/beat-glow";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { personPlace, renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { generateReel } from "@/lib/engine/generator";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import { refineMask } from "@/lib/engine/cutout";
import { transformAt } from "@/lib/engine/keyframes";
import { SUBJECTS_VERSION } from "@/lib/engine/shot-look";
import { sourceToFrame } from "@/lib/engine/tracking";
import type { Asset, BacklightLook, BeatGlowLook, BeatGlowSong, Project } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

const [W, H] = [180, 320];
const surface = (width: number, height: number): Surface => {
  const canvas = createCanvas(width, height) as never;
  return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
};
const BODY = [60, 110, 60, 210] as const;
const picture = surface(W, H);
picture.ctx.fillStyle = "#a0a0a0";
picture.ctx.fillRect(0, 0, W, H);
picture.ctx.fillStyle = "#c09070";
picture.ctx.fillRect(...BODY);
const person = surface(W, H);
person.ctx.fillStyle = "#fff";
person.ctx.fillRect(...BODY);
const asset = { id: "a", kind: "image", name: "a", status: "ready", width: W, height: H, files: { original: "" } } as unknown as Asset;

const SONG: BeatGlowSong = { assetId: "s", from: 0, hits: [1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6].map((t, i) => ({ t, p: i % 4 ? 0.5 : 1, ...(i % 2 && { clap: true }) })), drop: null };
function reel(look: Partial<BeatGlowLook> = {}, back: Partial<BacklightLook> = {}, song = SONG): Project {
  const p = createProject("p", "t");
  p.clips = [makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: "a", start: 0, duration: 8 }), makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: "s", start: 0, duration: 8 })];
  p.clips = addGlowLayer(p, newBacklight(look, back), null).clips;
  p.clips.at(-1)!.fx!.glow!.song = song;
  return p;
}
const state = (p: Project, t: number) => backAt(glowScene(p.clips.at(-1)!, p.clips), p.clips.at(-1)!.fx!.glow!, t);
function draw(p: Project, t: number, mask = true) {
  const target = surface(W, H);
  const env: RenderEnv = { pool: new SurfacePool(surface, W, H), factory: surface, assets: { a: asset }, quality: "preview", getFrame: () => ({ image: picture.canvas, width: W, height: H }), ...(mask && { getMask: () => person.canvas }) };
  renderFrame(target, p, t, env);
  const d = target.ctx.getImageData(0, 0, W, H).data;
  return (x: number, y: number, w = 6, h = 6) => {
    const s = [0, 0, 0];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let k = 0; k < 3; k++) s[k] += d[(j * W + i) * 4 + k];
    return s.map((v) => v / (w * h));
  };
}
const sum = (c: number[]) => c.reduce((a, b) => a + b);

describe("Backlight: when it shines", () => {
  it("is brightest exactly on the beat, begins just before it and never jumps", () => {
    for (const smooth of [0, 0.5, 1]) {
      const at = Array.from({ length: 400 }, (_, i) => (i - 200) / 1000);
      const v = at.map((t) => swell(t, smooth));
      expect(at[v.indexOf(Math.max(...v))]).toBe(0);
      expect(v[0]).toBe(0);
      for (let i = 1; i < v.length; i++) expect(Math.abs(v[i] - v[i - 1])).toBeLessThan(0.06);
    }
  });

  it("follows every beat, only the kick, or only strong beats", () => {
    const lit = (on: BacklightLook["on"]) => [1, 1.5, 2].map((t) => state(reel({}, { on, smooth: 0 }), t).beat > 0.5);
    expect(lit("all")).toEqual([true, true, true]);
    expect(lit("kick")).toEqual([true, false, true]);
    expect(lit("strong")).toEqual([true, false, false]);
  });

  it("gets darker in quiet parts, and black in silence", () => {
    const level = Array.from({ length: 8 / LEVEL_HOP }, (_, i) => (i * LEVEL_HOP < 3.8 ? 1 : 0));
    const p = reel({}, { rest: 0.4 }, { ...SONG, level });
    expect(state(p, 1).light).toBeGreaterThan(0.8);
    expect(state(p, 5).light).toBeLessThan(state(p, 1).light * 0.6);
    expect(state(p, 7.8).light).toBeLessThan(0.02);
    expect(state(reel({}, { rest: 0.4, quiet: false }, { ...SONG, level }), 7.8).light).toBeGreaterThan(0.35);
  });

  it("dark before the big moment, and never more than three bright flashes a second", () => {
    const p = reel({}, {}, { ...SONG, drop: { from: 4, to: 8 } });
    expect(state(p, 3.85).light).toBeLessThan(0.1);
    expect(state(p, 4.02).light).toBeGreaterThan(0.8);
    const fast = reel({}, { smooth: 0 }, { ...SONG, hits: Array.from({ length: 60 }, (_, i) => ({ t: 1 + i * 0.1, p: 1 })) });
    const bright = glowScene(fast.clips.at(-1)!, fast.clips).hits.filter((h) => h.p > 0.3).map((h) => h.t);
    for (let i = 1; i < bright.length; i++) expect(bright[i] - bright[i - 1]).toBeGreaterThanOrEqual(FLASH_GAP - 2e-3);
  });

  it("the song's loudness is kept with its beats", () => {
    const song = glowSong(fakeProject({}).project);
    expect(Math.max(...song.level!)).toBeLessThanOrEqual(1);
    expect(song.level!.length).toBeGreaterThan(10);
  });
});

describe("Backlight: the picture", () => {
  it("the room is gone: black corners, a warm light behind the person", () => {
    const at = draw(reel(), 1);
    for (const [x, y] of [[0, 0], [174, 0], [0, 314], [174, 314]]) expect(sum(at(x, y))).toBeLessThan(3);
    const [r, g, b] = at(44, 128);
    expect(r).toBeGreaterThan(60);
    expect(r).toBeGreaterThan(g * 1.2);
    expect(g).toBeGreaterThan(b);
  });

  it("the person comes out of the dark on the beat, and is black without light", () => {
    const p = reel({}, { rest: 0 });
    expect(sum(draw(p, 1)(84, 150))).toBeGreaterThan(sum(draw(p, 0.5)(84, 150)) + 60);
    expect(sum(draw(p, 0.5)(84, 150))).toBeLessThan(4);
  });

  it("a silhouette has a bright edge and a dark middle", () => {
    const at = draw(reel({}, { see: 0, rays: 0 }), 1);
    expect(sum(at(84, 170))).toBeLessThan(25);
    expect(sum(at(60, 140, 2, 6))).toBeGreaterThan(sum(at(84, 140)) + 40);
  });

  it("the shadow darkens the air beside the light's path", () => {
    // The light hangs above the head: the space beside the legs is behind the body, seen from it.
    const beside = (rays: number) => sum(draw(reel({ y: -0.1 }, { rays, smoke: 0, dust: 0 }), 1)(46, 175, 8, 8));
    expect(beside(1)).toBeLessThan(beside(0) * 0.8);
  });

  it("nobody in it, or not cut out: the picture itself shows in the light, black around it", () => {
    for (const at of [draw(reel(), 1, false), draw(reel({}, { cut: false }), 1)]) {
      expect(sum(at(84, 128))).toBeGreaterThan(120);
      expect(sum(at(30, 128))).toBeGreaterThan(30);
      expect(sum(at(0, 0))).toBeLessThan(12);
    }
  });

  it("every ready look draws light, and black corners", () => {
    for (const { id, look } of BACK_LOOKS) {
      const p = reel();
      Object.assign(p.clips.at(-1)!.fx!.glow!, placedBack(look));
      const at = draw(p, 1);
      expect(sum(at(40, 128)), id).toBeGreaterThan(40);
      expect(sum(at(0, 314)), id).toBeLessThan(16);
    }
  });
});

describe("Backlight: the reel", () => {
  it("warmth goes to colours and back", () => {
    for (const k of [0, 0.25, 0.5, 0.77, 1]) expect(warmthOf(newBacklight({ color: warmth(k).color }, { edge: warmth(k).edge }))).toBeCloseTo(k, 1);
    expect(warmthOf(newBacklight({ color: "#8cc0ff" }))).toBeNull();
  });

  it("changing between Beat Glow and Backlight keeps one layer", () => {
    const p = reel();
    const neon = { ...p, clips: addGlowLayer(p, newGlow(), null).clips };
    expect(glowClips(neon.clips)).toHaveLength(1);
    expect(glowClips(neon.clips)[0].fx!.glow!.back).toBeUndefined();
    expect(glowClips(addGlowLayer(neon, newBacklight(), null).clips)[0].fx!.glow!.back).toBeDefined();
  });

  it("photos share the length asked for; Simple reels are as before", () => {
    const base = fakeProject({}).project;
    const photos = [1, 2].map((i) => ({ ...asset, id: `p${i}` }));
    const assets = Object.fromEntries(photos.map((a) => [a.id, a]));
    const p: Project = { ...base, clips: [], generation: null, media: photos.map((a) => ({ ...base.media[0], assetId: a.id })), style: { ...base.style, presetId: "simple", reelLength: 12, glow: newBacklight() } };
    const lengths = (x: Project) => generateReel(x, assets, { styleId: "simple", seed: "a", mode: "full" }).clips.filter((c) => c.trackId === TRACK_IDS.main).map((c) => c.duration);
    expect(lengths(p)).toEqual([6, 6]);
    expect(lengths({ ...p, style: { ...p.style, glow: null } })).toEqual([3, 3]);
  });

  it("a wide video comes close enough to fill the reel with the person, who stands in the middle uncut", () => {
    const base = fakeProject({}).project;
    const wide = { ...asset, id: "w", kind: "video", width: 1280, height: 720, duration: 8, subjects: { v: SUBJECTS_VERSION, samples: [0, 2, 4, 6].map((t) => ({ t, box: [0.2, 0.1, 0.5, 1], conf: 1, parts: 1 })) } } as unknown as Asset;
    const p: Project = { ...base, clips: [], generation: null, media: [{ ...base.media[0], assetId: "w" }], style: { ...base.style, presetId: "simple", glow: newBacklight() } };
    const res = generateReel(p, { w: wide }, { styleId: "simple", seed: "a", mode: "full" });
    const clip = res.clips.find((c) => c.trackId === TRACK_IDS.main)!;
    expect(clip.fit).toBe("cover");
    const side = (u: number) => sourceToFrame(clip.fit, transformAt(clip, 0), 1080, 1920, 1280, 720, u, 0.5).x;
    expect(side(0.2)).toBeGreaterThan(-0.5);
    expect(side(0.5)).toBeLessThan(0.5);
    expect(side(0.5) - side(0.2)).toBeGreaterThan(0.55);
    expect(personPlace(res, 2, { assets: { w: wide } }, 1080, 1920).x).toBeCloseTo(0.5, 2);
  });

  it("the light goes along with someone who walks", () => {
    const video = { ...asset, kind: "video", duration: 8, subjects: { v: SUBJECTS_VERSION, samples: [0, 1, 2, 3, 4, 5, 6, 7].map((t) => ({ t, box: [0.05 + t * 0.08, 0.2, 0.35 + t * 0.08, 1], conf: 1, parts: 1 })) } } as unknown as Asset;
    const x = (t: number, follow: boolean) => personPlace(reel(), t, { assets: { a: video } }, W, H, follow).x;
    expect(x(6, true)).toBeGreaterThan(x(1, true) + 0.25);
    expect(x(6, false)).toBe(x(1, false));
  });
});

describe("a fine outline from a rough one", () => {
  const [w, h, k] = [100, 60, 4];
  /** Bright from a slanted line on; the finder saw that line in steps of 5 pixels, up to 3 pixels off. */
  const edge = (y: number) => 40 + y * 0.35;
  const make = (side: number, line: (y: number) => number, lo: number, hi: number) => {
    const out = new Float32Array(w * side * h * side);
    for (let y = 0; y < h * side; y++) for (let x = 0; x < w * side; x++) out[y * w * side + x] = x / side >= line(y / side) ? hi : lo;
    return out;
  };
  const rough = make(1, (y) => Math.round(edge(y) / 5) * 5, 0, 1);
  const alphaAt = (m: Uint8ClampedArray, x: number, y: number) => m[(Math.round(y * k) * w * k + Math.round(x * k)) * 4 + 3];

  it("follows the edge in the picture", () => {
    const m = refineMask(rough, make(1, edge, 0.2, 0.8), w, h, make(k, edge, 0.2, 0.8), w * k, h * k);
    let wrong = 0;
    for (let y = 5; y < h - 5; y++) {
      if (alphaAt(m, edge(y) - 1, y) > 110) wrong++;
      if (alphaAt(m, edge(y) + 1, y) < 145) wrong++;
      expect(alphaAt(m, 5, y)).toBe(0);
      expect(alphaAt(m, 95, y)).toBe(255);
    }
    expect(wrong).toBeLessThan(10);
  });

  it("is soft, not in steps, where the picture has no edge", () => {
    const flat = (n: number) => new Float32Array(n).fill(0.5);
    const m = refineMask(rough, flat(w * h), w, h, flat(w * k * h * k), w * k, h * k);
    let jump = 0;
    for (let y = 5; y < h - 5; y++) for (let x = 20 * k; x < 80 * k; x++) jump = Math.max(jump, Math.abs(alphaAt(m, x / k, y) - alphaAt(m, (x + 1) / k, y)));
    expect(jump).toBeLessThan(60);
  });
});
