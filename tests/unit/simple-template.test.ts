import { describe, expect, it } from "vitest";
import { generateReel, type GenerateOptions } from "@/lib/engine/generator";
import { deleteAndRefit, refitContext } from "@/lib/engine/refit";
import { recipePreset } from "@/lib/engine/beat-recipe";
import { TRACK_IDS } from "@/lib/engine/project";
import { applyStyleChoice, keepsWhole } from "@/lib/engine/styles";
import type { Asset, Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const row = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const on = (clips: Clip[], track: string) => clips.filter((c) => c.trackId === track);

function setup(lengths: number[], song = 60) {
  const base = fakeAssets(0, 1).asset0;
  const assets: Record<string, Asset> = {};
  lengths.forEach((duration, i) => (assets[`v${i}`] = { ...base, id: `v${i}`, name: `v${i}`, duration }));
  const { project } = fakeProject({ assets, duration: song || 60, reelLength: 15 });
  project.media = Object.keys(assets).map((assetId) => ({ assetId, selected: false }));
  applyStyleChoice(project.style, "simple");
  project.style.title = "My words";
  if (!song) Object.assign(project, { audioAssetId: null, analysis: null, beats: [] });
  return { project, assets };
}
const make = (project: Project, assets: Record<string, Asset>, more: Partial<GenerateOptions> = {}) => generateReel(project, assets, { seed: "s1", styleId: "simple", mode: "full", ...more });

describe('"Simple" template', () => {
  it("plays the whole video as one clip: no cut, no move, no transition, no filter", () => {
    const { project, assets } = setup([23.37]);
    for (const seed of ["a", "b", "c", "d"]) {
      const { clips } = make(project, assets, { seed });
      const m = row(clips);
      expect(m).toHaveLength(1);
      expect(m[0]).toMatchObject({ start: 0, duration: 23.37, sourceIn: 0, speed: 1, volume: 0, look: "none" });
      expect(m[0].transitionIn ?? null).toBeNull();
      expect(m[0].effects).toEqual([]);
      expect(Object.values(m[0].keyframes).flat()).toEqual([]);
      expect(on(clips, TRACK_IDS.grade)).toEqual([]);
      expect(on(clips, TRACK_IDS.light)).toEqual([]);
    }
  });

  it("puts effects on the song's beats, the song under it and the words over all of it", () => {
    const { project, assets } = setup([23.37]);
    const { clips } = make(project, assets);
    const fx = on(clips, TRACK_IDS.fx);
    expect(fx.length).toBeGreaterThan(3);
    // (The made-up song's drop, at 20 s, sits between two beats.)
    for (const f of fx.filter((x) => x.start !== 20)) expect(Math.min(...project.beats.map((b) => Math.abs(b.time - f.start)))).toBeLessThan(0.01);
    expect(on(clips, TRACK_IDS.music)[0]).toMatchObject({ start: 0, duration: 23.37 });
    expect(on(clips, TRACK_IDS.text)[0]).toMatchObject({ start: 0, duration: 23.37 });
  });

  it("plays several videos whole, one after the other", () => {
    const { project, assets } = setup([5.21, 8.4, 3.33]);
    const m = row(make(project, assets).clips);
    expect(m.map((c) => [c.assetId, c.sourceIn, c.duration])).toEqual([["v0", 0, 5.21], ["v1", 0, 8.4], ["v2", 0, 3.33]]);
    m.slice(1).forEach((c, i) => expect(c.start).toBeCloseTo(m[i].start + m[i].duration, 2));
  });

  it("a song shorter than the video doesn't cut the video", () => {
    const { project, assets } = setup([40], 15);
    const { clips, warnings } = make(project, assets);
    expect(row(clips)[0].duration).toBe(40);
    expect(on(clips, TRACK_IDS.music)[0].duration).toBeLessThanOrEqual(15);
    expect(warnings.join()).toContain("shorter than your video");
  });

  it("without a song the video keeps its sound and gets no beat effects, even chosen ones", () => {
    const { project, assets } = setup([12.5], 0);
    project.style.beatRecipe = recipePreset("punchy");
    const { clips } = make(project, assets);
    expect(row(clips)[0]).toMatchObject({ duration: 12.5, volume: 1 });
    expect(on(clips, TRACK_IDS.fx)).toEqual([]);
    expect(on(clips, TRACK_IDS.music)).toEqual([]);
  });

  /** The 30 s video cut by hand: 5–12 s taken out. */
  function cutByHand() {
    const { project, assets } = setup([30]);
    const first = make(project, assets);
    const whole = row(first.clips)[0];
    const parts = [{ from: 0, to: 5 }, { from: 5, to: 12 }, { from: 12, to: 30 }].map((x, i) => ({ ...whole, id: `p${i}`, start: x.from, sourceIn: x.from, duration: x.to - x.from }));
    const clips = [...first.clips.filter((c) => c.trackId !== TRACK_IDS.main), ...parts];
    const p: Project = { ...project, generation: first.generation, clips };
    return { p: { ...p, clips: deleteAndRefit(p.clips, ["p1"], { ...refitContext(p, assets), exact: true }) }, assets };
  }

  it("a part cut out by hand stays out, and making the reel again keeps the cuts", () => {
    const { p, assets } = cutByHand();
    const mine = row(p.clips).map((c) => [c.id, c.start, c.sourceIn, c.duration]);
    expect(mine).toEqual([["p0", 0, 0, 5], ["p2", 5, 12, 18]]);
    const again = make(p, assets, { seed: "s2" });
    expect(row(again.clips).map((c) => [c.id, c.start, c.sourceIn, c.duration])).toEqual(mine);
    for (const t of [TRACK_IDS.music, TRACK_IDS.text]) expect(on(again.clips, t)[0].duration).toBe(23);
    const part = make({ ...p, clips: again.clips }, assets, { seed: "s3", mode: "section", range: [5, 10] });
    expect(row(part.clips).map((c) => [c.id, c.start, c.sourceIn, c.duration])).toEqual(mine);
  });

  it("a video added later goes to the end; the guided setup starts over", () => {
    const { p, assets } = cutByHand();
    const all = { ...assets, v1: { ...assets.v0, id: "v1", duration: 6 } };
    const more = { ...p, media: [...p.media, { assetId: "v1", selected: false }] };
    expect(row(make(more, all).clips).map((c) => [c.assetId, c.start, c.duration])).toEqual([["v0", 0, 5], ["v0", 5, 18], ["v1", 23, 6]]);
    expect(row(make(more, all, { fresh: true }).clips).map((c) => c.duration)).toEqual([30, 6]);
  });

  it("new motion can still be asked for by hand, and another style cuts again", () => {
    const { project, assets } = setup([30]);
    const first = make(project, assets);
    const p = { ...project, clips: first.clips, generation: first.generation };
    const moved = make(p, assets, { mode: "clips", clipIds: [row(first.clips)[0].id], reroll: { media: false, motion: true, transition: false } });
    expect(row(moved.clips)[0].motion?.preset ?? "none").not.toBe("none");
    applyStyleChoice(p.style, "dynamic");
    expect(keepsWhole(p.style)).toBe(false);
    expect(row(generateReel(p, assets, { seed: "s1", styleId: "dynamic", mode: "full" }).clips).length).toBeGreaterThan(3);
  });
});
