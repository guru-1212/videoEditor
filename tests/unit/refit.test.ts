import { describe, expect, it } from "vitest";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, moveAndRefit, refitBeats, trimAndRefit } from "@/lib/engine/refit";
import type { Asset, Clip } from "@/lib/engine/types";

// 120 BPM: a beat every 0.5 s.
const beats = Array.from({ length: 80 }, (_, i) => i * 0.5);
const video = (id: string, duration: number): Asset => ({ id, kind: "video", name: id, duration, status: "ready", files: { original: `assets/${id}/o.mp4` } }) as unknown as Asset;
const assets: Record<string, Asset> = { a: video("a", 20), b: video("b", 20), c: video("c", 20), short: video("short", 1.2) };
const o = { beats, assets };

/** Main row of 1 s, 1.5 s, 2 s, 1 s shots on the beats, text on the third, a song under all. */
function reel(): Clip[] {
  const main = [
    makeClip({ id: "m1", trackId: TRACK_IDS.main, type: "media", assetId: "a", start: 0, duration: 1 }),
    makeClip({ id: "m2", trackId: TRACK_IDS.main, type: "media", assetId: "b", start: 1, duration: 1.5, sourceIn: 3 }),
    makeClip({ id: "m3", trackId: TRACK_IDS.main, type: "media", assetId: "c", start: 2.5, duration: 2 }),
    makeClip({ id: "m4", trackId: TRACK_IDS.main, type: "media", assetId: "a", start: 4.5, duration: 1, sourceIn: 5 }),
  ];
  return [
    ...main,
    makeClip({ id: "t3", trackId: TRACK_IDS.text, type: "text", start: 2.7, duration: 1.2 }),
    makeClip({ id: "fx2", trackId: TRACK_IDS.fx, type: "fx", start: 1, duration: 0.3, gen: { seed: "s", slot: 1 } }),
    makeClip({ id: "lyr", trackId: TRACK_IDS.text, type: "text", start: 1.2, duration: 1, gen: { seed: "s", slot: -1, reason: "lyrics" } }),
    makeClip({ id: "grade", trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 5.5 }),
    makeClip({ id: "song", trackId: TRACK_IDS.music, type: "audio", assetId: "song", start: 0, duration: 5.5, sourceIn: 10 }),
  ];
}
const mainOf = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((x, y) => x.start - y.start);
const byId = (clips: Clip[], id: string) => clips.find((c) => c.id === id);
const onBeat = (t: number) => Math.abs(t * 2 - Math.round(t * 2)) < 1e-6;

describe("re-fit the main row", () => {
  it("delete: later clips move up, stay on the beats, and their text follows", () => {
    const out = deleteAndRefit(reel(), ["m2"], o);
    const main = mainOf(out);
    expect(main.map((c) => [c.id, c.start, c.duration])).toEqual([
      ["m1", 0, 1],
      ["m3", 1, 2],
      ["m4", 3, 1],
    ]);
    for (const c of main) expect(onBeat(c.start + c.duration)).toBe(true);
    expect(byId(out, "t3")?.start).toBe(1.2); // was 0.2 s into m3, still is
    expect(byId(out, "fx2")).toBeUndefined(); // the deleted shot's auto effect goes with it
    expect(byId(out, "lyr")?.start).toBe(1.2); // lyrics stay with the song
  });

  it("delete: the song and long layers end with the last clip, with a fade (no black end)", () => {
    const out = deleteAndRefit(reel(), ["m2"], o);
    const song = byId(out, "song")!;
    expect(song.start + song.duration).toBe(4);
    expect(song.fadeOut).toBeGreaterThan(0);
    expect(byId(out, "grade")?.duration).toBe(4);
  });

  it("reorder: the moved clip plays at its new place and everything is on the beats", () => {
    const out = moveAndRefit(reel(), ["m4"], 1, o);
    expect(mainOf(out).map((c) => c.id)).toEqual(["m1", "m4", "m2", "m3"]);
    expect(mainOf(out).map((c) => c.start)).toEqual([0, 1, 2, 3.5]);
    expect(byId(out, "t3")?.start).toBe(3.7); // follows m3
    expect(byId(out, "song")!.duration).toBe(5.5);
  });

  it("trim at the playhead: the clip keeps its place, shows less, and the rest move up", () => {
    const start = trimAndRefit(reel(), "m3", "start", 3.5, o);
    const m3 = byId(start, "m3")!;
    expect([m3.start, m3.duration, m3.sourceIn]).toEqual([2.5, 1, 1]);
    expect(byId(start, "m4")?.start).toBe(3.5);

    const endCut = trimAndRefit(reel(), "m2", "end", 1.9, o);
    // 0.9 s wanted: the cut lands on the nearest beat (2.0).
    expect(byId(endCut, "m2")?.duration).toBe(1);
    expect(byId(endCut, "m3")?.start).toBe(2);
  });

  it("a video never runs past its end: the cut goes to the last beat it reaches", () => {
    const clips = [
      makeClip({ id: "s", trackId: TRACK_IDS.main, type: "media", assetId: "short", start: 0, duration: 1 }),
      makeClip({ id: "n", trackId: TRACK_IDS.main, type: "media", assetId: "a", start: 1, duration: 1 }),
      makeClip({ id: "x", trackId: TRACK_IDS.main, type: "media", assetId: "b", start: 2, duration: 1.3 }),
    ];
    const out = moveAndRefit(clips, ["x"], 0, o);
    // x (1.3 s) is snapped to 1.5; the short video (1.2 s of footage) then ends on 2.5 (1 s), not later.
    expect(mainOf(out).map((c) => [c.id, c.start, c.duration])).toEqual([
      ["x", 0, 1.5],
      ["s", 1.5, 1],
      ["n", 2.5, 1],
    ]);
  });

  it("locked clips keep their place", () => {
    const clips = reel().map((c) => (c.id === "m4" ? { ...c, locked: true } : c));
    const out = deleteAndRefit(clips, ["m2"], o);
    expect(byId(out, "m4")?.start).toBe(4.5);
    // m3 stretches to meet it, so there is no hole.
    const m3 = byId(out, "m3")!;
    expect(m3.start + m3.duration).toBe(4.5);
  });

  it("beats come from the song's place on the timeline", () => {
    const project = { beats: [{ time: 10 }, { time: 10.5 }, { time: 9 }], clips: reel(), audioAssetId: "song", generation: null };
    expect(refitBeats(project)).toEqual([0, 0.5]);
  });
});
