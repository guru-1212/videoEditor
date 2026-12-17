import { describe, expect, it } from "vitest";
import { buildReferenceTemplate, shotKey, detectEvents, HIST_BINS, matchReferenceSound, type RefFrame, type RefMusic } from "@/lib/engine/reference";
import { fitToTempo, findStyle, setUserStyles, styleOf, STYLES } from "@/lib/engine/styles";
import { generateReel, patternTimeline } from "@/lib/engine/generator";
import { markersFromAnalysis, TRACK_IDS } from "@/lib/engine/project";
import { Rng } from "@/lib/engine/random";
import type { AnalysisBeat, BeatAnalysis } from "@/lib/engine/types";
import { fakeAnalysis, fakeAssets, fakeProject } from "../fixtures";
import { toneMatch } from "@/lib/engine/tone";
import { GRID_H, GRID_W, readTransition } from "@/lib/engine/transition-kind";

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

/* ------------------------------------------------------------------ */
/* Exact copies                                                        */
/* ------------------------------------------------------------------ */

/** Cut times for a pattern of shot lengths (in beats), from `first` s, at `bpm`. */
function cutsFor(pattern: number[], bpm: number, first: number, until: number): number[] {
  const out: number[] = [];
  for (let t = first, k = 0; t < until; k++) {
    out.push(Math.round(t * 1000) / 1000);
    t += pattern[k % pattern.length] * (60 / bpm);
  }
  return out;
}

/** A song with a loudness curve and note starts you could recognise. */
function songWithSound(duration: number, seed = "song"): BeatAnalysis {
  const rng = new Rng(seed);
  const a = fakeAnalysis(duration);
  let v = 0.5;
  a.energy = {
    hop: 0.1,
    values: Array.from({ length: Math.round(duration / 0.1) }, () => {
      v = Math.min(1, Math.max(0, v + rng.range(-0.08, 0.08)));
      return Math.round(v * 1000) / 1000;
    }),
  };
  const onsets = [...a.beats.map((b) => b.time)];
  for (let t = 0; t < duration; t += rng.range(0.15, 0.6)) onsets.push(Math.round(t * 1000) / 1000);
  a.onsets = onsets.sort((x, y) => x - y).map((time) => ({ time, strength: rng.range(0.2, 1) }));
  return a;
}

/** The reference's sound: the song from `offset` for `len` s, a little noisy. */
function soundOf(song: BeatAnalysis, offset: number, len: number): NonNullable<RefMusic> {
  const rng = new Rng("noise");
  const from = Math.round(offset / 0.1);
  const beats = song.beats.filter((b) => b.time >= offset && b.time < offset + len).map((b) => ({ ...b, time: Math.round((b.time - offset) * 1000) / 1000 }));
  return {
    bpm: song.bpm,
    beats,
    downbeats: beats.filter((b) => b.isDownbeat).map((b) => b.time),
    sections: [{ start: 0, end: len, label: "verse", energy: 0.5 }],
    energy: { hop: 0.1, values: song.energy.values.slice(from, from + Math.round(len / 0.1)).map((x) => Math.min(1, Math.max(0, x * 0.9 + rng.range(-0.03, 0.03)))) },
    onsets: song.onsets.filter((o) => o.time >= offset && o.time < offset + len).map((o) => ({ time: Math.round((o.time - offset + rng.range(-0.008, 0.008)) * 1000) / 1000, strength: o.strength })),
  };
}

