import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { SurfacePool, type Surface, type SurfaceFactory } from "@/lib/engine/canvas";
import { renderFrame, type FrameSource, type RenderEnv } from "@/lib/engine/compositor";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { applySpeedEdit, framePair, smoothOn } from "@/lib/engine/speed";
import type { Asset, Clip } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

export const nodeFactory: SurfaceFactory = (w, h) => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
};

export function solid(color: string, w = 32, h = 32) {
  const s = nodeFactory(w, h);
  s.ctx.fillStyle = color;
  s.ctx.fillRect(0, 0, w, h);
  return s;
}

export function pixel(s: Surface, x: number, y: number): [number, number, number, number] {
  const d = s.ctx.getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

export function envWith(assets: Record<string, Asset>, getFrame: RenderEnv["getFrame"], W = 32, H = 32): RenderEnv {
  return { pool: new SurfacePool(nodeFactory, W, H), factory: nodeFactory, assets, quality: "export", getFrame };
}

const videoAsset = (id = "v"): Asset => ({
  id,
  kind: "video",
  name: "v.mp4",
  mime: "video/mp4",
  ext: "mp4",
  size: 1,
  createdAt: "",
  folder: null,
  order: 0,
  status: "ready",
  width: 32,
  height: 32,
  duration: 10,
  fps: 30,
  files: { original: "v.mp4" },
});

const photoAsset = (id = "p"): Asset => ({ ...videoAsset(id), kind: "image", name: "p.jpg", mime: "image/jpeg", ext: "jpg", duration: undefined, fps: undefined, files: { original: "p.jpg" } });

/** A mask with the "person" on the left half. */
function leftHalfMask(w = 64, h = 64) {
  const m = nodeFactory(w, h);
  m.ctx.fillStyle = "#ffffff";
  m.ctx.fillRect(0, 0, w / 2, h);
  return m;
}

function cutoutScene(cutout: Clip["cutout"], extra: Clip[] = [], withMask = true) {
  const { project } = fakeProject({});
  const photo = makeClip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 3, assetId: "p" });
  photo.cutout = cutout;
  const p = { tracks: project.tracks, clips: [photo, ...extra], settings: { ...project.settings, aspectRatio: "1:1" as const, background: "#000000" } };
  const red = solid("#ff0000", 64, 64);
  const mask = leftHalfMask();
  const env = envWith({ p: photoAsset() }, () => ({ image: red.canvas as CanvasImageSource, width: 64, height: 64 }), 64, 64);
  if (withMask) env.getMask = () => mask.canvas as CanvasImageSource;
  const target = nodeFactory(64, 64);
  renderFrame(target, p, 1, env);
  return target;
}

