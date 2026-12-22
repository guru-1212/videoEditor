import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { SurfacePool, type Surface, type SurfaceFactory } from "@/lib/engine/canvas";
import { applyClarity, type RenderEnv } from "@/lib/engine/compositor";
import { GYM_LOOK_IDS, LOOK_IDS, LOOKS } from "@/lib/engine/looks";

const S = 200;
const factory: SurfaceFactory = (w, h) => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext("2d"), width: w, height: h } as unknown as Surface;
};
const env = () => ({ pool: new SurfacePool(factory, S, S), factory, assets: {}, quality: "export", getFrame: () => null }) as unknown as RenderEnv;
const grey = (s: Surface, x: number, y = S / 2) => s.ctx.getImageData(x, y, 1, 1).data[0];
const alpha = (s: Surface, x: number, y: number) => s.ctx.getImageData(x, y, 1, 1).data[3];

/** Dark grey on the left half, light grey on the right: one edge down the middle. */
function edge(): Surface {
  const s = factory(S, S);
  s.ctx.fillStyle = "#505050";
  s.ctx.fillRect(0, 0, S / 2, S);
  s.ctx.fillStyle = "#b0b0b0";
  s.ctx.fillRect(S / 2, 0, S / 2, S);
  return s;
}

describe("gym filters: clarity (the HD look)", () => {
  it("sharpens: next to an edge the dark side gets darker and the light side lighter", () => {
    const s = edge();
    applyClarity(s, 1, env(), false);
    expect(grey(s, S / 2 - 1)).toBeLessThan(0x50 - 4);
    expect(grey(s, S / 2)).toBeGreaterThan(0xb0 + 4);
  });

  it("leaves flat areas as they were (no colour shift, only detail)", () => {
    const s = edge();
    applyClarity(s, 1, env(), false);
    expect(Math.abs(grey(s, 20) - 0x50)).toBeLessThanOrEqual(2);
    expect(Math.abs(grey(s, S - 20) - 0xb0)).toBeLessThanOrEqual(2);
  });

  it("more clarity, sharper; none does nothing", () => {
    const strong = edge();
    const soft = edge();
    const off = edge();
    applyClarity(strong, 0.9, env(), false);
    applyClarity(soft, 0.3, env(), false);
    applyClarity(off, 0, env(), false);
    expect(grey(strong, S / 2 - 1)).toBeLessThan(grey(soft, S / 2 - 1));
    expect(grey(off, S / 2 - 1)).toBe(0x50);
  });

  it("keeps see-through parts of a clip see-through", () => {
    const s = factory(S, S);
    s.ctx.fillStyle = "#808080";
    s.ctx.fillRect(0, 0, S / 2, S); // right half empty
    applyClarity(s, 1, env());
    expect(alpha(s, S - 10, S / 2)).toBe(0);
    expect(alpha(s, 10, S / 2)).toBe(255);
  });

  it("six gym filters, each with clarity, listed first after Original", () => {
    expect(GYM_LOOK_IDS).toEqual(["cleanHd", "pump", "gymGritty", "beastMode", "iron", "monoMuscle"]);
    for (const l of GYM_LOOK_IDS) expect(LOOKS[l].clarity).toBeGreaterThan(0);
    expect(LOOK_IDS.slice(0, 7)).toEqual(["none", ...GYM_LOOK_IDS]);
  });
});