describe("exact copies of a reference", () => {
  const bpm = 120;
  const irregular = [2, 2, 1, 3, 1, 1, 2, 4];

  it("keeps the shots in beats, in order, not just a range", () => {
    const cuts = cutsFor(irregular, bpm, 1, 19);
    const { preset, report } = buildReferenceTemplate(fakeScan({ duration: 20, cuts, seed: "irr" }), fakeMusic(bpm, 20), { id: "my-irr", name: "Irr" });
    expect(report.inBeats).toBe(true);
    // Every shot after the first (which starts with the video) follows the pattern.
    expect(report.pattern!.slice(1, 1 + irregular.length)).toEqual(irregular);
    expect(preset.exact).toBe(true);
    expect(preset.recipe?.pattern?.main.length).toBeGreaterThan(8);
  });

  it("takes out a steady lag between picture and sound", () => {
    const cuts = cutsFor(irregular, bpm, 1, 19).map((t) => t + 0.06);
    const { report } = buildReferenceTemplate(fakeScan({ duration: 20, cuts, seed: "lag" }), fakeMusic(bpm, 20), { id: "my-lag", name: "Lag" });
    expect(report.lag).toBeGreaterThan(0.03);
    expect(report.onBeat).toBeGreaterThan(0.9);
    expect(report.pattern!.slice(1, 1 + irregular.length)).toEqual(irregular);
  });

  it("doubles a beat that was heard at half speed", () => {
    // Real tempo 120 (cuts on its beats, many of them between the heard beats); heard as 60.
    const cuts = cutsFor([1, 1, 2, 1, 3], 120, 1, 19);
    const { report } = buildReferenceTemplate(fakeScan({ duration: 20, cuts, seed: "half" }), fakeMusic(60, 20), { id: "my-half", name: "Half" });
    expect(report.doubled).toBe(true);
    expect(report.bpm).toBe(120);
    expect(report.pattern!.slice(1, 6)).toEqual([1, 1, 2, 1, 3]);
  });

  it("doesn't invent a lag or a faster beat for cuts placed freely", () => {
    const cuts = [1.0, 2.433, 3.233, 4.933, 5.633, 7.167, 8.067, 9.8, 10.6, 12.167, 13.433, 14.833];
    const { report, preset } = buildReferenceTemplate(fakeScan({ duration: 16, cuts, seed: "free" }), fakeMusic(124, 16), { id: "my-free", name: "Free" });
    expect(report.doubled).toBe(false);
    expect(report.lag).toBe(0);
    expect(report.bpm).toBe(124);
    // Cut times are kept as measured (to the frame), not moved.
    preset.cues!.cuts.forEach((c, k) => expect(Math.abs(c.t - cuts[k])).toBeLessThan(0.04));
  });

  it("keeps half-beat shots", () => {
    const cuts = cutsFor([2, 0.5, 0.5, 1, 2, 2], 100, 1.2, 20);
    const { preset, report } = buildReferenceTemplate(fakeScan({ duration: 21, cuts, seed: "halves" }), fakeMusic(100, 21), { id: "my-hb", name: "Halves" });
    expect(report.doubled).toBe(false);
    expect(report.pattern!.slice(1, 7)).toEqual([2, 0.5, 0.5, 1, 2, 2]);
    expect(preset.recipe?.main[0]).toBeLessThanOrEqual(1);
  });

  it("cuts a new song to the pattern, shot for shot, on its beats", () => {
    const cuts = cutsFor(irregular, bpm, 1, 19);
    const { preset } = buildReferenceTemplate(fakeScan({ duration: 20, cuts, seed: "irr" }), fakeMusic(bpm, 20), { id: "my-irr", name: "Irr" });
    const { project, assets } = fakeProject({ duration: 60, reelLength: 20 });
    project.style = { ...project.style, presetId: "my-irr", custom: preset };
    const res = generateReel(project, assets, { seed: "p", styleId: "my-irr", mode: "full" });
    const period = 0.5;
    const starts = res.clips.filter((c) => c.trackId === TRACK_IDS.main).map((c) => c.start).sort((a, b) => a - b);
    const lens = starts.slice(1).map((s, i) => Math.round(((s - starts[i]) / period) * 2) / 2);
    // Somewhere in the reel the template's main pattern runs in order.
    const main = preset.recipe!.pattern!.main;
    const runs = lens.map((_, i) => lens.slice(i, i + 6).join(",")).filter((s) => s.split(",").length === 6);
    const wanted = main.map((_, i) => [...main, ...main].slice(i, i + 6).join(","));
    expect(runs.some((r) => wanted.includes(r))).toBe(true);
    const songStart = res.generation.songStart;
    for (const s of starts.filter((s) => s > 0.01)) expect(project.beats.some((b) => Math.abs(b.time - (s + songStart)) < 0.02)).toBe(true);
  });

  it("lays the intro pattern so it ends on the reveal", () => {
    const style = { ...STYLES.hypeEdit, exact: true, recipe: { intro: [2, 2] as [number, number], main: [1, 1] as [number, number], pattern: { intro: [4, 2, 2], main: [1] } } };
    const beats = Array.from({ length: 40 }, (_, i) => ({ t: i * 0.5, strength: 1, downbeat: i % 4 === 0, locked: false }));
    const cuts = patternTimeline({ beats, duration: 19, reveal: 10, style });
    // Backwards from 10 s: 2, 2, 4 beats (1 s, 1 s, 2 s), then again.
    expect(cuts.filter((t) => t <= 10)).toEqual([1, 2, 4, 5, 6, 8, 9, 10]);
    expect(cuts.filter((t) => t > 10).slice(0, 3)).toEqual([10.5, 11, 11.5]);
  });
});

