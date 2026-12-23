import { describe, expect, it } from "vitest";
import { beatDb, bigHitTimes, groupCounts, loudGroupOf, planBeatHits, recipePreset, withGroupCount, type RecipeBeat } from "@/lib/engine/beat-recipe";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import type { BeatRecipe, Clip } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

/** 32 beats at 120 BPM; loudness cycles 0, -4, -8, -12 dB; kick, snare, kick, hat. */
function song(n = 32): RecipeBeat[] {
  return Array.from({ length: n }, (_, i) => ({
    t: Math.round(i * 0.5 * 1000) / 1000,
    db: [0, -4, -8, -12][i % 4],
    inst: (["kick", "snare", "kick", "hat"] as const)[i % 4],
    downbeat: i % 4 === 0,
    strength: 0.5,
  }));
}

const recipe = (patch: Partial<BeatRecipe>): BeatRecipe => ({ ...recipePreset("none"), busy: 1, gap: 0.1, ...patch });
const noOverlap = (hits: { t: number; duration: number }[]) => hits.every((h, i) => i === 0 || hits[i - 1].t + hits[i - 1].duration <= h.t + 1e-6);

describe("beat recipes: groups by dB", () => {
  it("puts each beat in its loudness group", () => {
    const lim = [-3, -6, -10];
    expect([0, -2.9, -3.5, -6.2, -9.9, -10.5, -30].map((d) => loudGroupOf(d, lim))).toEqual([0, 0, 1, 2, 2, 3, 3]);
    const c = groupCounts(song(), recipe({}));
    expect([c.get(0), c.get(1), c.get(2), c.get(3)]).toEqual([8, 8, 8, 8]);
  });

  it("gives each group its own effect, and none where it says none", () => {
    const hits = planBeatHits(song(), recipe({ loud: [{ fx: "flash" }, { fx: "zoomPunch" }, { fx: "none" }, { fx: "none" }] }));
    const at = new Map(song().map((b) => [b.t, b.db]));
    expect(hits.length).toBe(16);
    for (const h of hits) expect(h.kind).toBe(at.get(h.t) === 0 ? "flash" : "zoomPunch");
    expect(noOverlap(hits)).toBe(true);
  });

  it("louder beats hit harder", () => {
    const hits = planBeatHits(song(), recipe({ loud: [{ fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }] }));
    const by = (db: number) => hits.find((h) => song().find((b) => b.t === h.t)!.db === db)!.intensity;
    expect(by(0)).toBeGreaterThan(by(-4));
    expect(by(-4)).toBeGreaterThan(by(-12));
    const flat = planBeatHits(song(), recipe({ follow: false, loud: [{ fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }] }));
    expect(new Set(flat.map((h) => h.intensity)).size).toBe(1);
  });

  it("“How busy” keeps the loudest beats first, and the gap is respected", () => {
    const all = { loud: [{ fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }, { fx: "zoomPunch" }] } as Partial<BeatRecipe>;
    const few = planBeatHits(song(), recipe({ ...all, busy: 0.15 }));
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(10);
    expect(few.every((h) => song().find((b) => b.t === h.t)!.db === 0)).toBe(true);
    const spaced = planBeatHits(song(), recipe({ ...all, gap: 1.2 }));
    for (let i = 1; i < spaced.length; i++) expect(spaced[i].t - spaced[i - 1].t).toBeGreaterThanOrEqual(1.2 - 1e-6);
    expect(planBeatHits(song(), recipe({ ...all, busy: 0 }))).toEqual([]);
  });

  it("a random mix never repeats an effect twice in a row, and Shuffle changes it", () => {
    const mix = recipe({ loud: [{ fx: "mix", mix: ["flash", "zoomPunch", "shake"] }, { fx: "mix", mix: ["flash", "zoomPunch", "shake"] }, { fx: "none" }, { fx: "none" }] });
    const a = planBeatHits(song(64), mix);
    for (let i = 1; i < a.length; i++) expect(a[i].kind).not.toBe(a[i - 1].kind);
    expect(new Set(a.map((h) => h.kind)).size).toBe(3);
    expect(planBeatHits(song(64), mix).map((h) => h.kind)).toEqual(a.map((h) => h.kind));
    const b = planBeatHits(song(64), { ...mix, seed: "other" });
    expect(b.map((h) => h.kind)).not.toEqual(a.map((h) => h.kind));
  });

  it("changing the number of groups keeps the loudest groups' effects", () => {
    const r = withGroupCount(recipe({ loud: [{ fx: "flash" }, { fx: "shake" }, { fx: "none" }, { fx: "none" }] }), 5);
    expect(r.limits).toHaveLength(4);
    expect(r.loud.map((g) => g.fx)).toEqual(["flash", "shake", "none", "none", "none"]);
  });

  it("estimates dB for songs analysed before dB was measured", () => {
    expect(beatDb({ level: 1, downbeat: false, strength: 0.5 })).toBe(0);
    expect(beatDb({ level: 0, downbeat: false, strength: 0.5 })).toBe(-14);
    expect(beatDb({ db: -5.5, level: 1, downbeat: false, strength: 0.5 })).toBe(-5.5);
  });
});

