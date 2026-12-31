import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { addGlowLayer, GLOW_LOOKS, newGlow, syncGlow, withGlowLook } from "@/lib/engine/beat-glow";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { personPlace, renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import { SUBJECTS_VERSION } from "@/lib/engine/shot-look";
import type { Asset, BeatGlowLook, Project } from "@/lib/engine/types";

const [W, H] = [180, 320];
const surface = (width: number, height: number): Surface => {
  const canvas = createCanvas(width, height) as never;
  return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
};

/** A grey room with someone (a bright box) in the middle, from the light's height down. */
const BODY = [60, 120, 60, 200] as const;
const picture = surface(W, H);
picture.ctx.fillStyle = "#808080";
picture.ctx.fillRect(0, 0, W, H);
picture.ctx.fillStyle = "#c09070";
picture.ctx.fillRect(...BODY);
const person = surface(W, H);
person.ctx.fillStyle = "#fff";
person.ctx.fillRect(...BODY);

const asset = { id: "a", kind: "image", name: "a", status: "ready", width: W, height: H, files: { original: "" } } as unknown as Asset;

function reel(look: Partial<BeatGlowLook> = {}): Project {
  const p = createProject("p", "t");
  p.clips = [makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: "a", start: 0, duration: 8 }), makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: "s", start: 0, duration: 8 })];
  p.clips = addGlowLayer(p, newGlow(look), null).clips;
  p.clips.at(-1)!.fx!.glow!.song = { assetId: "s", from: 0, hits: [1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6].map((t, i) => ({ t, p: 1, ...(i % 2 && { clap: true }) })), drop: { from: 4, to: 8 } };
  return p;
}
function draw(p: Project, t: number, mask = true, assets = { a: asset }) {
  const target = surface(W, H);
  const env: RenderEnv = {
    pool: new SurfacePool(surface, W, H),
    factory: surface,
    assets,
    quality: "preview",
    getFrame: () => ({ image: picture.canvas, width: W, height: H }),
    ...(mask && { getMask: () => person.canvas }),
  };
  renderFrame(target, p, t, env);
  const d = target.ctx.getImageData(0, 0, W, H).data;
  /** Mean colour of a box. */
  const at = (x: number, y: number, w = 3, h = 3) => {
    const s = [0, 0, 0];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let k = 0; k < 3; k++) s[k] += d[(j * W + i) * 4 + k];
    return s.map((v) => v / (w * h));
  };
  return { at, sum: (...a: Parameters<typeof at>) => at(...a).reduce((x, y) => x + y) };
}
// The usual place of the ring: middle 0.5 / 0.4 of the frame, radius 0.37 of its width.
const [cx, cy, r] = [W / 2, H * 0.4, W * 0.37];

describe("Beat Glow: the picture", () => {
  it("makes the room dark, and the person less", () => {
    const f = draw(reel(), 0.9);
    expect(f.sum(5, 280, 20, 20)).toBeLessThan(0.45 * 3 * 128);
    expect(f.sum(80, 240, 20, 20) / (192 + 144 + 112)).toBeGreaterThan(f.sum(5, 280, 20, 20) / (3 * 128) + 0.15);
  });

  it("lights the ring on the beat, in its colour", () => {
    const top = [Math.round(cx) - 1, Math.round(cy - r) - 1] as const;
    const [before, on] = [draw(reel(), 0.95), draw(reel(), 1.07)];
    expect(on.sum(...top)).toBeGreaterThan(before.sum(...top) * 2);
    const [red, , blue] = on.at(...top);
    expect(blue).toBeGreaterThan(red);
  });

  it("the person stands in front of the ring", () => {
    const low = [Math.round(cx) - 1, Math.round(cy + r) - 1] as const;
    const f = draw(reel(), 1.07);
    const [red, , blue] = f.at(...low);
    expect(red).toBeGreaterThan(blue);
  });

  it("nobody found: the light colours the picture, without a ring stuck on it", () => {
    const f = draw(reel(), 1.07, false);
    const [on, near] = [f.sum(Math.round(cx) - 1, Math.round(cy - r) - 1), f.sum(Math.round(cx) - 1, Math.round(cy - r) - 14)];
    expect(on).toBeLessThan(near * 1.7);
    expect(f.at(20, 60, 10, 10)[2]).toBeGreaterThan(f.at(20, 60, 10, 10)[0]);
  });

  it("dark before the big moment, brightest in it, in its own colour", () => {
    const wall = [10, 60, 20, 60] as const;
    const [normal, pause, big] = [1.07, 3.9, 4.07].map((t) => draw(reel(), t));
    expect(pause.sum(...wall)).toBeLessThan(normal.sum(...wall) * 0.6);
    expect(big.sum(...wall)).toBeGreaterThan(normal.sum(...wall));
    expect(big.at(...wall)[0]).toBeGreaterThan(big.at(...wall)[2]);
  });

  it("every ready look and light draws, and changes the picture", () => {
    for (const l of GLOW_LOOKS) {
      const p = reel(withGlowLook(newGlow(), l.id));
      const wall = [4, 40, W - 8, 100] as const;
      expect(draw(p, 1.07).sum(...wall), l.id).toBeGreaterThan(draw(p, 0.97).sum(...wall));
    }
  });

  it("off, or after its end, the picture is as it was", () => {
    const p = reel();
    p.clips.at(-1)!.fx!.off = true;
    expect(draw(p, 1.07).at(10, 10)[0]).toBeCloseTo(128, 0);
  });
});

describe("Beat Glow: where the light hangs", () => {
  const box = (t: number, top: number): never => ({ t, box: [0.3, top, 0.7, 1], conf: 1, parts: 1 }) as never;
  it("each shot of a video that was cut before has its own place", () => {
    const video = { ...asset, kind: "video", duration: 8, highlights: { hop: 0.5, score: [], motion: [], luma: [], scenes: [4] }, subjects: { v: SUBJECTS_VERSION, samples: [0, 1, 2, 3, 4.2, 5, 6, 7].map((t) => box(t, t < 4 ? 0.1 : 0.4)) } } as unknown as Asset;
    const [a, b, c] = [1, 3.5, 5].map((t) => personPlace(reel(), t, { assets: { a: video } }, W, H).y);
    expect(a).toBe(b);
    expect(c).toBeGreaterThan(a + 0.2);
  });

  it("taken off, making the reel again doesn't bring it back", () => {
    const p = { ...reel(), style: { ...reel().style, glow: newGlow() } };
    expect(syncGlow({ ...p, clips: p.clips.slice(0, 2) }, p).style.glow).toBeNull();
  });
});
