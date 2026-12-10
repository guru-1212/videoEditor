import { describe, expect, it } from "vitest";
import { buildReferenceTemplate, detectEvents, HIST_BINS, type RefFrame, type RefMusic } from "@/lib/engine/reference";
import { fitToTempo, findStyle, setUserStyles, styleOf, STYLES } from "@/lib/engine/styles";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { Rng } from "@/lib/engine/random";
import type { AnalysisBeat } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

/** A made-up reel: shots of different colours, cut at `cuts`, with optional white flashes. */
function fakeScan(o: { duration: number; cuts: number[]; fps?: number; flashes?: number[]; fadeBlack?: number[]; motion?: number; seed?: string }) {
  const fps = o.fps ?? 30;
  const rng = new Rng(o.seed ?? "scan");
  const palettes = Array.from({ length: o.cuts.length + 1 }, () => {
    const h = new Array(HIST_BINS).fill(0);
    for (let k = 0; k < 4; k++) h[rng.int(0, HIST_BINS - 1)] += rng.range(0.5, 1);
    const sum = h.reduce((a, b) => a + b, 0);
    return { hist: h.map((v) => v / sum), y: rng.range(0.25, 0.7), r: rng.range(0.3, 0.8), g: rng.range(0.2, 0.6), b: rng.range(0.2, 0.6) };
  });
  const frames: RefFrame[] = [];
  let prevShot = 0;
  for (let i = 0; i * (1 / fps) < o.duration; i++) {
    const t = i / fps;
    const shot = o.cuts.filter((c) => c <= t + 1e-9).length;
    const p = palettes[shot];
    const hist = p.hist.map((v) => Math.max(0, v + rng.range(-0.004, 0.004)));
    const s = hist.reduce((a, b) => a + b, 0);
    let y = p.y + rng.range(-0.01, 0.01);
    if (o.flashes?.some((f) => t >= f && t < f + 0.07)) y = 0.97;
    if (o.fadeBlack?.some((f) => Math.abs(t - f) < 0.07)) y = 0.02;
    else if (o.fadeBlack?.some((f) => Math.abs(t - f) < 0.3)) y = Math.min(y, 0.02 + Math.abs(t - (o.fadeBlack!.find((f) => Math.abs(t - f) < 0.3) ?? t)) * 1.5);
    const cutHere = shot !== prevShot;
    prevShot = shot;
    frames.push({
      t,
      y,
      ySd: 0.2,
      r: p.r,
      g: p.g,
      b: p.b,
      sat: 0.3,
      diff: cutHere ? rng.range(0.2, 0.35) : (o.motion ?? 0.015) * rng.range(0.6, 1.4),
      bars: 0,
      hist: hist.map((v) => v / s),
    });
  }
  return { duration: o.duration, frames };
}

function fakeMusic(bpm: number, duration: number, dropAt?: number): RefMusic {
  const period = 60 / bpm;
  const beats: AnalysisBeat[] = [];
  for (let t = 0, k = 0; t < duration; t += period, k++) {
    beats.push({ time: Math.round(t * 1000) / 1000, strength: k % 4 === 0 ? 1 : 0.6, isDownbeat: k % 4 === 0, bar: Math.floor(k / 4), beatInBar: k % 4, type: k % 4 === 0 ? "strong" : "weak" });
  }
  const sections = dropAt
    ? [
        { start: 0, end: dropAt, label: "build", energy: 0.35 },
        { start: dropAt, end: duration, label: "drop", energy: 0.85 },
      ]
    : [{ start: 0, end: duration, label: "verse", energy: 0.5 }];
  return { bpm, beats, downbeats: beats.filter((b) => b.isDownbeat).map((b) => b.time), sections, energy: { hop: 0.5, values: Array.from({ length: Math.ceil(duration / 0.5) }, (_, i) => (dropAt && i * 0.5 >= dropAt ? 0.85 : 0.35)) } };
}

describe("reference reel → events", () => {
  it("finds every hard cut, to the frame", () => {
    const cuts = [0.9, 2.1, 3.0, 4.4, 5.5];
    const ev = detectEvents(fakeScan({ duration: 7, cuts }).frames);
    const found = ev.filter((e) => e.kind === "cut").map((e) => e.t);
    expect(found).toHaveLength(cuts.length);
    for (let k = 0; k < cuts.length; k++) expect(Math.abs(found[k] - cuts[k])).toBeLessThan(0.05);
  });

  it("tells a flash inside a shot from a cut, and a fade through black", () => {
    const ev = detectEvents(fakeScan({ duration: 8, cuts: [2, 5], flashes: [3.5], fadeBlack: [5] }).frames);
    expect(ev.filter((e) => e.kind === "flash")).toHaveLength(1);
    expect(ev.some((e) => e.kind === "fadeBlack" && Math.abs(e.t - 5) < 0.15)).toBe(true);
    expect(ev.filter((e) => e.kind === "cut")).toHaveLength(1);
  });

  it("does not see cuts in a busy but continuous shot", () => {
    const ev = detectEvents(fakeScan({ duration: 6, cuts: [], motion: 0.05 }).frames);
    expect(ev.filter((e) => e.kind === "cut" || e.kind === "whip")).toHaveLength(0);
  });
});

