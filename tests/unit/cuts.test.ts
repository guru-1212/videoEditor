import { describe, expect, it } from "vitest";
import { cutAsset, frameRoom, suggestCut, validCut, validFrame } from "@/lib/engine/cuts";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, refitContext } from "@/lib/engine/refit";
import { sourceTimeAt } from "@/lib/engine/keyframes";
import type { Clip, StyleSettings } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);

function setup(orderMode: StyleSettings["orderMode"]) {
  const { project, assets } = fakeProject({ assets: fakeAssets(0, 4) });
  project.style.orderMode = orderMode;
  for (const id of Object.keys(assets)) {
    const a = assets[id];
    if (a.kind !== "video") continue;
    a.duration = 40;
    a.highlights = { hop: 0.5, score: Array.from({ length: 80 }, (_, i) => (i < 10 ? 1 : 0.4)), motion: Array(80).fill(0.5), luma: Array(80).fill(0.5), scenes: [] };
  }
  project.media.forEach((m, i) => (m.cut = { in: 20 + i, out: 28 + i }));
  return { project, assets };
}

describe("Cut step", () => {
  it.each(["smart", "library", "shuffle", "continue"] as const)("%s: every clip stays inside the part that was cut", (mode) => {
    const { project, assets } = setup(mode);
    for (const styleId of ["dynamic", "oneTake", "cinematic"] as const) {
      const clips = main(generateReel(project, assets, { seed: "c1", styleId, mode: "full" }).clips);
      expect(clips.length).toBeGreaterThan(2);
      for (const c of clips) {
        const cut = project.media.find((m) => m.assetId === c.assetId)!.cut!;
        expect(c.sourceIn).toBeGreaterThanOrEqual(cut.in - 0.01);
        expect(sourceTimeAt(c, c.duration)).toBeLessThanOrEqual(cut.out + 0.1);
      }
    }
  });

  it("without cuts the reel is the same as before", () => {
    const { project, assets } = setup("smart");
    project.media.forEach((m) => delete m.cut);
    const a = main(generateReel(project, assets, { seed: "c1", styleId: "dynamic", mode: "full" }).clips);
    project.media.forEach((m) => (m.cut = { in: 0, out: 40 }));
    const b = main(generateReel(project, assets, { seed: "c1", styleId: "dynamic", mode: "full" }).clips);
    expect(b.map((c) => [c.assetId, c.start, c.sourceIn])).toEqual(a.map((c) => [c.assetId, c.start, c.sourceIn]));
  });

  it("a locked clip keeps its place in the video", () => {
    const { project, assets } = setup("smart");
    project.clips = generateReel(project, assets, { seed: "c1", styleId: "dynamic", mode: "full" }).clips;
    const lock = main(project.clips)[2];
    project.clips = project.clips.map((c) => (c.id === lock.id ? { ...c, locked: true } : c));
    const again = generateReel(project, assets, { seed: "c2", styleId: "dynamic", mode: "full" }).clips.find((c) => c.id === lock.id)!;
    expect([again.start, again.sourceIn, again.duration]).toEqual([lock.start, lock.sourceIn, lock.duration]);
  });

  it("filling up the reel after a delete doesn't run past the cut", () => {
    const { project, assets } = setup("continue");
    const res = generateReel(project, assets, { seed: "c1", styleId: "dynamic", mode: "full" });
    project.clips = res.clips;
    project.generation = res.generation;
    const out = main(deleteAndRefit(project.clips, [main(project.clips)[1].id], refitContext(project, assets)));
    for (const c of out) expect(sourceTimeAt(c, c.duration)).toBeLessThanOrEqual(project.media.find((m) => m.assetId === c.assetId)!.cut!.out + 0.6);
  });

  it("the user's framing is on the clips and always covers the frame", () => {
    const { project, assets } = setup("library");
    project.media[1].frame = { zoom: 1.5, x: 9, y: 0.1 };
    const clips = main(generateReel(project, assets, { seed: "c1", styleId: "dynamic", mode: "full" }).clips);
    const mine = clips.filter((c) => c.assetId === project.media[1].assetId);
    expect(mine.length).toBeGreaterThan(0);
    for (const c of mine) {
      expect(c.crop).toMatchObject({ id: "frame", zoom: 1.5, y: 0.1 });
      expect(c.fit).toBe("cover");
    }
    expect(clips.some((c) => c.assetId !== project.media[1].assetId && c.crop)).toBe(false);
  });

  it("frame limits: a wide video can move sideways without zoom, an upright one can't", () => {
    expect(frameRoom(1, 16 / 9, 9 / 16).x).toBeGreaterThan(1);
    expect(frameRoom(1, 9 / 16, 9 / 16)).toEqual({ x: 0, y: 0 });
    expect(validFrame({ zoom: 1, x: 0.4, y: 0 }, 9 / 16, 9 / 16)).toBeNull();
    expect(validFrame({ zoom: 2, x: 5, y: -5 }, 9 / 16, 9 / 16)).toEqual({ zoom: 2, x: 0.5, y: -0.5 });
  });

  it("bad cuts are repaired, and the suggestion finds the best part", () => {
    const { assets } = setup("smart");
    const a = assets.asset0;
    expect(validCut({ in: 39.9, out: 90 }, a)).toEqual({ in: 39.5, out: 40 });
    expect(validCut({ in: 9, out: 3 }, a)).toEqual({ in: 3, out: 9 });
    expect(validCut({ in: 0, out: 40 }, a)).toBeNull();
    const s = suggestCut(a, 5);
    expect(s.out - s.in).toBeCloseTo(5, 2);
    expect(s.in).toBeLessThan(1);
    expect(suggestCut({ ...a, duration: 4 }, 5)).toEqual({ in: 0, out: 4 });
    const v = cutAsset({ ...a, highlights: { ...a.highlights!, scenes: [5, 21] } }, { in: 20, out: 28 });
    expect(v.duration).toBe(8);
    expect(v.highlights!.score).toHaveLength(16);
    expect(v.highlights!.scenes).toEqual([1]);
  });
});
