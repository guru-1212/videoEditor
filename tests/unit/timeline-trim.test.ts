import { describe, expect, it } from "vitest";
import { familyOf, pasteSettings, restValue, setProp } from "@/lib/engine/clip-settings";
import { sourceTimeAt } from "@/lib/engine/keyframes";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { setLengths, trimClips, type RefitOptions } from "@/lib/engine/refit";
import { trimStart } from "@/lib/engine/timeline-ops";
import type { Asset, Clip } from "@/lib/engine/types";

const video = (id: string): Asset => ({ id, kind: "video", name: id, duration: 10, status: "ready", files: { original: "" } }) as unknown as Asset;
const assets: Record<string, Asset> = { a: video("a"), b: video("b") };
// 120 BPM, with every 4th beat much stronger: the kind of beats that pulled a trim away from the finger.
const beats = Array.from({ length: 60 }, (_, i) => i * 0.5);
const strong = beats.map((t, i) => ({ t, strength: i % 4 ? 0.5 : 0.9, downbeat: i % 4 === 0 }));
const snapOn = (): RefitOptions => ({ beats, strong, assets });
const snapOff = (): RefitOptions => ({ beats, strong, assets, exact: true });

const main = (id: string, start: number, duration: number, x: Partial<Clip> = {}) => makeClip({ id, trackId: TRACK_IDS.main, type: "media", assetId: "a", start, duration, sourceIn: 2, ...x });
const reel = () => [main("A", 0, 3), main("B", 3, 3, { assetId: "b" }), main("P", 6, 2, { assetId: undefined })];
const at = (clips: Clip[], id: string) => clips.find((c) => c.id === id)!;
const place = (clips: Clip[], id: string) => [at(clips, id).start, at(clips, id).duration, at(clips, id).sourceIn];

describe("dragging a clip's edge", () => {
  it("beat snap off: the clip ends exactly where the finger lets go, and the next clips keep their length", () => {
    const out = trimClips(reel(), ["A"], "end", -0.7, snapOff);
    expect(place(out, "A")).toEqual([0, 2.3, 2]);
    expect(place(out, "B")).toEqual([2.3, 3, 2]);
    expect(at(out, "P").start).toBe(5.3);
  });

  it("beat snap off: a trimmed start plays from exactly that moment", () => {
    const out = trimClips(reel(), ["B"], "start", 0.7, snapOff);
    expect(place(out, "B")).toEqual([3, 2.3, 2.7]);
    expect(at(out, "P").start).toBe(5.3);
  });

  it("beat snap on: it lands on the beat nearest to the finger, not on a stronger one further away", () => {
    expect(at(trimClips(reel(), ["A"], "end", -0.7, snapOn), "A").duration).toBe(2.5);
    expect(at(trimClips(reel(), ["A"], "end", -1.4, snapOn), "A").duration).toBe(1.5);
  });

  it("the first clip of the reel can show more of its video at the start", () => {
    const out = trimClips(reel(), ["A"], "start", -0.5, snapOff);
    expect(place(out, "A")).toEqual([0, 3.5, 1.5]);
    expect(at(out, "B").start).toBe(3.5);
  });

  it("dragged past the shortest length, the edge stops there instead of jumping back", () => {
    expect(at(trimClips(reel(), ["A"], "end", -9, snapOff), "A").duration).toBeCloseTo(0.16, 2);
    expect(at(trimClips(reel(), ["B"], "start", 9, snapOff), "B").duration).toBeCloseTo(0.16, 2);
  });

  it("several clips: each one's edge moves by the same time", () => {
    const out = trimClips(reel(), ["A", "B", "P"], "end", -0.4, snapOff);
    expect(["A", "B", "P"].map((id) => [at(out, id).start, at(out, id).duration])).toEqual([
      [0, 2.6],
      [2.6, 2.6],
      [5.2, 1.6],
    ]);
  });

  it("a locked clip is left alone", () => {
    const clips = reel().map((c) => (c.id === "A" ? { ...c, locked: true } : c));
    expect(trimClips(clips, ["A"], "end", -1, snapOff)).toEqual(clips);
  });

  it("on the overlay row an edge stops at the clip next to it", () => {
    const row = [main("O1", 0.5, 1, { trackId: TRACK_IDS.overlay }), main("O2", 2, 1.5, { trackId: TRACK_IDS.overlay })];
    expect(at(trimClips(row, ["O1"], "end", 2, snapOff), "O1").duration).toBe(1.5);
    expect(at(trimClips(row, ["O2"], "start", -2, snapOff), "O2").start).toBe(1.5);
    expect(at(setLengths(row, ["O1"], 5, snapOff), "O1").duration).toBe(1.5);
  });

  it("the same length for several clips", () => {
    const out = setLengths(reel(), ["A", "B", "P"], 1.25, snapOff);
    expect(["A", "B", "P"].map((id) => [at(out, id).start, at(out, id).duration])).toEqual([
      [0, 1.25],
      [1.25, 1.25],
      [2.5, 1.25],
    ]);
  });
});

