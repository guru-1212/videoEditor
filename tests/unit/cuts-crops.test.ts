import { describe, expect, it } from "vitest";
import { generateReel } from "@/lib/engine/generator";
import { transformAt } from "@/lib/engine/keyframes";
import { TRACK_IDS } from "@/lib/engine/project";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import type { Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const gen = (project: Project, assets: Parameters<typeof generateReel>[1], seed = "nova-1234") =>
  generateReel(project, assets, { seed, styleId: "dynamic", mode: "full" });

describe("cut every n beats", () => {
  for (const n of [1, 2, 4] as const) {
    it(`cuts on every ${n === 1 ? "" : `${n}th `}beat`, () => {
      const { project, assets } = fakeProject({ reelLength: 15 });
      project.style.cutEvery = n;
      const res = gen(project, assets);
      const m = main(res.clips);
      const beats = timelineBeats({ ...project, clips: res.clips, generation: res.generation }).map((b) => b.t);
      const inside = beats.filter((t) => t > 0.2 && t < m[m.length - 1].start + m[m.length - 1].duration - 0.2);
      // Every cut lands on a beat, and the number of cuts matches the pace.
      for (const c of m.slice(1)) expect(beats.some((t) => Math.abs(t - c.start) < 0.01)).toBe(true);
      expect(m.length - 1).toBe(Math.floor(inside.length / n));
    });
  }

  it("auto keeps the style's own pace", () => {
    const a = fakeProject({ reelLength: 15 });
    const b = fakeProject({ reelLength: 15 });
    b.project.style.cutEvery = "auto";
    expect(main(gen(a.project, a.assets).clips).map((c) => c.start)).toEqual(main(gen(b.project, b.assets).clips).map((c) => c.start));
  });
});

describe("repeated photos get a different crop", () => {
  it("gives each repeat a new part of the photo, never the first use", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(2), reelLength: 15 });
    project.style.cutEvery = 1;
    const m = main(gen(project, assets).clips);
    expect(m.length).toBeGreaterThan(10);
    const seen = new Map<string, number>();
    for (const c of m) {
      const n = seen.get(c.assetId!) ?? 0;
      seen.set(c.assetId!, n + 1);
      if (n === 0 || c.fit !== "cover") expect(c.crop ?? null).toBeNull();
    }
    // Most repeats (all photos shown whole the first time, "blur fill" ones stay whole) are cropped.
    const repeats = m.length - 2;
    expect(m.filter((c) => c.crop).length).toBeGreaterThan(repeats / 2);
    // Never the same photo three times running.
    for (let i = 2; i < m.length; i++) expect(m[i].assetId === m[i - 1].assetId && m[i].assetId === m[i - 2].assetId).toBe(false);
    // Repeats of one photo don't reuse the same crop until all five were shown.
    const firstCrops = m.filter((c) => c.assetId === "asset0" && c.crop).slice(0, 5).map((c) => c.crop!.id);
    expect(new Set(firstCrops).size).toBe(firstCrops.length);
    // The order is shuffled, not strictly A B A B.
    const alternating = m.every((c, i) => i === 0 || c.assetId !== m[i - 1].assetId);
    expect(alternating).toBe(false);
  });

  it("the crop zooms and shifts the picture on top of the clip's motion", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(2), reelLength: 15 });
    project.style.cutEvery = 1;
    const c = main(gen(project, assets).clips).find((x) => x.crop?.id === "left")!;
    const plain = transformAt({ ...c, crop: null }, 0.1);
    const cropped = transformAt(c, 0.1);
    expect(cropped.scaleX).toBeCloseTo(plain.scaleX * 1.4);
    expect(cropped.x).toBeCloseTo(plain.x + 0.13);
  });

  it("with enough photos nothing is cropped", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(40), reelLength: 15 });
    expect(main(gen(project, assets).clips).some((c) => c.crop)).toBe(false);
  });
});
