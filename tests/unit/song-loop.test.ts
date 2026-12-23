import { describe, expect, it } from "vitest";
import { planBeatHits, recipePreset } from "@/lib/engine/beat-recipe";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { baseBeatId, loopAnalysis, loopMarkers, songRepeats } from "@/lib/engine/song-loop";
import { songTimeAt, timelineBeats, trimInPlace } from "@/lib/engine/timeline-ops";
import type { Asset, BeatMarker } from "@/lib/engine/types";
import { fakeAnalysis } from "../fixtures";

const beats = (times: number[]): BeatMarker[] => times.map((t, i) => ({ id: `b${i}`, time: t, strength: 0.8, downbeat: i % 4 === 0, locked: false, manual: false }));

describe("a song that plays again (Continue video, videos longer than the song)", () => {
  it("repeats only when the videos are longer than the song", () => {
    expect(songRepeats(16, 15)).toBe(1);
    expect(songRepeats(16, 16.2)).toBe(1);
    expect(songRepeats(16, 30)).toBe(2);
    expect(songRepeats(16, 40)).toBe(3);
  });

  it("repeats the beats one song-length later, each with its own id", () => {
    const m = loopMarkers(beats([0, 0.5, 1, 1.5]), 2, 3);
    expect(m.map((b) => b.time)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
    expect(new Set(m.map((b) => b.id)).size).toBe(12);
    expect(baseBeatId(m[5].id)).toBe("b1");
  });

  it("stretches the analysis over the repeats (energy, sections and beats)", () => {
    const a = fakeAnalysis(10);
    const l = loopAnalysis(a, 3);
    expect(l.duration).toBeCloseTo(30, 3);
    expect(l.energy.values.length).toBeGreaterThanOrEqual(Math.floor(30 / a.energy.hop));
    expect(l.sections.length).toBe(a.sections.length * 3);
    expect(l.beats.at(-1)!.time).toBeGreaterThan(29);
    // The second play sounds like the first.
    const i = Math.round(3.3 / a.energy.hop);
    expect(l.energy.values[i + Math.round(10 / a.energy.hop)]).toBeCloseTo(a.energy.values[i], 1);
  });

  it("the timeline shows the beats of every music clip, and a beat added on a repeat goes into the song", () => {
    const music = (start: number, duration: number) => makeClip({ trackId: TRACK_IDS.music, type: "audio", assetId: "song", start, duration, sourceIn: 0 });
    const project = { beats: beats([0, 1, 2, 3]), clips: [music(0, 4), music(4, 4), music(8, 2)], audioAssetId: "song", generation: { songStart: 0 } };
    const tl = timelineBeats(project);
    expect(tl.map((b) => b.t)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(tl.map((b) => b.id)).size).toBe(tl.length);
    expect(songTimeAt(project, 6.5)).toBeCloseTo(2.5, 3);
  });

  it("Beat FX picks equally loud beats spread over the reel, not all at its start", () => {
    const times = Array.from({ length: 64 }, (_, i) => i * 0.5);
    const hits = planBeatHits(
      times.map((t, i) => ({ t, downbeat: i % 4 === 0, strength: 0.8 })),
      recipePreset("clean"),
      { from: 0, to: 32 },
    );
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.some((h) => h.t < 8)).toBe(true);
    expect(hits.some((h) => h.t > 24)).toBe(true);
  });
});

describe("trimming a main clip leaves a black gap (music and beats stay)", () => {
  const vid = { id: "v", kind: "video", duration: 20 } as Asset;
  const assets = { v: vid };
  const clip = (id: string, start: number, duration: number, sourceIn: number) => makeClip({ id, trackId: TRACK_IDS.main, type: "media", assetId: "v", start, duration, sourceIn });
  const song = makeClip({ id: "m", trackId: TRACK_IDS.music, type: "audio", assetId: "song", start: 0, duration: 12, sourceIn: 0 });
  const row = [clip("a", 0, 4, 0), clip("b", 4, 4, 4), clip("c", 8, 4, 8), song];

  it("a shorter end: only that clip changes, the rest keeps its place and footage", () => {
    const out = trimInPlace(row, "b", "end", 6, assets);
    const get = (id: string) => out.find((c) => c.id === id)!;
    expect(get("b").duration).toBeCloseTo(2, 3);
    expect(get("c").start).toBe(8);
    expect(get("c").sourceIn).toBe(8);
    expect(get("m")).toEqual(song);
  });

  it("a trimmed start leaves the gap before the clip", () => {
    const out = trimInPlace(row, "b", "start", 5, assets);
    const b = out.find((c) => c.id === "b")!;
    expect(b.start).toBeCloseTo(5, 3);
    expect(b.sourceIn).toBeCloseTo(5, 3);
    expect(b.start + b.duration).toBeCloseTo(8, 3);
  });

  it("a longer clip stops at its neighbour", () => {
    const gap = trimInPlace(row, "b", "end", 6, assets);
    const out = trimInPlace(gap, "b", "end", 10, assets);
    const b = out.find((c) => c.id === "b")!;
    expect(b.start + b.duration).toBeCloseTo(8, 3);
  });
});