describe("the same song as the reference", () => {
  it("finds where the reference's sound sits in the song, to a few ms", () => {
    const song = songWithSound(90);
    const ref = soundOf(song, 37.3, 18);
    const cues = { hop: 0.1, sound: ref.energy.values, onsets: ref.onsets!.map((o) => o.time) };
    const m = matchReferenceSound(cues, song);
    expect(m).not.toBeNull();
    expect(Math.abs(m!.offset - 37.3)).toBeLessThan(0.02);
    expect(matchReferenceSound(cues, songWithSound(90, "another song"))).toBeNull();
  });

  it("copies the reference's cuts at the same moments of the song", () => {
    const song = songWithSound(90);
    const offset = 30.25; // on one of the song's beats
    const len = 16;
    const ref = soundOf(song, offset, len);
    // Cuts on the beat, plus one off the beat (on a word, say).
    const cuts = [...cutsFor([2, 1, 3, 2], 120, 1, 9), 9.83, ...cutsFor([1], 120, 11, 15.5)];
    const { preset } = buildReferenceTemplate(fakeScan({ duration: len, cuts, seed: "same" }), ref, { id: "my-same", name: "Same" });
    const { project, assets } = fakeProject({ duration: 90, reelLength: 30 });
    project.analysis = song;
    project.beats = markersFromAnalysis(song);
    project.style = { ...project.style, presetId: "my-same", custom: preset };
    const res = generateReel(project, assets, { seed: "s", styleId: "my-same", mode: "full" });
    expect(res.warnings.join(" ")).toMatch(/Same song/);
    expect(Math.abs(res.generation.songStart - offset)).toBeLessThan(0.03);
    const starts = res.clips.filter((c) => c.trackId === TRACK_IDS.main && c.start > 0.01).map((c) => c.start + res.generation.songStart - offset);
    expect(starts).toHaveLength(cuts.length);
    for (let k = 0; k < cuts.length; k++) expect(Math.abs(starts[k] - cuts[k])).toBeLessThan(0.04);
  });

  it("falls back to the pattern on another song", () => {
    const song = songWithSound(90);
    const ref = soundOf(song, 30.25, 16);
    const { preset } = buildReferenceTemplate(fakeScan({ duration: 16, cuts: cutsFor([2, 1, 3, 2], 120, 1, 15), seed: "other" }), ref, { id: "my-o", name: "O" });
    const { project, assets } = fakeProject({ duration: 90, reelLength: 20 });
    project.analysis = songWithSound(90, "a different song");
    project.beats = markersFromAnalysis(project.analysis);
    project.style = { ...project.style, presetId: "my-o", custom: preset };
    const res = generateReel(project, assets, { seed: "s", styleId: "my-o", mode: "full" });
    expect(res.warnings.join(" ")).not.toMatch(/Same song/);
    expect(res.clips.filter((c) => c.trackId === TRACK_IDS.main).length).toBeGreaterThan(5);
  });
});

