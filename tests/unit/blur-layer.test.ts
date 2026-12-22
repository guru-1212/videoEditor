import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { SurfacePool, type Surface, type SurfaceFactory } from "@/lib/engine/canvas";
import { renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { BEAT_FX_KINDS, FX_KINDS } from "@/lib/engine/labels";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, Clip } from "@/lib/engine/types";
import { startBlur } from "@/lib/editor/commands";
import { fakeProject } from "../fixtures";

const S = 64;
const factory: SurfaceFactory = (w, h) => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
};
const photo = { id: "p", kind: "image", name: "p.jpg", status: "ready", width: S, height: S, files: { original: "p.jpg" } } as unknown as Asset;

/** A photo, red on the left half and blue on the right, with `layers` over it. */
function frameAt(t: number, layers: Clip[]): Surface {
  const pic = factory(S, S);
  pic.ctx.fillStyle = "#ff0000";
  pic.ctx.fillRect(0, 0, S / 2, S);
  pic.ctx.fillStyle = "#0000ff";
  pic.ctx.fillRect(S / 2, 0, S / 2, S);
  const { project } = fakeProject({});
  const main = makeClip({ trackId: TRACK_IDS.main, type: "media", start: 0, duration: 8, assetId: "p" });
  const p = { tracks: project.tracks, clips: [main, ...layers], settings: { ...project.settings, aspectRatio: "1:1" as const, background: "#000000" } };
  const env: RenderEnv = { pool: new SurfacePool(factory, S, S), factory, assets: { p: photo }, quality: "export", getFrame: () => ({ image: pic.canvas as CanvasImageSource, width: S, height: S }) };
  const target = factory(S, S);
  renderFrame(target, p, t, env);
  return target;
}

/** How much blue has bled into the red half just left of the edge (0 = sharp). */
const bleed = (s: Surface) => s.ctx.getImageData(S / 2 - 2, S / 2, 1, 1).data[2];

const blurLayer = (over: Partial<Clip> = {}) => makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: 0, duration: 4, fadeOut: 0.8, fx: { kind: "blur", intensity: 1.5 }, ...over });

describe("Blur layer (Blur the start)", () => {
  it("blurs the picture below it, steadily, for as long as it lasts", () => {
    const early = bleed(frameAt(0.5, [blurLayer()]));
    const later = bleed(frameAt(2.5, [blurLayer()]));
    expect(early).toBeGreaterThan(20);
    expect(Math.abs(early - later)).toBeLessThan(3); // steady, not fading like a blur pulse
  });

  it("clears at its end, and the picture after it is sharp", () => {
    const full = bleed(frameAt(1, [blurLayer()]));
    expect(bleed(frameAt(3.85, [blurLayer()]))).toBeLessThan(full / 2);
    expect(bleed(frameAt(4.5, [blurLayer()]))).toBe(0);
    expect(bleed(frameAt(1, []))).toBe(0);
  });

  it("stops at once when it doesn't clear, and does nothing when off", () => {
    expect(bleed(frameAt(3.9, [blurLayer({ fadeOut: 0 })]))).toBeGreaterThan(20);
    expect(bleed(frameAt(1, [blurLayer({ fx: { kind: "blur", intensity: 1.5, off: true } })]))).toBe(0);
  });

  it("is its own layer, not a beat effect, and is found at the reel's start", () => {
    expect(FX_KINDS.blur.beat).toBe(false);
    expect(BEAT_FX_KINDS).not.toContain("blur");
    const layer = blurLayer();
    expect(startBlur({ clips: [layer] })?.id).toBe(layer.id);
    expect(startBlur({ clips: [blurLayer({ start: 3 })] })).toBeUndefined();
  });
});

describe("Big combo hit (the drop)", () => {
  const combo = makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: 1, duration: 0.6, fx: { kind: "impact", intensity: 1.2, color: "#ffffff" } });
  const px = (s: Surface, x: number) => Array.from(s.ctx.getImageData(x, S / 2, 1, 1).data.slice(0, 3));
  it("flashes white and zooms in at the hit, then clears", () => {
    const before = px(frameAt(0.9, [combo]), 4);
    const hit = px(frameAt(1.02, [combo]), 4);
    const after = px(frameAt(1.8, [combo]), 4);
    expect(before).toEqual([255, 0, 0]);
    // Washed towards white by the flash.
    expect(hit[1]).toBeGreaterThan(120);
    expect(hit[2]).toBeGreaterThan(120);
    expect(after).toEqual(before);
    // Zoomed in: the red/blue edge moves off its place, so a pixel next to it changes colour.
    const nearEdge = px(frameAt(1.3, [combo]), S / 2 + 3);
    expect(nearEdge).not.toEqual(px(frameAt(0.9, [combo]), S / 2 + 3));
  });
  it("is offered as a beat effect", () => {
    expect(FX_KINDS.impact.beat).toBe(true);
    expect(BEAT_FX_KINDS).toContain("impact");
  });
});