describe("beat recipes: by instrument, by hand, taps and the drop", () => {
  it("by instrument: zoom on kicks, flash on snares", () => {
    const hits = planBeatHits(song(), recipePreset("kickSnare"));
    const inst = new Map(song().map((b) => [b.t, b.inst]));
    expect(hits.length).toBeGreaterThan(10);
    for (const h of hits) expect(h.kind).toBe(inst.get(h.t) === "kick" ? "zoomPunch" : "flash");
  });

  it("a beat changed by hand wins over its group", () => {
    const base = recipe({ loud: [{ fx: "flash" }, { fx: "none" }, { fx: "none" }, { fx: "none" }] });
    const hits = planBeatHits(song(), { ...base, marks: [{ t: 0, fx: "none" }, { t: 1.5, fx: "shake" }] });
    expect(hits.some((h) => h.t === 0)).toBe(false);
    expect(hits.find((h) => h.t === 1.5)?.kind).toBe("shake");
  });

  it("tapped moments get the tap effect, in the caller's time base", () => {
    const hits = planBeatHits(
      song().map((b) => ({ ...b, t: b.t - 10 })),
      { ...recipe({}), taps: [12.25, 13], tapFx: "rgbSplit" },
      { shift: -10 },
    );
    expect(hits.map((h) => [h.t, h.kind, h.from])).toEqual([
      [2.25, "rgbSplit", "tap"],
      [3, "rgbSplit", "tap"],
    ]);
  });

  it("the drop gets one big combo and nothing else right on it", () => {
    const hits = planBeatHits(song(), { ...recipePreset("maxEnergy"), gap: 0.1 }, { drop: 8.02 });
    const drop = hits.filter((h) => h.from === "drop");
    expect(drop).toHaveLength(1);
    expect(drop[0]).toMatchObject({ t: 8, kind: "impact" });
    expect(hits.some((h) => h.t > 8 && h.t <= 8.6)).toBe(false);
    expect(noOverlap(hits)).toBe(true);
    // No drop given: the loudest beat.
    expect(planBeatHits(song(), recipePreset("onlyDrop")).map((h) => h.kind)).toEqual(["impact"]);
  });

  it("big hits for cuts are the loudest group, spaced out", () => {
    const t = bigHitTimes(song(), recipe({}), 1.5);
    expect(t.length).toBeGreaterThan(2);
    for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(1.5);
    expect(t.every((x) => song().find((b) => b.t === x)!.db === 0)).toBe(true);
  });
});

