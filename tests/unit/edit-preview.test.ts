import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { useEditor } from "@/lib/editor/store";
import { fakeProject } from "../fixtures";

describe("edit preview", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const { project } = fakeProject();
    project.clips = [0, 3, 6, 9].map((t) => makeClip({ trackId: TRACK_IDS.main, type: "media", start: t, duration: 3 }));
    useEditor.setState({ project, time: 7, playing: false, editPreview: null });
  });
  afterEach(() => vi.useRealTimers());

  it("waits for edits to pause, then plays only the window around the edit", () => {
    const s = useEditor.getState();
    s.previewEdit({ at: 6, before: 2.5, after: 5.5, label: "a", plays: 1 });
    s.previewEdit({ at: 3, before: 2.5, after: 5.5, label: "b", plays: 1, stopAt: 3.8 });
    vi.advanceTimersByTime(300);
    expect(useEditor.getState().editPreview).toBeNull();
    vi.advanceTimersByTime(300);
    const st = useEditor.getState();
    expect(st.editPreview).toEqual({ from: 0.5, to: 8.5, at: 3.8, label: "b", plays: 1 });
    expect(st.time).toBe(0.5);
    expect(st.playing).toBe(true);
  });

  it("keeps the window inside the reel", () => {
    useEditor.getState().previewEdit({ at: 11, before: 1.2, after: 1.2, label: "t" });
    vi.advanceTimersByTime(500);
    const ep = useEditor.getState().editPreview!;
    expect(ep.from).toBeCloseTo(9.8);
    expect(ep.to).toBe(12);
    expect(ep.plays).toBe(2);
  });

  it("ends when the user seeks or presses play", () => {
    useEditor.getState().previewEdit({ at: 3, before: 1, after: 1, label: "t" });
    vi.advanceTimersByTime(500);
    useEditor.getState().setTime(10);
    expect(useEditor.getState().editPreview).toBeNull();
    useEditor.getState().previewEdit({ at: 3, before: 1, after: 1, label: "t" });
    vi.advanceTimersByTime(500);
    useEditor.getState().setPlaying(true);
    expect(useEditor.getState().editPreview).toBeNull();
  });
});