describe("person cut-out", () => {
  it("colour background: the person stays, the rest becomes the colour", () => {
    const out = cutoutScene({ bg: "color", amount: 1, color: "#0000ff" });
    expect(pixel(out, 12, 32).slice(0, 3)).toEqual([255, 0, 0]);
    const right = pixel(out, 52, 32);
    expect(right[2]).toBeGreaterThan(240);
    expect(right[0]).toBeLessThan(15);
  });

  it("remove: what's below shows through (the black background)", () => {
    const out = cutoutScene({ bg: "remove", amount: 1, color: "#000" });
    expect(pixel(out, 12, 32).slice(0, 3)).toEqual([255, 0, 0]);
    expect(pixel(out, 52, 32).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it("black-and-white background keeps the person in colour", () => {
    const out = cutoutScene({ bg: "bw", amount: 0, color: "#000" });
    expect(pixel(out, 12, 32).slice(0, 3)).toEqual([255, 0, 0]);
    const [r, g, b] = pixel(out, 52, 32);
    expect(Math.abs(r - g)).toBeLessThan(6);
    expect(Math.abs(g - b)).toBeLessThan(6);
  });

  it("a glow appears just outside the person", () => {
    const out = cutoutScene({ bg: "remove", amount: 1, color: "#000", outline: "#00ff00" });
    expect(pixel(out, 34, 32)[1]).toBeGreaterThan(60);
    expect(pixel(out, 62, 32)[1]).toBeLessThan(30);
  });

  it("without the person finder the picture is unchanged", () => {
    const out = cutoutScene({ bg: "color", amount: 1, color: "#0000ff" }, [], false);
    expect(pixel(out, 52, 32).slice(0, 3)).toEqual([255, 0, 0]);
  });

  it("text behind the person: the person covers the text, the text shows beside them", () => {
    const text = makeClip({ trackId: TRACK_IDS.text, type: "text", start: 0, duration: 3, text: { content: "MMMMMMMM", font: "Inter", size: 0.3, color: "#00ff00", weight: 900, align: "center", animation: "none", background: "#00ff00", shadow: false, uppercase: false, letterSpacing: 0, behind: true } });
    const out = cutoutScene(null, [text]);
    expect(pixel(out, 20, 32).slice(0, 3)).toEqual([255, 0, 0]);
    expect(pixel(out, 44, 32)[1]).toBeGreaterThan(200);
    // the same text in front covers both halves
    const front = cutoutScene(null, [{ ...text, text: { ...text.text!, behind: false } }]);
    expect(pixel(front, 20, 32)[1]).toBeGreaterThan(200);
  });

  it("confidence to mask: low is clear, high is solid, edges are soft", async () => {
    const { maskAlpha, projectNeedsMask } = await import("@/lib/engine/cutout");
    expect(maskAlpha(0.1)).toBe(0);
    expect(maskAlpha(0.95)).toBe(255);
    expect(maskAlpha(0.52)).toBeGreaterThan(40);
    expect(maskAlpha(0.52)).toBeLessThan(220);
    expect(projectNeedsMask([{ type: "media", cutout: null }])).toBe(false);
    expect(projectNeedsMask([{ type: "media", cutout: { bg: "keep", amount: 1, color: "#000" } }])).toBe(false);
    expect(projectNeedsMask([{ type: "media", cutout: { bg: "blur", amount: 1, color: "#000" } }])).toBe(true);
    expect(projectNeedsMask([{ type: "text", text: { behind: true } as never }])).toBe(true);
  });
});

describe("auto captions", () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end });

  it("groups words into short lines at pauses, sentence ends and length", async () => {
    const { groupCaptions } = await import("@/lib/engine/captions");
    const lines = groupCaptions([
      w(" Hey", 0.5, 0.7),
      w("guys", 0.75, 1.0),
      w("welcome", 1.05, 1.4),
      w("back.", 1.45, 1.8),
      w("Today", 1.9, 2.1),
      w("we", 2.15, 2.25),
      w("are", 2.3, 2.4),
      w("making", 2.45, 2.7),
      w("something", 2.75, 3.1),
      w("[Music]", 3.2, 5),
      w("new", 4.5, 4.8),
    ]);
    expect(lines.map((l) => l.text)).toEqual(["Hey guys welcome back.", "Today we are making", "something", "new"]);
    expect(lines[0].start).toBe(0.5);
    expect(lines[0].words).toHaveLength(4);
    expect(lines[0].words[1]).toEqual({ s: 0.25, e: 0.5 });
    for (let i = 0; i < lines.length - 1; i++) expect(lines[i].end).toBeLessThanOrEqual(lines[i + 1].start);
  });

  it("phrase times are shared by their words; the current word is the last one started", async () => {
    const { currentWord, spreadWords } = await import("@/lib/engine/captions");
    const ws = spreadWords([{ text: "one two three", start: 1, end: 2.4 }]);
    expect(ws.map((x) => x.text)).toEqual(["one", "two", "three"]);
    expect(ws[0].start).toBe(1);
    expect(ws[2].end).toBeCloseTo(2.4, 2);
    const words = [{ s: 0, e: 0.3 }, { s: 0.35, e: 0.6 }, { s: 0.7, e: 1 }];
    expect(currentWord(words, 0.1)).toBe(0);
    expect(currentWord(words, 0.65)).toBe(1);
    expect(currentWord(words, 2)).toBe(2);
    expect(currentWord(words, -0.1)).toBe(-1);
  });

  it("the word being said is drawn in the highlight colour", () => {
    const { project } = fakeProject({});
    const spec = { content: "AAA BBB", font: "Inter", size: 0.12, color: "#ffffff", weight: 900, align: "center" as const, animation: "none" as const, animationOut: "none" as const, shadow: false, uppercase: false, letterSpacing: 0, background: null, highlight: "#ff0000", words: [{ s: 0, e: 0.5 }, { s: 0.5, e: 1 }] };
    const clip = makeClip({ trackId: TRACK_IDS.text, type: "text", start: 0, duration: 1, text: spec });
    const p = { tracks: project.tracks, clips: [clip], settings: { ...project.settings, aspectRatio: "1:1" as const, background: "#000000" } };
    const env = envWith({}, () => null, 128, 128);
    const redIn = (s: Surface, x0: number, x1: number) => {
      let n = 0;
      for (let x = x0; x < x1; x++) for (let y = 50; y < 78; y++) {
        const [r, g] = pixel(s, x, y);
        if (r > 200 && g < 80) n++;
      }
      return n;
    };
    const early = nodeFactory(128, 128);
    renderFrame(early, p, 0.2, env);
    const late = nodeFactory(128, 128);
    renderFrame(late, p, 0.7, env);
    // first word (left half) red early, second word (right half) red later
    expect(redIn(early, 0, 64)).toBeGreaterThan(20);
    expect(redIn(early, 64, 128)).toBeLessThan(5);
    expect(redIn(late, 64, 128)).toBeGreaterThan(20);
    expect(redIn(late, 0, 64)).toBeLessThan(5);
  });
});

