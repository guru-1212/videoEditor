import { describe, expect, it } from "vitest";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import type { Asset, Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);

/** A tricep video (10 s), a photo, a bicep video (20 s), in that media order. */
function setup(songSeconds = 60): { project: Project; assets: Record<string, Asset> } {
  const base = fakeAssets(1, 2);
  const assets: Record<string, Asset> = {
    tricep: { ...base.asset1, id: "tricep", name: "tricep", duration: 10 },
    photo: { ...base.asset0, id: "photo", name: "photo" },
    bicep: { ...base.asset2, id: "bicep", name: "bicep", duration: 20 },
  };
  const { project } = fakeProject({ assets, duration: songSeconds, reelLength: 15 });
  project.media = [
    { assetId: "tricep", selected: false },
    { assetId: "photo", selected: false },
    { assetId: "bicep", selected: false },
  ];
  project.style.orderMode = "continue";
  return { project, assets };
}

const run = (project: Project, assets: Record<string, Asset>) => generateReel(project, assets, { seed: "gym-1", styleId: "dynamic", mode: "full" });

describe('media order "Continue video"', () => {
  it("plays each video from start to end, cut on the beats, then the next one", () => {
    const { project, assets } = setup();
    const res = run(project, assets);
    const m = main(res.clips);
    const ids = m.map((c) => c.assetId);
    // Grouped, in the media order: all tricep shots, the photo, then all bicep shots.
    const firstPhoto = ids.indexOf("photo");
    expect(ids.slice(0, firstPhoto).every((id) => id === "tricep")).toBe(true);
    expect(ids.slice(firstPhoto + 1).every((id) => id === "bicep")).toBe(true);
    expect(ids.filter((id) => id === "photo").length).toBe(1);
    expect(ids.filter((id) => id === "tricep").length).toBeGreaterThan(2);

    // Each video plays on: every shot starts where the one before stopped, from 0, at normal speed.
    for (const name of ["tricep", "bicep"]) {
      const shots = m.filter((c) => c.assetId === name);
      expect(shots[0].sourceIn).toBe(0);
      for (let i = 1; i < shots.length; i++) expect(shots[i].sourceIn).toBeCloseTo(shots[i - 1].sourceIn + shots[i - 1].duration, 2);
      for (const s of shots) expect(s.speed).toBe(1);
      const last = shots.at(-1)!;
      const shown = last.sourceIn + last.duration;
      const length = assets[name].duration!;
      // To the end, give or take the last beat.
      expect(shown).toBeLessThanOrEqual(length + 0.01);
      expect(shown).toBeGreaterThan(length - 0.6);
    }

    // The reel is as long as the media (not the 15 s reel length), and every cut is on a beat.
    const total = res.generation.songEnd - res.generation.songStart;
    expect(total).toBeGreaterThan(29);
    expect(total).toBeLessThan(33.5);
    expect(m.at(-1)!.start + m.at(-1)!.duration).toBeCloseTo(total, 2);
    const beats = timelineBeats({ ...project, clips: res.clips, generation: res.generation }).map((b) => b.t);
    for (const c of m.slice(1)) expect(Math.min(...beats.map((b) => Math.abs(b - c.start)))).toBeLessThan(0.002);
  });

  it("with a song shorter than the videos, each gets its share, best moments in order, start to end", () => {
    const { project, assets } = setup(16);
    const res = run(project, assets);
    const m = main(res.clips);
    expect(res.generation.songEnd).toBeLessThanOrEqual(16);
    const tricep = m.filter((c) => c.assetId === "tricep");
    const bicep = m.filter((c) => c.assetId === "bicep");
    expect(tricep.length).toBeGreaterThan(0);
    expect(bicep.length).toBeGreaterThan(0);
    expect(m.findIndex((c) => c.assetId === "bicep")).toBeGreaterThan(m.findLastIndex((c) => c.assetId === "tricep"));
    // In order through each video, without overlapping, reaching into its last part.
    for (const [shots, length] of [
      [tricep, 10],
      [bicep, 20],
    ] as const) {
      for (let i = 1; i < shots.length; i++) expect(shots[i].sourceIn).toBeGreaterThanOrEqual(shots[i - 1].sourceIn + shots[i - 1].duration - 0.01);
      const last = shots.at(-1)!;
      if (shots.length > 1) expect(last.sourceIn + last.duration).toBeGreaterThan(length * 0.6);
      for (const s of shots) expect(s.sourceIn + s.duration * s.speed).toBeLessThanOrEqual(length + 0.01);
    }
  });

  it("the song ends with the videos (shortened, with a fade)", () => {
    const { project, assets } = setup();
    const res = run(project, assets);
    const song = res.clips.find((c) => c.trackId === TRACK_IDS.music)!;
    const m = main(res.clips);
    expect(song.duration).toBeCloseTo(m.at(-1)!.start + m.at(-1)!.duration, 2);
    expect(song.fadeOut).toBeGreaterThan(0);
  });
});
