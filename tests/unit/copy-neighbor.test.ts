import { beforeEach, describe, expect, it } from "vitest";
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { fakeProject } from "../fixtures";

const clips = () => useEditor.getState().project!.clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);

describe("copy motion, look and effects from a neighbouring clip", () => {
  beforeEach(() => {
    const { project } = fakeProject();
    project.clips = [0, 3, 6, 9].map((t) => makeClip({ trackId: TRACK_IDS.main, type: "media", start: t, duration: 3 }));
    const first = project.clips[0];
    first.look = "bw";
    first.color = { ...first.color, contrast: 0.3 };
    first.motion = { preset: "zoomIn", intensity: 1.2 };
    first.effects = [{ id: "fx_a", type: "glow", enabled: true, amount: 0.7 }];
    project.clips[3].look = "warm";
    useEditor.setState({ project, selection: [] });
  });

  it("copies from the left clip onto the selected clip", () => {
    const [a, b] = clips();
    cmd.copyFromNeighbor(-1, [b.id]);
    const [, nb] = clips();
    expect(nb.look).toBe("bw");
    expect(nb.color.contrast).toBe(0.3);
    expect(nb.motion?.preset).toBe("zoomIn");
    expect(nb.motion?.intensity).toBe(1.2);
    expect(Object.keys(nb.keyframes).length).toBeGreaterThan(0);
    expect(nb.effects).toHaveLength(1);
    expect(nb.effects[0].type).toBe("glow");
    expect(nb.effects[0].id).not.toBe(a.effects[0].id);
  });

  it("carries the style along a run of selected clips", () => {
    const [, b, c] = clips();
    cmd.copyFromNeighbor(-1, [b.id, c.id]);
    const [, nb, nc, nd] = clips();
    expect(nb.look).toBe("bw");
    expect(nc.look).toBe("bw");
    expect(nc.motion?.preset).toBe("zoomIn");
    expect(nd.look).toBe("warm"); // not selected: unchanged
  });

  it("copies from the right clip, and leaves the last clip alone when there is none", () => {
    const [, , c, d] = clips();
    cmd.copyFromNeighbor(1, [c.id, d.id]);
    const [, , nc, nd] = clips();
    expect(nc.look).toBe("warm");
    expect(nc.motion).toBeNull();
    expect(nd.look).toBe("warm");
  });
});