describe("green screen and stickers", () => {
  it("the screen colour becomes see-through on the overlay; the person stays", () => {
    const { project } = fakeProject({});
    const below = makeClip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 3, assetId: "bg" });
    const over = makeClip({ trackId: TRACK_IDS.overlay, type: "media", start: 0, duration: 3, assetId: "gs" });
    over.chroma = { color: "#00b140", amount: 0.4, soft: 0.3 };
    const p = { tracks: project.tracks, clips: [below, over], settings: { ...project.settings, aspectRatio: "1:1" as const } };
    const blue = solid("#2040ff", 64, 64);
    // green screen with a skin-coloured "person" in the left half, slightly uneven green (light falloff)
    const gs = nodeFactory(64, 64);
    gs.ctx.fillStyle = "#00b140";
    gs.ctx.fillRect(0, 0, 64, 64);
    gs.ctx.fillStyle = "#0a8f35";
    gs.ctx.fillRect(40, 0, 24, 64);
    gs.ctx.fillStyle = "#e0a080";
    gs.ctx.fillRect(0, 0, 28, 64);
    const env = envWith({ bg: photoAsset("bg"), gs: photoAsset("gs") }, (_c, a) => ({ image: (a.id === "bg" ? blue : gs).canvas as CanvasImageSource, width: 64, height: 64 }), 64, 64);
    const target = nodeFactory(64, 64);
    renderFrame(target, p, 1, env);
    const person = pixel(target, 10, 32);
    expect(person[0]).toBeGreaterThan(200);
    for (const x of [34, 54]) {
      const [r, g, b] = pixel(target, x, 32);
      expect(b, `x=${x}`).toBeGreaterThan(220);
      expect(g).toBeLessThan(90);
      expect(r).toBeLessThan(60);
    }
    // off: the green stays
    const plain = nodeFactory(64, 64);
    renderFrame(plain, { ...p, clips: [below, { ...over, chroma: null }] }, 1, env);
    expect(pixel(plain, 34, 32)[1]).toBeGreaterThan(150);
  });

  it("stickers are text clips with emoji or badges", async () => {
    const { STICKERS } = await import("@/lib/engine/stickers");
    expect(STICKERS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length);
    for (const s of STICKERS) {
      expect(s.spec.content).toBeTruthy();
      expect(s.duration).toBeGreaterThan(1);
    }
  });
});

