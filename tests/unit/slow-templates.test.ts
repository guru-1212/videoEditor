import { describe, expect, it } from "vitest";
import { speedOn } from "@/lib/engine/feel";
import { generateReel } from "@/lib/engine/generator";
import { sourceSpan } from "@/lib/engine/keyframes";
import { TRACK_IDS } from "@/lib/engine/project";
import { speedKeyframes } from "@/lib/engine/speed";
import { applyStyleChoice, SLOW_TEMPLATE_IDS } from "@/lib/engine/styles";
import type { Clip, StyleId } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

/** A reel from a template, with videos only. */
function reel(id: StyleId, seed = "s1", setup: (p: ReturnType<typeof fakeProject>["project"]) => void = () => {}) {
  const { project, assets } = fakeProject({ assets: fakeAssets(0, 8) });
  setup(project);
  applyStyleChoice(project.style, id);
  const res = generateReel(project, assets, { seed, styleId: id, mode: "full" });
  const main = res.clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
  return { project, assets, res, main };
}

const beatsIn = (times: number[], c: Clip) => times.map((t) => t - c.start).filter((t) => t > 0.05 && t < c.duration - 0.05);

describe("slow-motion templates", () => {
  it("there are seven, and every video shot gets a speed edit that stays inside its video", () => {
    expect(SLOW_TEMPLATE_IDS).toHaveLength(7);
    for (const id of SLOW_TEMPLATE_IDS) {
      for (const seed of ["a", "b"]) {
        const { main, assets, res } = reel(id, seed);
        const shots = main.filter((c) => c.duration >= 0.4);
        const sped = shots.filter((c) => c.keyframes.speed?.length);
        // "Slow motion on the drop" and the walk leave the build-up at normal speed; the others change every shot.
        if (id !== "slowDrop" && id !== "slowWalk" && id !== "travelSlow") expect(sped.length, id).toBe(shots.length);
        else expect(sped.length, id).toBeGreaterThan(0);
        for (const c of sped) expect(c.sourceIn + sourceSpan(c), id).toBeLessThanOrEqual(assets[c.assetId!].duration! + 0.01);
        expect(res.generation.songEnd).toBeGreaterThan(res.generation.songStart);
      }
    }
  });

  it("all slow motion plays every video at half speed, even when speed edits were switched off before", () => {
    const { main, project } = reel("slowMo", "s1", (p) => void (p.style.autoSpeed = false));
    expect(speedOn(project.style)).toBe(true);
    for (const c of main) expect(c.speedEdit).toBe("slowmo");
    for (const c of main) expect(sourceSpan(c)).toBeCloseTo(c.duration / 2, 1);
  });

  it("switching speed edits off afterwards gives normal speed", () => {
    const { project, assets } = reel("velocity");
    project.style.autoSpeed = false;
    const again = generateReel(project, assets, { seed: "s2", styleId: "velocity", mode: "full" });
    expect(again.clips.some((c) => c.keyframes.speed?.length)).toBe(false);
  });

  it("velocity slows down on a beat of the song", () => {
    const { main, project, res } = reel("velocity");
    const beats = project.beats.map((b) => b.time - res.generation.songStart);
    for (const c of main.filter((c) => c.speedEdit === "ramp" && c.duration > 1)) {
      const slowest = c.keyframes.speed!.reduce((a, k) => (k.v < a.v ? k : a));
      expect(Math.min(...beatsIn(beats, c).map((b) => Math.abs(b - slowest.t)))).toBeLessThan(0.01);
    }
  });

  it("slow motion on the drop: normal before the reveal, slow from it", () => {
    const { main } = reel("slowDrop");
    const first = main.findIndex((c) => c.speedEdit === "slowmo");
    expect(first).toBeGreaterThan(0);
    expect(main.slice(0, first).some((c) => c.keyframes.speed?.length)).toBe(false);
    expect(main.slice(first).filter((c) => c.duration >= 0.4).every((c) => c.speedEdit === "slowmo")).toBe(true);
  });

  it("fast and slow take turns on the beats", () => {
    const keys = speedKeyframes("beatSwap", 4, { beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5] });
    const at = (t: number) => keys.filter((k) => k.t <= t).pop()!.v;
    expect([0.25, 0.75, 1.25, 1.75].map(at)).toEqual([2, 0.4, 2, 0.4]);
    for (let i = 1; i < keys.length; i++) expect(keys[i].t).toBeGreaterThan(keys[i - 1].t);
    // Beats very close together (a fast song) are counted in pairs.
    const quick = speedKeyframes("beatSwap", 2, { beats: [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8] });
    for (let i = 1; i < quick.length; i++) expect(quick[i].t).toBeGreaterThan(quick[i - 1].t);
  });

  it("slow-mo walk: normal until the drop, slow from it, a big hit on it, a freeze to end on, bars and a gym look", async () => {
    const { buildTemplateLayers, getTextTemplate } = await import("@/lib/engine/text-templates");
    const { main, res, project } = reel("slowWalk");
    expect(project.style.textTemplate).toBe("walkIn");
    const videos = main.filter((c) => c.duration >= 0.4);
    const firstSlow = videos.findIndex((c) => c.speedEdit === "dropSlow" || c.speedEdit === "slowmo");
    expect(firstSlow).toBeGreaterThan(0);
    expect(videos.slice(0, firstSlow).some((c) => c.keyframes.speed?.length)).toBe(false);
    // The last video freezes late in its shot.
    const last = videos[videos.length - 1];
    expect(last.speedEdit).toBe("freeze");
    const stop = last.keyframes.speed!.find((k) => k.v < 0.1)!;
    expect(stop.t / last.duration).toBeGreaterThan(0.45);
    // One big combo hit, where the slow motion starts (the reveal), and no other beat effects.
    const fx = res.clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust" && c.fx?.kind !== "buildUp");
    expect(fx.map((c) => c.fx!.kind)).toEqual(["impact"]);
    expect(Math.abs(fx[0].start - videos[firstSlow].start)).toBeLessThan(0.6);
    const grade = res.clips.find((c) => c.fx?.kind === "adjust")!;
    expect(grade.fx!.letterbox).toBe(1);
    expect(["beastMode", "gymGritty", "monoMuscle"]).toContain(grade.fx!.look);
    // Its words: one on the drop, one at the end.
    const tpl = getTextTemplate("walkIn")!;
    const layers = buildTemplateLayers(tpl, { duration: 15, beats: [], drop: 6, cuts: [], portrait: true, now: new Date() }, {});
    expect(layers.map((l) => [l.start, l.spec.content])).toEqual([
      [6, "no days off"],
      [12.6, "built, not born"],
    ]);
  });

  it("slow-mo travel: slow from the drop with one soft flash, a freeze, bars, a golden look and the place name", async () => {
    const { buildTemplateLayers, getTextTemplate } = await import("@/lib/engine/text-templates");
    const { main, res, project } = reel("travelSlow");
    expect(project.style.textTemplate).toBe("travelPlace");
    const videos = main.filter((c) => c.duration >= 0.4);
    const firstSlow = videos.findIndex((c) => ["dropSlow", "slowmo", "ramp"].includes(c.speedEdit ?? ""));
    expect(firstSlow).toBeGreaterThan(0);
    expect(videos.slice(0, firstSlow).some((c) => c.keyframes.speed?.length)).toBe(false);
    expect(videos[videos.length - 1].speedEdit).toBe("freeze");
    const fx = res.clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust" && c.fx?.kind !== "buildUp");
    expect(fx.map((c) => c.fx!.kind)).toEqual(["flash"]);
    const grade = res.clips.find((c) => c.fx?.kind === "adjust")!;
    expect(grade.fx!.letterbox).toBe(1);
    expect(["warm", "tealOrange", "film"]).toContain(grade.fx!.look);
    const layers = buildTemplateLayers(getTextTemplate("travelPlace")!, { duration: 15, beats: [], drop: 6, cuts: [], portrait: true, now: new Date() }, {});
    expect(layers.map((l) => [l.start, l.spec.content])).toEqual([
      [6, "Ramoji Film City"],
      [12.6, "a day to remember"],
    ]);
  });
});