describe("Generate follows the recipe", () => {
  const fx = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust").sort((a, b) => a.start - b.start);
  const setup = () => {
    const { project, assets } = fakeProject({ duration: 60, reelLength: 15 });
    project.beats = project.beats.map((b, i) => ({ ...b, db: [0, -4, -8, -12][i % 4], inst: (["kick", "snare", "kick", "hat"] as const)[i % 4] }));
    return { project, assets };
  };

  it("puts exactly the planned hits on the reel (what the step's preview shows)", () => {
    const { project, assets } = setup();
    project.style.beatRecipe = recipe({ loud: [{ fx: "flash" }, { fx: "zoomPunch" }, { fx: "none" }, { fx: "none" }], gap: 0.3 });
    const res = generateReel(project, assets, { seed: "s1", styleId: "dynamic", mode: "full" });
    const s = res.generation.songStart;
    const end = Math.max(...res.clips.filter((c) => c.trackId === TRACK_IDS.main).map((c) => c.start + c.duration));
    const beats = project.beats.filter((b) => b.time >= s - 1e-3 && b.time <= s + end + 1e-3).map((b) => ({ t: b.time - s, db: b.db, inst: b.inst, downbeat: b.downbeat, strength: b.strength }));
    const plan = planBeatHits(beats, project.style.beatRecipe, { from: 0.05, to: end - 0.05, shift: -s });
    const got = fx(res.clips).filter((c) => c.fx?.kind !== "buildUp");
    expect(got.length).toBeGreaterThan(5);
    expect(got.map((c) => c.start)).toEqual(plan.map((h) => Math.round(h.t * 1000) / 1000));
    // A flash may turn into a punch where a flash transition already lands.
    got.forEach((c, i) => expect(c.fx!.kind === plan[i].kind || (plan[i].kind === "flash" && c.fx!.kind === "zoomPunch")).toBe(true));
  });

  it("“None” gives a reel with no beat effects, even for a style full of them", () => {
    const { project, assets } = setup();
    project.style.beatRecipe = recipePreset("none");
    const res = generateReel(project, assets, { seed: "s1", styleId: "dynamic", mode: "full" });
    expect(fx(res.clips).filter((c) => c.fx?.kind !== "buildUp")).toEqual([]);
  });

  it("“Change clip on the big hits” cuts on them", () => {
    const { project, assets } = setup();
    project.style.beatRecipe = { ...recipePreset("clean"), cutBig: true };
    const res = generateReel(project, assets, { seed: "s1", styleId: "minimal", mode: "full" });
    const s = res.generation.songStart;
    const cuts = res.clips.filter((c) => c.trackId === TRACK_IDS.main && c.start > 0.1).map((c) => c.start);
    const big = project.beats.filter((b) => b.db === 0).map((b) => b.time - s);
    const onBig = cuts.filter((c) => big.some((t) => Math.abs(t - c) < 0.02)).length;
    expect(onBig / cuts.length).toBeGreaterThan(0.6);
  });
});

describe("the Beat FX preview covers the same part of the song as Generate", () => {
  it("with “Continue video”: as long as the videos, so Clean gives the reel exactly the preview's hits", async () => {
    const { fakeAssets } = await import("../fixtures");
    const { plannedSongWindow } = await import("@/lib/engine/generator");
    // Three 12 s videos, the reel length still at 15 s (Continue video ignores it).
    const { project, assets } = fakeProject({ assets: fakeAssets(0, 3), duration: 90, reelLength: 15 });
    project.beats = project.beats.map((b, i) => ({ ...b, db: [0, -4, -8, -12][i % 4] }));
    project.style.orderMode = "continue";
    project.style.beatRecipe = recipePreset("clean");
    const w = plannedSongWindow(project, assets);
    const res = generateReel(project, assets, { seed: project.style.seed, styleId: "auto", mode: "full" });
    expect([w.start, w.end]).toEqual([res.generation.songStart, res.generation.songEnd]);
    expect(w.end - w.start).toBeGreaterThan(30);
    const beats = project.beats.filter((b) => b.time >= w.start - 1e-3 && b.time <= w.end + 1e-3).map((b) => ({ t: b.time, db: b.db, downbeat: b.downbeat, strength: b.strength }));
    const preview = planBeatHits(beats, project.style.beatRecipe, { from: w.start + 0.05, to: w.end - 0.05 });
    const reel = res.clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust");
    expect(reel.map((c) => c.start)).toEqual(preview.map((h) => Math.round((h.t - w.start) * 1000) / 1000));
  });

  it("without it: the reel length", async () => {
    const { plannedSongWindow } = await import("@/lib/engine/generator");
    const { project, assets } = fakeProject({ duration: 60, reelLength: 15 });
    const w = plannedSongWindow(project, assets);
    const res = generateReel(project, assets, { seed: project.style.seed, styleId: "auto", mode: "full" });
    expect([w.start, w.end]).toEqual([res.generation.songStart, res.generation.songEnd]);
    expect(w.end - w.start).toBeLessThanOrEqual(15.01);
  });
});

describe("equally loud beats", () => {
  it("are picked spread over the whole reel, not all from its start", () => {
    const times = Array.from({ length: 64 }, (_, i) => i * 0.5);
    const hits = planBeatHits(
      times.map((t, i) => ({ t, downbeat: i % 4 === 0, strength: 0.8 })),
      recipePreset("clean"),
      { from: 0, to: 32 },
    );
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.some((h) => h.t < 8)).toBe(true);
    expect(hits.some((h) => h.t > 24)).toBe(true);
  });
});