describe("copying a reel shot by shot", () => {
  const bpm = 120;
  const cuts = cutsFor([2, 2, 4, 2, 2, 4, 2], bpm, 1, 15);
  const scan = () => fakeScan({ duration: 16, cuts, seed: "shots" });
  const meta = { id: "my-shots", name: "Shots" };
  const copyOn = (preset: ReturnType<typeof buildReferenceTemplate>["preset"]) => {
    const { project, assets } = fakeProject({ assets: fakeAssets(0, 8), duration: 60, reelLength: Math.round(preset.cues!.duration) });
    project.style = { ...project.style, presetId: preset.id, custom: preset };
    const res = generateReel(project, assets, { seed: "c", styleId: preset.id, mode: "full" });
    return { res, main: res.clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start) };
  };

  it("lists every shot, and keeps what the user set by hand", () => {
    const first = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta);
    expect(first.shots).toHaveLength(cuts.length + 1);
    const third = first.shots[2];
    const edited = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta, {
      shots: { [shotKey(third.start)]: { speed: 0.5, move: "zoomIn", text: { content: "HELLO", place: "top" } } },
    });
    expect(edited.preset.shots![2]).toMatchObject({ speed: 0.5, text: { content: "HELLO", place: "top" } });
    expect(edited.preset.camera!.shots[2]).toMatchObject({ tags: ["zoomIn"], set: true });
  });

  it("builds again from corrected cuts", () => {
    const first = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta);
    const changes = first.shots.slice(1).map((s) => ({ t: s.start, type: "cut" as const }));
    const joined = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta, { cuts: changes.slice(1) });
    expect(joined.shots).toHaveLength(first.shots.length - 1);
    const spun = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta, { cuts: [{ ...changes[0], type: "spin" }, ...changes.slice(1)] });
    expect(spun.preset.shots![1].transition).toBe("spin");
  });

  it("puts each shot's transition, speed and words on the same shot of a new reel", () => {
    const first = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta);
    const changes = first.shots.slice(1).map((s, i) => ({ t: s.start, type: i === 1 ? ("swipeLeft" as const) : ("cut" as const), len: 0.3 }));
    const { preset } = buildReferenceTemplate(scan(), fakeMusic(bpm, 16), meta, {
      cuts: changes,
      shots: { [shotKey(first.shots[3].start)]: { speed: 0.5, text: { content: "DAY ONE", place: "bottom" } } },
    });
    const { res, main } = copyOn(preset);
    expect(main[0].gen?.refShot).toBe(0);
    expect(main[2].transitionIn?.type).toBe("swipeLeft");
    expect(main[1].transitionIn).toBeNull();
    expect(main[3].speed).toBe(0.5);
    expect(main[2].speed).toBe(1);
    const words = res.clips.find((c) => c.trackId === TRACK_IDS.text && c.text?.content === "DAY ONE")!;
    expect(words.start).toBeCloseTo(main[3].start, 2);
    expect(words.transform.y).toBeGreaterThan(0.2);
  });
});

describe("copying a reel's colour", () => {
  const plain = { y: 0.5, sd: 0.2, sat: 0.5, r: 0.5, g: 0.5, b: 0.5 };
  it("leaves a picture alone that already matches", () => {
    const c = toneMatch(plain, plain);
    expect([c.brightness, c.contrast, c.saturation, c.temperature, c.fade]).toEqual([0, 0, 0, 0, 0]);
  });
  it("warms and mutes towards a warm, muted reel", () => {
    const c = toneMatch(plain, { ...plain, sat: 0.3, r: 0.58, b: 0.4 });
    expect(c.temperature).toBeGreaterThan(0.2);
    expect(c.saturation).toBeLessThan(-0.2);
  });
});

describe("telling transitions apart", () => {
  // Two different pictures, and what each transition shows between them.
  const picture = (seed: number) => Array.from({ length: GRID_W * GRID_H * 3 }, (_, i) => ((i * seed * 37 + (i % 11) * seed * 53) % 251));
  const A = picture(3);
  const B = picture(7);
  const at = (g: number[], x: number, y: number, c: number) => g[(y * GRID_W + x) * 3 + c];
  const frames = (between: (p: number, x: number, y: number, c: number) => number) =>
    Array.from({ length: 30 }, (_, i) => {
      const p = Math.max(0, Math.min(1, (i - 10) / 9));
      const grid = Array.from({ length: GRID_W * GRID_H * 3 }, (_, k) => {
        const [x, y, c] = [Math.floor(k / 3) % GRID_W, Math.floor(k / 3 / GRID_W), k % 3];
        return p <= 0 ? at(A, x, y, c) : p >= 1 ? at(B, x, y, c) : between(p, x, y, c);
      });
      return { t: i / 30, grid };
    });
  const read = (f: ReturnType<typeof frames>) => readTransition(f, 0.48, 0, 1)?.type;

  it("reads a fade, a wipe and a push, with their direction", () => {
    expect(read(frames((p, x, y, c) => at(A, x, y, c) * (1 - p) + at(B, x, y, c) * p))).toBe("crossfade");
    expect(read(frames((p, x, y, c) => (x < GRID_W * p ? at(B, x, y, c) : at(A, x, y, c))))).toBe("swipeRight");
    expect(
      read(
        frames((p, x, y, c) => {
          const s = Math.round(p * GRID_H);
          return y + s < GRID_H ? at(A, x, y + s, c) : at(B, x, y + s - GRID_H, c);
        }),
      ),
    ).toBe("pushUp");
  });
  it("leaves a hard cut as a cut", () => {
    expect(read(frames((p, x, y, c) => at(p < 0.5 ? A : B, x, y, c)))).toBeUndefined();
  });
});
