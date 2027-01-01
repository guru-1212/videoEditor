import { describe, expect, it, vi } from "vitest";
import * as T from "three";

// (No canvas here: the models without their drawn surfaces.)
vi.mock("@/lib/client/steps-3d/textures", async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, lightRow: () => null, rainbowMetal: () => null, softDot: () => null, windowView: () => null, planks: () => ({ map: null, bump: null, units: [1, 1], depth: 0, roughness: 0.5 }) };
});

import { makeStep } from "@/lib/client/steps-3d/objects";
import { firstSteps, sampleClips, sampleSong, withPreset, withStep } from "@/lib/engine/beat-steps";
import type { Block3 } from "@/lib/engine/beat-steps-3d";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import type { StepsKind } from "@/lib/engine/types";

/** How far a model reaches along the step and across it, where the ball flies (the arm behind it doesn't count). */
function reach(kind: StepsKind, b: Block3) {
  const step = makeStep(kind);
  step.set(b);
  step.root.updateMatrixWorld(true);
  const far = { x: 0, up: -9, down: 9 };
  const v = new T.Vector3();
  const seen = (o: T.Object3D): boolean => o.visible && (!o.parent || seen(o.parent));
  step.root.traverse((o) => {
    const m = o as T.Mesh;
    const at = m.isMesh && seen(m) ? m.geometry?.getAttribute("position") : null;
    if (!at) return;
    const box = new T.Box3().setFromObject(m, true);
    if (box.min.z > 0.24 || box.max.z < -0.24) return;
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at as T.BufferAttribute, i).applyMatrix4(m.matrixWorld);
      far.x = Math.max(far.x, Math.abs(v.x));
      far.up = Math.max(far.up, v.y);
      far.down = Math.min(far.down, v.y);
    }
  });
  return far;
}

describe("Up & down: the models are as big as the ball's way takes them for", () => {
  it.each(["glass", "chrome", "rainbow", "wood", "piano", "bars", "drum", "disc", "neon", "laser", "crystal", "guitar", "tile"] as StepsKind[])("%s", (kind) => {
    const look = { ...withPreset(firstSteps().look, "updown") };
    Object.assign(look, withStep(look, kind));
    const clips = sampleClips(look, sampleSong(12), 12, "a");
    const { steps } = stepsScene(clips[0], clips, 9 / 16).layout;
    for (const [n, s] of steps.slice(0, 14).entries()) {
      const far = reach(kind, { kind, x: 0, y: 0, z: 0, len: s.len, h: s.h, d: s.len, tilt: 0, c: [200, 120, 80], lit: 0, size: 1, out: 1, arms: false, words: false, small: false, up: true, n });
      expect(far.x, `${n}: along`).toBeLessThan(s.len / 2 + 0.06);
      expect(far.up, `${n}: its face`).toBeLessThan(s.h / 2 + 0.05);
      expect(far.up, `${n}: its face`).toBeGreaterThan(s.h / 2 - 0.06);
      expect(far.down, `${n}: its back`).toBeGreaterThan(-s.h / 2 - 0.12);
    }
  });
});
