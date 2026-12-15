import { describe, expect, it } from "vitest";
import { sourceSpan } from "@/lib/engine/keyframes";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, slowAndStretch, trimAndRefit } from "@/lib/engine/refit";
import { applySpeedEdit } from "@/lib/engine/speed";
import type { Asset, Clip } from "@/lib/engine/types";

// 120 BPM: a beat every 0.5 s.
const beats = Array.from({ length: 80 }, (_, i) => i * 0.5);
const video = (id: string): Asset => ({ id, kind: "video", name: id, duration: 20, status: "ready", files: { original: `assets/${id}/o.mp4` } }) as unknown as Asset;
const assets: Record<string, Asset> = { a: video("a"), song: { id: "song", kind: "audio", duration: 60 } as unknown as Asset };
const o = { beats, assets, drop: 4 };

/** Six clips of 2 beats (1 s) each, a grade over the reel and a song. The drop is at 4 s. */
function reel(): Clip[] {
  return [
    ...[0, 1, 2, 3, 4, 5].map((i) => makeClip({ id: `m${i + 1}`, trackId: TRACK_IDS.main, type: "media", assetId: "a", start: i, duration: 1, sourceIn: i })),
    makeClip({ id: "grade", trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 6 }),
    makeClip({ id: "song", trackId: TRACK_IDS.music, type: "audio", assetId: "song", start: 0, duration: 6 }),
  ];
}
const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((x, y) => x.start - y.start);
const ok = (r: ReturnType<typeof slowAndStretch>) => {
  if ("error" in r) throw new Error(r.error);
  return r.clips;
};
const zooming = (c: Clip) => {
  c.motion = { preset: "zoomIn", intensity: 1 };
  c.keyframes = buildMotionKeyframes(c.motion, { duration: c.duration, seed: c.id });
  return c;
};

describe("slow motion that makes the clip longer", () => {
  it("doubles the beats, shows the same video, and moves the later clips along", () => {
    const out = ok(slowAndStretch(reel(), ["m1", "m2"], "longer", o));
    expect(main(out).map((c) => [c.start, c.duration])).toEqual([[0, 2], [2, 2], [4, 1], [5, 1], [6, 1], [7, 1]]);
    expect(sourceSpan(main(out)[0])).toBeCloseTo(1, 2);
    expect(main(out)[1].sourceIn).toBe(1);
    const song = out.find((c) => c.id === "song")!;
    const grade = out.find((c) => c.id === "grade")!;
    expect([song.duration, grade.duration]).toEqual([8, 8]);
  });

  it("a first clip with a lead-in before the first beat still ends on a beat, about twice as long", () => {
    // Beats start at 0.4 s: the first clip (0 to 1.4) is 0.8 beats of lead-in and 2 beats.
    const late = { ...o, beats: beats.map((b) => b + 0.4) };
    const clips = reel().map((c) => (c.id === "m1" ? { ...c, duration: 1.4 } : c.trackId === TRACK_IDS.main ? { ...c, start: c.start + 0.4 } : c));
    const first = main(ok(slowAndStretch(clips, ["m1"], "longer", late)))[0];
    expect(first.duration).toBeCloseTo(2.9, 2);
  });

  it("keeps the drop: the clips before it give up the time", () => {
    const out = ok(slowAndStretch(reel(), ["m1"], "keepDrop", o));
    const m = main(out);
    expect(m.map((c) => c.duration)).toEqual([2, 0.5, 0.5, 1, 1, 1]);
    expect(m[4].start).toBe(4);
    expect(out.find((c) => c.id === "song")!.duration).toBe(6);
  });

  it("says why when it can't", () => {
    expect(slowAndStretch(reel(), ["m1", "m2", "m3"], "keepDrop", o)).toHaveProperty("error");
    expect(slowAndStretch(reel(), ["m5"], "keepDrop", o)).toHaveProperty("error");
    const once = ok(slowAndStretch(reel(), ["m1"], "longer", o));
    expect(slowAndStretch(once, ["m1"], "longer", o)).toHaveProperty("error");
  });
});

describe("slow motion survives later edits", () => {
  const slowed = () => reel().map((c) => (c.id === "m2" ? applySpeedEdit(zooming(c), "slowmo", 20) : c));
  const speeds = (clips: Clip[]) => clips.find((c) => c.id === "m2")!.keyframes.speed?.map((k) => k.v);

  it("trim on a zooming clip", () => {
    const out = trimAndRefit(slowed(), "m2", "end", 3, o);
    expect(speeds(out)).toEqual([0.5, 0.5]);
    expect(out.find((c) => c.id === "m2")!.duration).toBe(2);
  });

  it("delete of an earlier clip", () => {
    expect(speeds(deleteAndRefit(slowed(), ["m1"], o))).toEqual([0.5, 0.5]);
  });
});
