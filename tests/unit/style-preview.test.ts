import { describe, expect, it } from "vitest";
import { buildStylePreview, PREVIEW_SECONDS } from "@/lib/editor/style-preview";
import { TRACK_IDS } from "@/lib/engine/project";
import { fakeAssets, fakeProject } from "../fixtures";

describe("Pick a style preview with the user's photos and song", () => {
  it("uses the user's photos, cut on the song's beats, with the song", () => {
    const { project, assets } = fakeProject({ duration: 60, reelLength: 30 });
    const r = buildStylePreview(project, assets, "dynamic")!;
    expect(r).not.toBeNull();
    expect(r.music).toBe(true);
    expect(r.length).toBeGreaterThan(5);
    expect(r.length).toBeLessThanOrEqual(PREVIEW_SECONDS + 0.01);
    const main = r.project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    expect(main.every((c) => c.assetId && c.assetId in assets && assets[c.assetId].kind === "image")).toBe(true);
    // Cuts land on the song's beats (times are relative to where the song starts in the reel).
    const startInSong = r.project.generation!.songStart;
    const beatTimes = project.beats.map((b) => b.time - startInSong);
    for (const c of main.slice(1)) expect(Math.min(...beatTimes.map((b) => Math.abs(b - c.start)))).toBeLessThan(0.06);
    expect(r.project.clips.find((c) => c.type === "audio")?.assetId).toBe("music");
  });

  it("changes with the style and never touches the project", () => {
    const { project, assets } = fakeProject();
    const before = JSON.stringify(project);
    const a = buildStylePreview(project, assets, "dynamic")!;
    const b = buildStylePreview(project, assets, "cinematic")!;
    expect(JSON.stringify(project)).toBe(before);
    const shape = (x: typeof a) => x.project.clips.filter((c) => c.trackId === TRACK_IDS.main).map((c) => [c.start, c.transitionIn?.type ?? "cut", c.motion?.preset]);
    expect(shape(a)).not.toEqual(shape(b));
  });

  it("keeps a shorter reel length and works without a song", () => {
    const { project, assets } = fakeProject({ reelLength: 6 });
    expect(buildStylePreview(project, assets, "dynamic")!.length).toBeLessThanOrEqual(6.01);
    project.audioAssetId = null;
    project.analysis = null;
    project.analysisStatus = "none";
    project.beats = [];
    const r = buildStylePreview(project, assets, "dynamic")!;
    expect(r.music).toBe(false);
    expect(r.length).toBeGreaterThan(0.5);
  });

  it("shows the sample preview (null) while there's nothing of the user's yet", () => {
    const { project, assets } = fakeProject();
    expect(buildStylePreview({ ...project, media: [] }, assets, "dynamic")).toBeNull();
    expect(buildStylePreview({ ...project, analysisStatus: "pending" }, assets, "dynamic")).toBeNull();
    const processing = Object.fromEntries(Object.entries(fakeAssets()).map(([k, v]) => [k, { ...v, status: "processing" as const }]));
    expect(buildStylePreview(project, { ...processing, music: assets.music }, "dynamic")).toBeNull();
  });
});
