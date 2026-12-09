import { describe, expect, it } from "vitest";
import { makeClip } from "@/lib/engine/project";
import {
  clearRange,
  deleteClips,
  duplicateClips,
  moveClip,
  normalizeTransitions,
  snap,
  snapPoints,
  splitClip,
  swapContent,
  trimEnd,
  trimStart,
} from "@/lib/engine/timeline-ops";
import type { Asset, Clip } from "@/lib/engine/types";

const clip = (id: string, start: number, duration: number, extra: Partial<Clip> = {}) =>
  makeClip({ id, trackId: "v1", type: "media", start, duration, assetId: `a-${id}`, ...extra });

const video: Asset = {
  id: "vid",
  kind: "video",
  name: "v",
  mime: "video/mp4",
  ext: "mp4",
  size: 1,
  createdAt: "",
  folder: null,
  order: 0,
  status: "ready",
  duration: 10,
  files: { original: "" },
};

describe("timeline operations", () => {
  it("splits a clip into two that cover the same span, carrying source offsets", () => {
    const c = clip("a", 2, 4, { sourceIn: 1, speed: 2 });
    const [l, r] = splitClip(c, 3);
    expect(l.start).toBe(2);
    expect(l.duration).toBe(1);
    expect(r.start).toBe(3);
    expect(r.duration).toBe(3);
    expect(r.sourceIn).toBeCloseTo(3); // 1 + 1s * 2x
    expect(r.id).not.toBe(c.id);
    expect(r.transitionIn).toBeNull();
  });

  it("trims start and end, never revealing video before 0 or after its end", () => {
    const c = clip("a", 5, 4, { sourceIn: 1, assetId: "vid" });
    const t1 = trimStart(c, 3, video); // would need sourceIn -1
    expect(t1.start).toBeCloseTo(4);
    expect(t1.sourceIn).toBeCloseTo(0);
    const t2 = trimEnd(c, 30, video);
    expect(t2.sourceIn + t2.duration).toBeCloseTo(10);
  });

  it("moving onto another clip overwrites the overlapped part", () => {
    const clips = [clip("a", 0, 2), clip("b", 2, 2), clip("c", 4, 2)];
    const out = moveClip(clips, "c", 1);
    const a = out.find((x) => x.id === "a")!;
    const c = out.find((x) => x.id === "c")!;
    expect(c.start).toBe(1);
    expect(a.duration).toBe(1);
    const b = out.find((x) => x.id === "b")!;
    expect([b.start, b.duration]).toEqual([3, 1]); // overlapped head trimmed
  });

  it("clearRange splits a clip that spans the range", () => {
    const out = clearRange([clip("a", 0, 10)], "v1", 3, 5);
    expect(out.length).toBe(2);
    expect(out.map((c) => [c.start, c.duration])).toEqual([
      [0, 3],
      [5, 5],
    ]);
  });

  it("delete with extend keeps later cuts in place", () => {
    const clips = [clip("a", 0, 2), clip("b", 2, 2), clip("c", 4, 2)];
    const out = deleteClips(clips, ["b"], "extend");
    expect(out.find((x) => x.id === "a")!.duration).toBe(4);
    expect(out.find((x) => x.id === "c")!.start).toBe(4);
  });

  it("delete with ripple closes the gap", () => {
    const out = deleteClips([clip("a", 0, 2), clip("b", 2, 2), clip("c", 4, 2)], ["b"], "ripple");
    expect(out.find((x) => x.id === "c")!.start).toBe(2);
  });

  it("duplicate inserts after the clip and ripples later clips", () => {
    const { clips, newIds } = duplicateClips([clip("a", 0, 2), clip("b", 2, 2)], ["a"]);
    const copy = clips.find((c) => c.id === newIds[0])!;
    expect(copy.start).toBe(2);
    expect(copy.assetId).toBe("a-a");
    expect(clips.find((c) => c.id === "b")!.start).toBe(4);
  });

  it("swap exchanges content but keeps time slots", () => {
    const clips = [clip("a", 0, 1), clip("b", 1, 3)];
    const out = swapContent(clips, "a", "b");
    expect(out[0].assetId).toBe("a-b");
    expect(out[0].start).toBe(0);
    expect(out[0].duration).toBe(1);
    expect(out[1].assetId).toBe("a-a");
  });

  it("normalizes transitions longer than their clips", () => {
    const clips = [clip("a", 0, 1), clip("b", 1, 1, { transitionIn: { type: "crossfade", duration: 5, easing: "linear" } })];
    const out = normalizeTransitions(clips);
    expect(out[1].transitionIn!.duration).toBeLessThanOrEqual(0.9 + 1e-6);
  });

  it("snaps to beats and clip edges within a threshold", () => {
    const pts = snapPoints({ beats: [0.5, 1, 1.5], clips: [clip("a", 0, 2.2)], useBeats: true, useClips: true });
    expect(snap(1.04, pts, 0.1).t).toBe(1);
    expect(snap(2.15, pts, 0.1).t).toBeCloseTo(2.2);
    expect(snap(3, pts, 0.1).snapped).toBeNull();
  });
});