describe("reference reel → template", () => {
  const bpm = 120; // 0.5 s a beat

  it("measures the cutting in beats: 2-beat cuts until the drop, then every beat", () => {
    const drop = 8;
    const cuts: number[] = [];
    for (let t = 1; t < drop; t += 1) cuts.push(t); // every 2 beats
    for (let t = drop; t < 15; t += 0.5) cuts.push(t); // every beat
    const { preset, report } = buildReferenceTemplate(fakeScan({ duration: 15, cuts }), fakeMusic(bpm, 15, drop), { id: "my-test", name: "Test" });
    expect(report.inBeats).toBe(true);
    expect(report.onBeat).toBeGreaterThan(0.9);
    expect(report.reveal).toBeCloseTo(drop, 0);
    expect(preset.recipe?.intro).toEqual([2, 2]);
    expect(preset.recipe?.main).toEqual([1, 1]);
    expect(preset.recipe?.refBpm).toBe(120);
    expect(preset.beatSync).toBeGreaterThan(0.9);
  });

  it("recognises a held first shot (before → after)", () => {
    const cuts = [6];
    for (let t = 6.5; t < 14; t += 0.5) cuts.push(t);
    const { preset, report } = buildReferenceTemplate(fakeScan({ duration: 14, cuts }), fakeMusic(bpm, 14), { id: "my-hold", name: "Hold" });
    expect(report.holdIntro).toBe(true);
    expect(preset.recipe?.holdIntro).toBe(true);
    expect(preset.recipe?.main[0]).toBe(1);
  });

  it("keeps the shots in seconds when the video has no music", () => {
    const { preset, report } = buildReferenceTemplate(fakeScan({ duration: 10, cuts: [1.5, 3, 4.5, 6, 7.5] }), null, { id: "my-quiet", name: "Quiet" });
    expect(report.inBeats).toBe(false);
    expect(preset.recipe).toBeUndefined();
    expect(preset.pace.target).toBeCloseTo(1.5, 1);
    expect(report.warnings.join(" ")).toMatch(/No music/);
  });

  it("counts flashes as beat effects", () => {
    const cuts = [2, 4, 6, 8];
    const { preset } = buildReferenceTemplate(fakeScan({ duration: 10, cuts, flashes: [1, 3, 5, 7] }), fakeMusic(bpm, 10), { id: "my-fx", name: "Fx" });
    expect(preset.beatFx.flash ?? 0).toBeGreaterThan(0);
  });
});

describe("a reference template on the user's song", () => {
  const recipeStyle = { ...STYLES.hypeEdit, id: "my-fit" as const, recipe: { intro: [2, 2] as [number, number], main: [1, 2] as [number, number], refBpm: 128 } };

  it("cuts in half time on a much slower song and double time on a much faster one", () => {
    expect(fitToTempo(recipeStyle, 128).recipe).toEqual(recipeStyle.recipe);
    expect(fitToTempo(recipeStyle, 120).recipe).toEqual(recipeStyle.recipe); // close enough: same beats
    expect(fitToTempo(recipeStyle, 64).recipe?.intro).toEqual([1, 1]);
    expect(fitToTempo(recipeStyle, 256).recipe?.main).toEqual([2, 4]);
  });

  it("generates from the project's own copy, even after the template is deleted", () => {
    setUserStyles([]);
    const { project, assets } = fakeProject({ duration: 30, reelLength: 12 });
    project.style = { ...project.style, presetId: "my-fit", custom: recipeStyle };
    const res = generateReel(project, assets, { seed: "s", styleId: "my-fit", mode: "full" });
    expect(res.generation.styleId).toBe("my-fit");
    expect(res.clips.filter((c) => c.trackId === TRACK_IDS.main).length).toBeGreaterThan(3);
    expect(findStyle("my-fit")).toBeNull();
    expect(styleOf("my-fit").name).toBe("Deleted template");
    expect(findStyle("my-fit", recipeStyle)?.name).toBe(recipeStyle.name);
  });

  it("puts every cut on one of the song's beats", () => {
    const { project, assets } = fakeProject({ duration: 40, reelLength: 15 });
    project.style = { ...project.style, presetId: "my-fit", custom: recipeStyle };
    const res = generateReel(project, assets, { seed: "s2", styleId: "my-fit", mode: "full" });
    const songStart = res.generation.songStart;
    const starts = res.clips.filter((c) => c.trackId === TRACK_IDS.main && c.start > 0.01).map((c) => c.start + songStart);
    expect(starts.length).toBeGreaterThan(3);
    for (const t of starts) expect(project.beats.some((b) => Math.abs(b.time - t) < 0.02)).toBe(true);
  });

  it("registers saved templates for the pickers", () => {
    setUserStyles([recipeStyle]);
    expect(findStyle("my-fit")?.recipe?.refBpm).toBe(128);
    setUserStyles([]);
  });
});
