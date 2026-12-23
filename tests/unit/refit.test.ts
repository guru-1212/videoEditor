import { describe, expect, it } from "vitest";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, moveAndRefit, refitBeats, refitContext, trimAndRefit } from "@/lib/engine/refit";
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
    expect(byId(out, "fx2")?.start).toBe(1); // beat effects are on the song's beats: they stay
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

  it("with beat strength known, a cut lands on the drop instead of the nearest weak beat", () => {
    const strong = beats.map((t) => ({ t, strength: 0.1, downbeat: false }));
    // The drop is at 3.5: after deleting m2, m3 (starts at 1, wants 2 s) would end on the weak beat 3.0.
    const plain = deleteAndRefit(reel(), ["m2"], { ...o, strong });
    expect(byId(plain, "m3")!.start + byId(plain, "m3")!.duration).toBe(3);
    const withDrop = deleteAndRefit(reel(), ["m2"], { ...o, strong, anchors: [3.5] });
    expect(byId(withDrop, "m3")!.start + byId(withDrop, "m3")!.duration).toBe(3.5);
    for (const c of mainOf(withDrop)) expect(onBeat(c.start + c.duration)).toBe(true);
  });

  it("a clearly stronger downbeat a beat away wins over a weak nearest beat; a slightly stronger one does not", () => {
    const weak = beats.map((t) => ({ t, strength: 0.1, downbeat: false }));
    const withDown = weak.map((b) => (b.t === 3.5 ? { ...b, strength: 1, downbeat: true } : b));
    const slight = weak.map((b) => (b.t === 3.5 ? { ...b, strength: 0.3 } : b));
    const end = (strong: typeof weak) => {
      const out = deleteAndRefit(reel(), ["m2"], { ...o, strong });
      return byId(out, "m3")!.start + byId(out, "m3")!.duration;
    };
    expect(end(slight)).toBe(3);
    expect([3, 3.5]).toContain(end(withDown)); // never farther than a beat away
  });

  it("beat effects and lights stay on the song (they don't move with the clips); past the new end they go", () => {
    const clips = reel();
    const fx = clips.find((c) => c.id === "fx2")!;
    const fx3 = { ...fx, id: "fx3", start: 3.5, gen: { seed: "s", slot: 2 } };
    const light = { ...fx, id: "li", trackId: TRACK_IDS.light, start: 2.6 };
    const fx4 = { ...fx, id: "fx4", start: 4.55, gen: { seed: "s", slot: 3 } };
    const out = deleteAndRefit([...clips, fx3, light, fx4], ["m2"], o);
    expect(byId(out, "fx3")?.start).toBe(3.5);
    expect(byId(out, "li")?.start).toBe(2.6);
    expect(byId(out, "fx4")).toBeUndefined(); // the reel now ends at 4 s
  });

  it("refitContext reads beat strength and the song's sections", () => {
    const project = {
      beats: [{ time: 10, strength: 0.9, downbeat: true }, { time: 10.5, strength: 0.2, downbeat: false }, { time: 9, strength: 1, downbeat: true }],
      clips: reel(),
      audioAssetId: "song",
      generation: null,
      analysis: { sections: [{ start: 0 }, { start: 12 }] },
    };
    const ctx = refitContext(project, assets);
    expect(ctx.beats).toEqual([0, 0.5]);
    expect(ctx.strong?.[0]).toEqual({ t: 0, strength: 0.9, downbeat: true });
    expect(ctx.anchors).toEqual([2]);
  });
});

describe('re-fit with media order "Continue video"', () => {
  const assets: Record<string, Asset> = { long: video("long", 10), b: video("b", 20) };
  const on = { beats, assets, continueVideo: true };
  /** One 10 s video played on in five 2 s pieces (the last one to its end), then another video. */
  function played(): Clip[] {
    const pieces = [0, 1, 2, 3, 4].map((i) => makeClip({ id: `p${i + 1}`, trackId: TRACK_IDS.main, type: "media", assetId: "long", start: i * 2, duration: 2, sourceIn: i * 2 }));
    return [...pieces, makeClip({ id: "next", trackId: TRACK_IDS.main, type: "media", assetId: "b", start: 10, duration: 1, sourceIn: 3 })];
  }
  const rows = (clips: Clip[]) => mainOf(clips).map((c) => [c.id, c.start, c.duration, c.sourceIn]);
  /** Every piece of the long video starts where the one before it stopped. */
  const playsOn = (clips: Clip[]) => {
    const p = mainOf(clips).filter((c) => c.assetId === "long");
    for (let i = 1; i < p.length; i++) expect(p[i].sourceIn).toBeCloseTo(p[i - 1].sourceIn + p[i - 1].duration, 3);
  };

  it("a shorter end moves the cut: the next pieces play on from it and the video still plays to its end", () => {
    const out = trimAndRefit(played(), "p2", "end", 3, on);
    expect(rows(out)).toEqual([
      ["p1", 0, 2, 0],
      ["p2", 2, 1, 2],
      ["p3", 3, 2, 3],
      ["p4", 5, 2, 5],
      ["p5", 7, 3, 7],
      ["next", 10, 1, 3],
    ]);
    playsOn(out);
  });

  it("other media orders keep each clip's own part of the video", () => {
    const out = trimAndRefit(played(), "p2", "end", 3, o);
    expect(byId(out, "p3")?.sourceIn).toBe(4);
  });

  it("a trimmed start cuts that footage away; the pieces after it still play on", () => {
    const out = trimAndRefit(played(), "p3", "start", 5, on);
    expect(rows(out).slice(2, 4)).toEqual([
      ["p3", 4, 1, 5],
      ["p4", 5, 2, 6],
    ]);
  });

  it("a deleted piece stays gone (the next one doesn't go back to show it)", () => {
    const out = deleteAndRefit(played(), ["p3"], on);
    expect(byId(out, "p4")).toMatchObject({ start: 4, sourceIn: 6 });
  });

  it("a longer end takes footage from the next pieces; a piece left with none is dropped", () => {
    const out = trimAndRefit(played(), "p1", "end", 5, on);
    expect(rows(out)).toEqual([
      ["p1", 0, 5, 0],
      ["p2", 5, 2, 5],
      ["p3", 7, 2, 7],
      ["p4", 9, 1, 9],
      ["next", 10, 1, 3],
    ]);
  });

  it("is on when the project's media order is Continue video", () => {
    const p = { beats: [], clips: [], audioAssetId: null, generation: null, analysis: null };
    expect(refitContext({ ...p, style: { orderMode: "continue" } }, {}).continueVideo).toBe(true);
    expect(refitContext({ ...p, style: { orderMode: "smart" } }, {}).continueVideo).toBe(false);
  });
});