describe("motion tracking", () => {
  const rnd = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  it("the shared matrix places pictures exactly as the old step-by-step canvas calls did", async () => {
    const { placeMatrix } = await import("@/lib/engine/tracking");
    const R = rnd(7);
    for (let k = 0; k < 40; k++) {
      const tr = { x: R() - 0.5, y: R() - 0.5, scaleX: 0.5 + R() * 2, scaleY: 0.5 + R() * 2, rotation: k % 3 ? (R() - 0.5) * 60 : 0, rotateY: k % 4 ? (R() - 0.5) * 80 : 0, opacity: 1, blur: 0 };
      const fitMode = (["cover", "contain", "blur"] as const)[k % 3];
      const [W, H, sw, sh] = [1080, 1920, 400 + R() * 3000, 400 + R() * 3000];
      const c = createCanvas(4, 4).getContext("2d");
      // the old code
      const rad = (d: number) => (d * Math.PI) / 180;
      const fit = fitMode === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
      let rotCover = 1;
      if (fitMode === "cover" && Math.abs(tr.rotation) > 0.01) {
        const a = Math.abs(rad(tr.rotation)) % Math.PI;
        rotCover = Math.min(Math.abs(Math.cos(a)) + (Math.max(W, H) / Math.min(W, H)) * Math.abs(Math.sin(a)), 2.5);
      }
      c.translate(W / 2 + tr.x * W, H / 2 + tr.y * H);
      if (tr.rotation) c.rotate(rad(tr.rotation));
      if (tr.rotateY) {
        const r = rad(tr.rotateY);
        const cs = Math.cos(r);
        c.transform(1, Math.sin(r) * 0.12, 0, 1, 0, 0);
        c.scale(Math.abs(cs) < 0.02 ? 0.02 * Math.sign(cs || 1) : cs, 1);
      }
      c.scale(tr.scaleX * fit * rotCover, tr.scaleY * fit * rotCover);
      const old = c.getTransform();
      const { m, fit: f2 } = placeMatrix(fitMode, tr, W, H, sw, sh);
      expect(f2).toBeCloseTo(fit, 9);
      for (const [a, b] of [[old.a, m[0]], [old.b, m[1]], [old.c, m[2]], [old.d, m[3]], [old.e, m[4]], [old.f, m[5]]]) expect(Math.abs(a - b)).toBeLessThan(1e-3 * Math.max(1, Math.abs(a)));
    }
  });

  it("frame and source points convert both ways", async () => {
    const { frameToSource, sourceToFrame } = await import("@/lib/engine/tracking");
    const tr = { x: 0.1, y: -0.05, scaleX: 1.3, scaleY: 1.3, rotation: 8, rotateY: 0, opacity: 1, blur: 0 };
    const s = frameToSource("cover", tr, 1080, 1920, 1920, 1080, 0.3, 0.6)!;
    const back = sourceToFrame("cover", tr, 1080, 1920, 1920, 1080, s.u, s.v);
    expect(back.x + 0.5).toBeCloseTo(0.3, 6);
    expect(back.y + 0.5).toBeCloseTo(0.6, 6);
  });

  it("follows a textured square moving across noisy frames", async () => {
    const { trackPoint } = await import("@/lib/engine/tracking");
    const w = 160;
    const h = 120;
    const R = rnd(3);
    const bg = Float32Array.from({ length: w * h }, () => R() * 0.25);
    const tex = Float32Array.from({ length: 16 * 16 }, () => 0.5 + R() * 0.5);
    const truth = Array.from({ length: 40 }, (_, i) => ({ x: 30 + i * 2.2, y: 40 + Math.sin(i / 6) * 18 }));
    const frames = truth.map((p) => {
      const f = bg.map((v) => v + (R() - 0.5) * 0.04);
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) f[(Math.round(p.y) - 8 + j) * w + Math.round(p.x) - 8 + i] = tex[j * 16 + i];
      return f;
    });
    const path = trackPoint(frames, w, h, truth[0]);
    expect(path).toHaveLength(40);
    for (let i = 0; i < 40; i++) {
      expect(Math.abs(path[i].x - Math.round(truth[i].x))).toBeLessThan(1.6);
      expect(Math.abs(path[i].y - Math.round(truth[i].y))).toBeLessThan(1.6);
    }
    expect(path.slice(1).every((p) => p.c > 0.6)).toBe(true);
  });

  it("keeps the thing after a sudden jump, not a faint lookalike nearby", async () => {
    // A real phone check: a ball sat still, then jumped 12 px in one step; the tracker used to
    // grab a faint tile behind it that had the same shape.
    const { trackPoint } = await import("@/lib/engine/tracking");
    const w = 99;
    const h = 176;
    const ball = (f: Float32Array, cx: number, cy: number, lo: number, hi: number) => {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d < 3.4) f[y * w + x] = lo;
          else if (d < 9.6) f[y * w + x] = hi;
        }
    };
    const truth = Array.from({ length: 28 }, (_, k) => (k < 13 ? { x: 25, y: 70 } : { x: 37 + (k - 13), y: 76.5 + (k - 13) * 0.45 }));
    const frames = truth.map((p) => {
      const f = new Float32Array(w * h).fill(0.27);
      ball(f, 27, 62, 0.25, 0.33); // the faint lookalike, inside the old search area
      ball(f, p.x, p.y, 0.43, 1);
      return f;
    });
    const path = trackPoint(frames, w, h, truth[0]);
    for (let i = 0; i < truth.length; i++) {
      expect(Math.abs(path[i].x - truth[i].x), `frame ${i}`).toBeLessThan(2);
      expect(Math.abs(path[i].y - truth[i].y), `frame ${i}`).toBeLessThan(2);
    }
  });

  it("holds still when the thing disappears, and the path becomes few keyframes", async () => {
    const { followKeys, trackPoint } = await import("@/lib/engine/tracking");
    const w = 80;
    const h = 80;
    const R = rnd(11);
    const tex = Float32Array.from({ length: 100 }, () => R());
    const frames = Array.from({ length: 10 }, (_, k) => {
      const f = new Float32Array(w * h);
      if (k < 5) for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) f[(35 + j) * w + 30 + k + i] = tex[j * 10 + i];
      return f;
    });
    const path = trackPoint(frames, w, h, { x: 35, y: 40 });
    expect(path[9].c).toBeLessThan(0.45);
    expect(Math.abs(path[9].x - path[5].x)).toBeLessThan(2);
    const line = Array.from({ length: 31 }, (_, i) => ({ t: i / 15, x: -0.2 + i * 0.01, y: 0.1 }));
    const keys = followKeys(line, { x: 0, y: -0.1 });
    expect(keys.x.length).toBeLessThanOrEqual(3);
    expect(keys.x[0].v).toBeCloseTo(-0.2, 4);
    expect(keys.y[0].v).toBeCloseTo(0, 4);
    expect(keys.x[keys.x.length - 1].t).toBeCloseTo(2, 4);
  });
});

