import { describe, expect, it, vi } from "vitest";
import type { Mesh, MeshPhysicalMaterial } from "three";
import { Ball } from "@/lib/client/steps-3d/ball";
import { making, onMade } from "@/lib/client/steps-3d/making";
import type { Frame3 } from "@/lib/engine/beat-steps-3d";
import { newSteps } from "@/lib/engine/beat-steps";
import type { StepsBall } from "@/lib/engine/types";

const painted = vi.hoisted(() => ({ atOnce: 0, slowly: 0 }));
// (Without a browser nothing can be painted.)
vi.mock("@/lib/client/steps-3d/textures", async () => {
  const { Texture } = await import("three");
  const skin = () => ({ map: new Texture(), bump: new Texture() });
  return {
    softDot: () => new Texture(),
    cricketSkin: () => (painted.atOnce++, skin()),
    *cricketWork() {
      for (let i = 0; i < 5; i++) yield;
      painted.slowly++;
      return skin();
    },
  };
});

type Colors = [string, string, string];
const RED: Colors = ["#aa2222", "#ffddaa", "#ffffff"];
function scene() {
  Object.assign(painted, { atOnce: 0, slowly: 0 });
  const ball = new Ball();
  const warm = { free: null as (() => void) | null };
  ball.warm = () => new Promise((r) => (warm.free = r));
  /** What is seen of it in the next picture. */
  const draw = (kind: StepsBall, best = false, ballColors = RED) => {
    const b = { kind, x: 0, y: 0, r: 0.3, flat: 0, hot: 0, tumble: 0, roll: 0, swing: 0 };
    ball.set({ best, level: 0, view: { fwd: [0, 0, -1] } } as unknown as Frame3, { ...newSteps().look, ball: kind, ballColors }, b as unknown as Frame3["ball"], []);
    const body = ball.root.children[1];
    return (body.visible ? body.children.filter((c) => c.visible) : []) as Mesh<never, MeshPhysicalMaterial>[];
  };
  return { ball, warm, draw };
}
const made = () => new Promise<void>((r) => { const off = onMade(() => (off(), r())); });

describe("a cricket ball in the live picture", () => {
  it("is made between the pictures: the ball before it stays until then", async () => {
    const { warm, draw } = scene();
    const [pearl] = draw("pearl");
    expect(draw("cricket")).toEqual([pearl]);
    expect(making().any).toBe(true);
    await vi.waitFor(() => expect(warm.free).not.toBeNull());
    // Painted, but the phone doesn't know its shaders yet.
    expect(draw("cricket")).toEqual([pearl]);
    const ready = made();
    warm.free!();
    await ready;
    expect(making().any).toBe(false);
    const now = draw("cricket");
    expect(now).toHaveLength(1);
    expect(now[0]).not.toBe(pearl);
    expect(now[0].material.bumpMap).not.toBeNull();
    expect(painted).toEqual({ atOnce: 0, slowly: 1 });
    // Another colour: the old one is seen until the new one is there.
    const old = now[0].material.map;
    const blue: Colors = ["#2233aa", "#ffddaa", "#ffffff"];
    const next = made();
    expect(draw("cricket", false, blue)[0].material.map).toBe(old);
    await next;
    const [after] = draw("cricket", false, blue);
    expect(after).toBe(now[0]);
    expect(after.material.map).not.toBe(old);
    expect(painted).toEqual({ atOnce: 0, slowly: 2 });
  });

  it("is there at once in an export, also while the live picture is still waiting for it", async () => {
    const { warm, draw } = scene();
    expect(draw("cricket")).toEqual([]);
    const [now] = draw("cricket", true);
    expect(now.material.bumpMap).not.toBeNull();
    await vi.waitFor(() => expect(making().any).toBe(false));
    expect(warm.free).toBeNull();
    expect(draw("cricket", true)).toEqual([now]);
    expect(painted.atOnce).toBe(1);
  });

  it("shows nothing of the reel before it", () => {
    const { ball, draw } = scene();
    expect(draw("pearl")).toHaveLength(1);
    ball.forget();
    expect(draw("cricket")).toEqual([]);
  });
});
