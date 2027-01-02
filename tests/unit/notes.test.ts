import { describe, expect, it } from "vitest";
import { markersFromAnalysis, createProject } from "@/lib/engine/project";
import { newSteps, songOf } from "@/lib/engine/beat-steps";
import { analyzeSamples } from "@/lib/local/analyzer";
import { resample } from "@/lib/local/analyzer/dsp";
import { findNotes } from "@/lib/local/analyzer/notes";
import { breaks, dance, film, guitar, piano, score, trap, type NoteSong } from "./note-songs";

const listen = (s: NoteSong) => findNotes(resample(s.x, s.sr, 22050), 22050);

describe("hearing every note", () => {
  it.each([
    ["dance", dance, 0.98],
    ["piano with ten notes a second", piano, 0.97],
    ["tabla and voice", film, 0.98],
    ["very fast drums", breaks, 0.95],
    ["trap with rolls", trap, 0.92],
    ["soft guitar", guitar, 0.98],
  ] as const)("%s: nearly all of them, at the right moment", (_, song, least) => {
    const s = song();
    const r = score(s, listen(s).map((n) => n.time));
    expect(r.recall).toBeGreaterThanOrEqual(least);
    expect(Math.abs(r.bias)).toBeLessThan(12);
    expect(r.late).toBeLessThan(26);
  });

  it("the ball lands on them, and hardly anywhere else", () => {
    for (const [song, least] of [[breaks, 0.95], [film, 0.98]] as const) {
      const s = song();
      const a = analyzeSamples(s.x, s.sr, { sensitivity: 0.5, manualBpm: null });
      const p = createProject("p", "t");
      p.analysis = a;
      p.beats = markersFromAnalysis(a);
      p.audioAssetId = "s";
      p.steps = { ...newSteps(), on: "auto" };
      const r = score(s, songOf(p, 0, s.seconds).hits.map((h) => h.t));
      expect(r.recall).toBeGreaterThanOrEqual(least);
      expect(r.wrong).toBeLessThan(6);
      expect(r.calm).toBeLessThan(3);
    }
  });

  it("silence, noise without starts and very short sounds", () => {
    expect(findNotes(new Float32Array(22050 * 3), 22050)).toEqual([]);
    expect(findNotes(new Float32Array(100), 22050)).toEqual([]);
    const tone = Float32Array.from({ length: 22050 * 6 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 330 * i) / 22050) * Math.min(1, i / 8000));
    expect(findNotes(tone, 22050).filter((n) => n.time > 0.6 && n.time < 5.8).length).toBeLessThan(3);
  });
});