describe("smooth slow motion", () => {
  it("finds the two real frames around a time and how much of the second to show", () => {
    const p = framePair(1 / 30 + 0.25 / 30, 30);
    expect(p.a).toBeCloseTo(1.5 / 30, 6);
    expect(p.b).toBeCloseTo(2.5 / 30, 6);
    expect(p.w).toBeCloseTo(0.25, 3);
    // exactly on a frame: nothing blended
    expect(framePair(2 / 30, 30).w).toBeLessThan(0.002);
    // never past the end of the video
    const end = framePair(9.99, 30, 10);
    expect(end.a).toBeLessThanOrEqual(9.96 + 1e-9);
    expect(end.b).toBeLessThanOrEqual(9.96 + 1e-9);
    // unknown frame rate: 30
    expect(framePair(0.5, undefined).a).toBeCloseTo(15.5 / 30, 6);
  });

  it("is on for one-tap speed edits, off for hand-made speeds, and follows the switch", () => {
    const base = makeClip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 3, assetId: "v" });
    expect(smoothOn(base)).toBe(false);
    const slow = applySpeedEdit(base, "slowmo", 10);
    expect(smoothOn(slow)).toBe(true);
    expect(smoothOn({ ...slow, smoothSlow: false })).toBe(false);
    expect(smoothOn({ ...base, keyframes: { speed: [{ id: "k", t: 0, v: 0.5, easing: "linear" }] }, smoothSlow: true })).toBe(true);
    expect(smoothOn(applySpeedEdit(slow, "none", 10))).toBe(false);
  });

  it("the compositor blends the next frame in by its weight", () => {
    const { project } = fakeProject({});
    const asset = videoAsset();
    const clip: Clip = makeClip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 2, assetId: "v" });
    const p = { tracks: project.tracks, clips: [clip], settings: { ...project.settings, aspectRatio: "1:1" as const } };
    const red = solid("#ff0000");
    const blue = solid("#0000ff");
    const frame = (w: number): FrameSource => ({ image: red.canvas as CanvasImageSource, width: 32, height: 32, next: w ? { image: blue.canvas as CanvasImageSource, w } : null });
    for (const [w, want] of [[0, [255, 0]], [0.5, [128, 127]], [1, [0, 255]]] as const) {
      const target = nodeFactory(32, 32);
      renderFrame(target, p, 0.5, envWith({ v: asset }, () => frame(w)));
      const [r, , b] = pixel(target, 16, 16);
      expect(Math.abs(r - want[0])).toBeLessThanOrEqual(3);
      expect(Math.abs(b - want[1])).toBeLessThanOrEqual(3);
    }
  });
});
