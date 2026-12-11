import { describe, expect, it } from "vitest";
import { autoUses, beatPlan } from "@/lib/engine/beat-plan";
import { findBuildUps, findRises, findRolls } from "@/lib/engine/buildups";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import type { BeatAnalysis, Clip, Project } from "@/lib/engine/types";
import { fakeAnalysis, fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const fx = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.fx).sort((a, b) => a.start - b.start);
const gen = (project: Project, assets: Parameters<typeof generateReel>[1], styleId: "dynamic" | "cinematic" = "dynamic") =>
  generateReel(project, assets, { seed: "nova-1234", styleId, mode: "full" });

/** Hits every `gap` seconds from a to b. */
const hits = (a: number, b: number, gap: number) => Array.from({ length: Math.floor((b - a) / gap) + 1 }, (_, i) => ({ time: Math.round((a + i * gap) * 1000) / 1000, strength: 0.6 }));

/** A song with 8th-note hits, a snare roll from 16 s to 19.9 s, and the sound rising 16 → 20 s into the drop. */
function buildUpSong(): BeatAnalysis {
  const a = fakeAnalysis(60, 120, 20);
  a.onsets = [...hits(0.25, 15.9, 0.25), ...hits(16, 19.9, 0.0625), ...hits(20, 59, 0.25)];
  a.energy.values = a.energy.values.map((v, i) => {
    const t = i * 0.1;
    return t >= 16 && t < 20 ? 0.3 + ((t - 16) / 4) * 0.45 : v;
  });
  return a;
}

describe("finding build-ups", () => {
  it("finds a drum roll and stretches it to the drop", () => {
    const a = buildUpSong();
    const rolls = findRolls(a);
    expect(rolls).toHaveLength(1);
    expect(rolls[0].start).toBeCloseTo(16, 1);
    const all = findBuildUps(a);
    expect(all).toHaveLength(1);
    expect(all[0].end).toBeCloseTo(20, 1);
    expect(all[0].kind).toBe("roll");
  });

  it("busy hi-hats all through the song are not a roll", () => {
    const a = fakeAnalysis(60, 120, 20);
    a.onsets = hits(0.25, 59, 0.125);
    expect(findRolls(a)).toEqual([]);
  });

  it("finds the sound rising into a louder part", () => {
    const a = buildUpSong();
    a.onsets = [];
    const rises = findRises(a);
    expect(rises).toHaveLength(1);
    expect(rises[0].end).toBeCloseTo(20, 1);
    expect(rises[0].start).toBeLessThan(17);
  });

  it("a sudden jump with no climb is not a build-up", () => {
    expect(findBuildUps(fakeAnalysis(60, 120, 20))).toEqual([]);
  });
});

describe("auto-edit on build-ups", () => {
  const setup = () => {
    const { project, assets } = fakeProject({ reelLength: "full" });
    project.analysis = buildUpSong();
    return { project, assets };
  };

  it("puts a growing shake + zoom over the build-up and a punch on the drop", () => {
    const { project, assets } = setup();
    const res = gen(project, assets);
    const off = res.generation.songStart;
    const b = fx(res.clips).find((c) => c.fx?.kind === "buildUp");
    expect(b).toBeTruthy();
    expect(b!.fx!.build).toBe("both");
    expect(b!.start + off).toBeCloseTo(16, 0);
    expect(b!.start + b!.duration + off).toBeCloseTo(20, 1);
    const punch = fx(res.clips).find((c) => Math.abs(c.start - (b!.start + b!.duration)) < 0.01);
    expect(["zoomPunch", "flash"]).toContain(punch?.fx?.kind);
    // No other beat effect inside the build-up.
    expect(fx(res.clips).filter((c) => c !== b && c.start > b!.start && c.start < b!.start + b!.duration - 0.01)).toEqual([]);
  });

  it("follows the setting: off, or shake only even with beat effects off", () => {
    const one = setup();
    one.project.style.buildUps = "off";
    expect(fx(gen(one.project, one.assets).clips).some((c) => c.fx?.kind === "buildUp")).toBe(false);
    const two = setup();
    two.project.style.buildUps = "shake";
    two.project.style.beatFx = false;
    const f = fx(gen(two.project, two.assets).clips);
    expect(f.find((c) => c.fx?.kind === "buildUp")?.fx?.build).toBe("shake");
  });

  it("calm styles without beat effects leave build-ups alone unless asked", () => {
    const { project, assets } = setup();
    expect(fx(gen(project, assets, "cinematic").clips).some((c) => c.fx?.kind === "buildUp")).toBe(false);
  });
});

