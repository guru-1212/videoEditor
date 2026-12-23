import { describe, expect, it } from "vitest";
import { generateReel } from "@/lib/engine/generator";
import { deleteAndRefit, refitContext } from "@/lib/engine/refit";
import { recipePreset } from "@/lib/engine/beat-recipe";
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

  it("with a song shorter than the videos, the videos play straight on (nothing skipped) and the reel ends with the song", () => {
    const { project, assets } = setup(16);
    const res = run(project, assets);
    const m = main(res.clips);
    expect(res.generation.songEnd).toBeLessThanOrEqual(16);
    // One play of the song, as long as the reel.
    const songs = res.clips.filter((c) => c.trackId === TRACK_IDS.music);
    expect(songs.length).toBe(1);
    expect(songs[0].duration).toBeCloseTo(res.generation.songEnd - res.generation.songStart, 2);
    // The tricep video plays whole, from its start, every piece where the one before stopped.
    const tricep = m.filter((c) => c.assetId === "tricep");
    expect(tricep[0].sourceIn).toBe(0);
    for (let i = 1; i < tricep.length; i++) expect(tricep[i].sourceIn).toBeCloseTo(tricep[i - 1].sourceIn + tricep[i - 1].duration, 2);
    for (const s of m) expect(s.speed).toBe(1);
    // The bicep video starts at its start too and plays on until the song ends.
    const bicep = m.filter((c) => c.assetId === "bicep");
    if (bicep.length) {
      expect(bicep[0].sourceIn).toBe(0);
      for (let i = 1; i < bicep.length; i++) expect(bicep[i].sourceIn).toBeCloseTo(bicep[i - 1].sourceIn + bicep[i - 1].duration, 2);
    }
  });

  it("delete a part: the video after it moves up, the rest of the video fills the end; the song and beat effects stay", () => {
    const base = fakeAssets(0, 1);
    const vid = { ...Object.values(base).find((a) => a.kind === "video")!, id: "lift", name: "lift", duration: 40 } as Asset;
    const assets: Record<string, Asset> = { lift: vid };
    const { project } = fakeProject({ assets, duration: 30, reelLength: 15 });
    project.media = [{ assetId: "lift", selected: false }];
    project.style.orderMode = "continue";
    project.style.beatRecipe = recipePreset("clean");
    const res = run(project, assets);
    const edited = { ...project, clips: res.clips, generation: res.generation };
    const before = main(res.clips);
    const songEnd = res.generation.songEnd;
    expect(before.at(-1)!.sourceIn + before.at(-1)!.duration).toBeLessThan(31); // the song (30 s) ends the reel
    // Delete everything from 10 s to 20 s of the reel.
    const gone = before.filter((c) => c.start >= 9.9 && c.start < 20).map((c) => c.id);
    const firstGone = before.find((c) => c.id === gone[0])!;
    const lastGone = before.find((c) => c.id === gone.at(-1))!;
    const out = deleteAndRefit(res.clips, gone, refitContext(edited, assets));
    const after = main(out);
    // No hole: back to back from 0 to the song's end.
    expect(after[0].start).toBe(0);
    for (let i = 1; i < after.length; i++) expect(after[i].start).toBeCloseTo(after[i - 1].start + after[i - 1].duration, 2);
    expect(after.at(-1)!.start + after.at(-1)!.duration).toBeGreaterThan(songEnd - 0.7);
    // Where the deleted part was, the video goes on from after it (the deleted footage stays out).
    const atGap = after.find((c) => Math.abs(c.start - firstGone.start) < 0.01)!;
    expect(atGap.sourceIn).toBeCloseTo(lastGone.sourceIn + lastGone.duration, 2);
    // The end shows the part of the video that came after the song before (up to 40 s).
    const tail = after.at(-1)!;
    expect(tail.sourceIn + tail.duration).toBeGreaterThan(34);
    for (let i = after.indexOf(atGap) + 1; i < after.length; i++) expect(after[i].sourceIn).toBeCloseTo(after[i - 1].sourceIn + after[i - 1].duration, 2);
    // The song and the beat effects didn't move.
    const song = (cs: typeof out) => cs.filter((c) => c.trackId === TRACK_IDS.music).map((c) => [c.start, c.duration, c.sourceIn]);
    expect(song(out)).toEqual(song(res.clips));
    const fx = (cs: typeof out) => cs.filter((c) => c.trackId === TRACK_IDS.fx).map((c) => c.start).sort((a, b) => a - b);
    expect(fx(res.clips).length).toBeGreaterThan(0);
    expect(fx(out)).toEqual(fx(res.clips));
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
