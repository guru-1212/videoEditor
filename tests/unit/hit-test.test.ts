import { beforeEach, describe, expect, it } from "vitest";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import type { Ctx } from "@/lib/engine/canvas";
import { clipAtPoint, clipBox, inBox } from "@/lib/engine/hit-test";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import type { Asset, Clip } from "@/lib/engine/types";

// Only sizes are needed: every letter is half as wide as the text is high.
const ctx = {
  font: "",
  save() {},
  restore() {},
  measureText(this: { font: string }, s: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10);
    return { width: s.length * size * 0.5, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2 };
  },
} as unknown as Ctx;
const W = 1080;
const H = 1920;
const asset = { id: "a", kind: "video", name: "a", width: W, height: H, duration: 10, status: "ready", files: { original: "" } } as unknown as Asset;
const main = (id: string, start: number, duration: number, x: Partial<Clip> = {}) => makeClip({ id, trackId: TRACK_IDS.main, type: "media", assetId: "a", start, duration, ...x });
const words = (id: string, start: number, duration: number) => makeClip({ id, trackId: TRACK_IDS.text, type: "text", start, duration, text: { content: "HELLO", font: "Inter", size: 0.1, weight: 800, color: "#fff", align: "center", uppercase: false, letterSpacing: 0, shadow: false, animation: "none" } as Clip["text"] });
const base = () => createProject("p", "t");

describe("what is under a tap on the picture", () => {
  const small = main("O", 0, 4, { trackId: TRACK_IDS.overlay });
  small.transform = { ...small.transform, x: 0.25, y: 0.25, scaleX: 0.4, scaleY: 0.4 };
  const project = () => ({ ...base(), clips: [main("A", 0, 4), small, words("T", 1, 2)] });
  const at = (t: number, x: number, y: number) => clipAtPoint(ctx, project(), { a: asset }, t, x * W, y * H, W, H)?.id;

  it("the text when the words are tapped, else the overlay, else the main video", () => {
    expect(at(1.5, 0.5, 0.5)).toBe("T");
    expect(at(1.5, 0.8, 0.8)).toBe("O");
    expect(at(1.5, 0.1, 0.1)).toBe("A");
  });

  it("only what is on the picture at that moment", () => {
    expect(at(0.5, 0.45, 0.5)).toBe("A");
    expect(at(9, 0.5, 0.5)).toBeUndefined();
  });

  it("the box follows the clip's place, size and turn", () => {
    const b = clipBox(ctx, small, asset, 0, W, H)!;
    expect([b.x / W, b.y / H, b.w / W, b.h / H].map((v) => Math.round(v * 100) / 100)).toEqual([0.75, 0.75, 0.4, 0.4]);
    const turned = { x: 100, y: 100, w: 100, h: 20, angle: 90 };
    expect(inBox(turned, 100, 140)).toBe(true);
    expect(inBox(turned, 140, 100)).toBe(false);
  });
});

describe("Split at the white line", () => {
  const S = () => useEditor.getState();
  const load = (time: number, selection: string[]) => useEditor.setState({ project: { ...base(), clips: [main("A", 0, 3), main("B", 3, 3)] }, assets: { a: asset }, time, selection, notices: [] });
  const said = () => S().notices.map((n) => n.text).join();
  beforeEach(() => load(1.2, ["A"]));

  it("cuts the selected clip there and selects the part after the line", () => {
    cmd.splitAtPlayhead();
    const parts = S().project!.clips.filter((c) => c.start < 3);
    expect(parts.map((c) => [c.start, c.duration])).toEqual([[0, 1.2], [1.2, 1.8]]);
    expect(S().selection).toEqual([parts[1].id]);
  });

  it("nothing selected: cuts what is under the line and selects nothing", () => {
    load(4, []);
    cmd.splitAtPlayhead();
    expect(S().project!.clips).toHaveLength(3);
    expect(S().selection).toEqual([]);
  });

  it("says why when there is nothing to cut", () => {
    load(4, ["A"]);
    cmd.splitAtPlayhead();
    expect(S().project!.clips).toHaveLength(2);
    expect(said()).toMatch(/isn’t inside the selected clip/);
    load(9, []);
    cmd.splitAtPlayhead();
    expect(said()).toMatch(/Move the line over a clip/);
  });
});