describe("1× / 2× / 3× / ★ use counts", () => {
  it("uses each photo its number of times, spread out", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(4), reelLength: 15 });
    project.style.cutEvery = 2;
    project.media[0].uses = 3;
    project.media[1].uses = 2;
    const m = main(gen(project, assets).clips);
    const n = (id: string) => m.filter((c) => c.assetId === id).length;
    // 3 + 2 + 1 + 1 = 7 per round, repeated to fill the shots.
    const rounds = m.length / 7;
    expect(n("asset0")).toBeGreaterThanOrEqual(Math.floor(rounds * 3) - 1);
    expect(n("asset0")).toBeGreaterThan(n("asset2"));
    expect(n("asset1")).toBeGreaterThan(n("asset3") - 1);
    for (let i = 1; i < m.length; i++) expect(m[i].assetId).not.toBe(m[i - 1].assetId);
  });

  it("a 3× photo comes 3 times even when there are plenty of photos", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(30), reelLength: 15 });
    project.media[5].uses = 3;
    const m = main(gen(project, assets).clips);
    expect(m.length).toBeLessThan(30);
    expect(m.filter((c) => c.assetId === "asset5")).toHaveLength(3);
    expect(m.filter((c) => c.assetId === "asset5" && c.crop).length).toBeGreaterThan(0);
  });

  it("a starred photo lands on the drop", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(10), reelLength: 30 });
    project.media[7].star = true;
    const res = gen(project, assets);
    const drop = 20 - res.generation.songStart;
    const m = main(res.clips);
    const atDrop = m.find((c) => c.start <= drop + 0.05 && c.start + c.duration > drop + 0.05);
    expect(atDrop?.assetId).toBe("asset7");
  });

  it("'fill the beats' counts add up to the shots", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(5), reelLength: 15 });
    const want = autoUses(project, assets, 12);
    expect([...want.values()].reduce((s, v) => s + v, 0)).toBe(12);
    for (const m of project.media) m.uses = want.get(m.assetId);
    project.style.cutEvery = 1;
    const plan = beatPlan(project, assets)!;
    expect(plan.uses).toBe(12);
  });
});

describe("fill missing beats", () => {
  it("puts an effect on every empty beat, following the music", async () => {
    const { fillMissingBeats } = await import("@/lib/engine/beat-fill");
    const { timelineBeats } = await import("@/lib/engine/timeline-ops");
    const { project, assets } = fakeProject({ reelLength: "full" });
    project.analysis = buildUpSong();
    project.style.beatFx = false;
    project.style.buildUps = "off";
    const res = gen(project, assets);
    const p: Project = { ...project, clips: res.clips, generation: res.generation };
    expect(fx(p.clips)).toEqual([]);
    const add = fillMissingBeats(p, "match");
    const all = [...p.clips, ...add];
    const end = Math.max(...main(all).map((c) => c.start + c.duration));
    const beats = timelineBeats(p).filter((b) => b.t >= 0.05 && b.t < end - 0.1);
    const missed = beats.filter((b) => !fx(all).some((c) => b.t >= c.start - 0.05 && b.t < c.start + c.duration)).map((b) => b.t);
    expect(missed).toEqual([]);
    // The build-up gets one growing block instead of a hit on each of its beats.
    expect(add.filter((c) => c.fx?.kind === "buildUp")).toHaveLength(1);
    expect(new Set(add.map((c) => c.fx?.kind))).toEqual(new Set(["buildUp", "zoomPunch", "flash"]));
    // Nothing overlaps, and a second run finds nothing left to fill.
    const f = fx(all);
    for (let i = 1; i < f.length; i++) expect(f[i].start).toBeGreaterThanOrEqual(f[i - 1].start + f[i - 1].duration - 1e-3);
    expect(fillMissingBeats({ ...p, clips: all }, "match")).toEqual([]);
  });

  it("one chosen effect on every empty beat, keeping the user's own", async () => {
    const { fillMissingBeats } = await import("@/lib/engine/beat-fill");
    const { project, assets } = fakeProject({ reelLength: 15 });
    const res = gen(project, assets);
    const p: Project = { ...project, clips: res.clips, generation: res.generation };
    const mine = fx(p.clips);
    const add = fillMissingBeats(p, "shake");
    expect(add.length).toBeGreaterThan(5);
    expect(add.every((c) => c.fx?.kind === "shake")).toBe(true);
    for (const c of add) for (const m of mine) expect(c.start >= m.start + m.duration - 1e-3 || c.start + c.duration <= m.start + 1e-3).toBe(true);
  });
});