describe("trimming the start of a clip with its own speed or motion", () => {
  const speed = [
    { id: "k1", t: 0, v: 0.4, easing: "linear" as const },
    { id: "k2", t: 3, v: 0.4, easing: "linear" as const },
  ];
  it("slow motion: it starts at the picture that was playing there", () => {
    expect(trimStart(main("S", 0, 3, { keyframes: { speed } }), 1, assets.a).sourceIn).toBeCloseTo(2.4, 2);
  });
  it("a speed ramp plays the rest of the footage as before", () => {
    const c = main("S", 0, 3, { keyframes: { speed: [speed[0], { ...speed[1], v: 3 }] } });
    const cut = trimStart(c, 1, assets.a);
    for (const t of [0, 0.7, 2]) expect(sourceTimeAt(cut, t)).toBeCloseTo(sourceTimeAt(c, t + 1), 1);
  });
  it("a motion preset spans the new length and keeps the slow motion", () => {
    const c = main("S", 0, 3, { keyframes: { speed }, motion: { preset: "zoomIn", intensity: 1 } });
    const cut = trimStart(c, 1, assets.a);
    expect(Math.max(...cut.keyframes.scaleX!.map((k) => k.t))).toBeCloseTo(2, 2);
    expect(cut.keyframes.speed!.map((k) => k.t)).toEqual([-1, 2]);
  });
  it("can't show the video before its first frame", () => {
    const cut = trimStart(main("S", 6, 3, { keyframes: { speed } }), 0, assets.a);
    expect(cut.sourceIn).toBe(0);
    expect(cut.start).toBeCloseTo(1, 2); // 2 s of video at 0.4× is 5 s
  });
});

describe("one setting on many clips", () => {
  const zoom = [
    { id: "a", t: 0, v: 1, easing: "linear" as const },
    { id: "b", t: 3, v: 1.5, easing: "linear" as const },
  ];
  it("a still clip simply takes the value and keeps its motion preset", () => {
    const c = setProp(main("A", 0, 3, { motion: { preset: "panLeft", intensity: 1 }, keyframes: { x: zoom } }), "opacity", 0.4);
    expect(c.transform.opacity).toBe(0.4);
    expect(c.motion?.preset).toBe("panLeft");
  });
  it("a moving clip keeps its move, only bigger", () => {
    const c = setProp(main("A", 0, 3, { keyframes: { scaleX: zoom } }), "scaleX", 2);
    expect(c.keyframes.scaleX!.map((k) => k.v)).toEqual([2, 3]);
    expect(restValue(c, "scaleX")).toBe(2);
  });
  it("a clip that fades in keeps its fade when made half visible", () => {
    const c = setProp(main("A", 0, 3, { keyframes: { opacity: [{ ...zoom[0], v: 0 }, { ...zoom[1], v: 1 }] } }), "opacity", 0.5);
    expect(c.keyframes.opacity!.map((k) => k.v)).toEqual([0, 0.5]);
  });
  it("at the playhead it sets a keyframe", () => {
    const c = setProp(main("A", 0, 3, { keyframes: { scaleX: zoom } }), "scaleX", 2, 1.5);
    expect(c.keyframes.scaleX!.map((k) => [k.t, k.v])).toEqual([[0, 1], [1.5, 2], [3, 1.5]]);
  });
});

describe("copy a clip's settings and paste them", () => {
  const styled = main("A", 0, 3, { look: "noir", volume: 0.3, effects: [{ id: "e1", type: "glow", enabled: true, amount: 0.7 }], motion: { preset: "zoomIn", intensity: 1.2 } });
  it("takes the look, sound, effects and motion, and keeps its own video, place and length", () => {
    const out = pasteSettings(styled, main("B", 3, 1, { assetId: "b", sourceIn: 5 }));
    expect(out).toMatchObject({ id: "B", assetId: "b", start: 3, duration: 1, sourceIn: 5, look: "noir", volume: 0.3 });
    expect(out.effects[0]).toMatchObject({ type: "glow", amount: 0.7 });
    expect(out.effects[0].id).not.toBe("e1");
    expect(Math.max(...out.keyframes.scaleX!.map((k) => k.t))).toBeCloseTo(1, 2);
  });
  it("a text keeps its own words", () => {
    const text = (id: string, content: string, color: string) => {
      const c = makeClip({ id, trackId: TRACK_IDS.text, type: "text", start: 0, duration: 1 });
      return { ...c, text: { ...c.text!, content, color } } as Clip;
    };
    expect(pasteSettings(text("1", "Hello", "#ff0000"), text("2", "World", "#ffffff")).text).toMatchObject({ content: "World", color: "#ff0000" });
  });
  it("nothing is pasted between different kinds of clips", () => {
    const song = makeClip({ id: "m", trackId: TRACK_IDS.music, type: "audio", start: 0, duration: 5 });
    expect(familyOf(song)).toBe("sound");
    expect(pasteSettings(styled, song)).toBe(song);
  });
});
