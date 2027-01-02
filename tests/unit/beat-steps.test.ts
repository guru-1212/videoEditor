import { createCanvas } from "@napi-rs/canvas";
import { afterEach, describe, expect, it, vi } from "vitest";
import { beatUnsure, generateSteps, layVideo, newSteps, previewSteps, refreshSteps, restyleSteps, sampleClips, sampleSong, songOf, looksOf, stepsClips, stepsWindow, surprise, withPreset } from "@/lib/engine/beat-steps";
import { ballAt, cameraAt, endingTime, lastStepAt } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { workBetween } from "@/lib/engine/beat-steps-later";
import { describeReel } from "@/lib/ai/describe";
import { canSpell, endingPieces, nameGrid } from "@/lib/engine/beat-steps-shapes";
import { api } from "@/lib/client/api";
import { useEditor } from "@/lib/editor/store";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { clipAtPoint } from "@/lib/engine/hit-test";
import { LOOKS } from "@/lib/engine/looks";
import { reelEnd } from "@/lib/engine/light-ops";
import { projectDuration, renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { generateReel } from "@/lib/engine/generator";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import { splitClip } from "@/lib/engine/timeline-ops";
import type { Asset, BeatAnalysis, BeatMarker, BeatStepsLook, Clip, LookId, Project } from "@/lib/engine/types";
import { projectAssetIds } from "@/lib/local/backup";

const surface = (width: number, height: number): Surface => {
  const canvas = createCanvas(width, height) as never;
  return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
};

/** An analysed song: even beats, quiet until `drop` seconds, no sound at all in `silent`. */
function songProject({ bpm = 120, seconds = 60, drop = 30, silent = [] as [number, number][] } = {}) {
  const project: Project = createProject("p", "t");
  const gap = 60 / bpm;
  const quiet = (t: number) => silent.some(([a, b]) => t >= a && t < b);
  const hop = 0.1;
  const values = Array.from({ length: Math.ceil(seconds / hop) }, (_, i) => (quiet(i * hop) ? 0 : i * hop < drop ? 0.35 : 0.9));
  const beats: BeatMarker[] = Array.from({ length: Math.floor((seconds - 0.5) / gap) }, (_, i) => {
    const time = Math.round((0.5 + i * gap) * 1000) / 1000;
    return { id: `b${i}`, time, strength: i % 4 === 0 ? 0.9 : 0.5, downbeat: i % 4 === 0, bass: i % 2 === 0, manual: false, locked: false, selected: true } as unknown as BeatMarker;
  });
  project.beats = beats;
  project.audioAssetId = "song";
  project.analysisStatus = "done";
  project.analysis = {
    duration: seconds,
    bpm,
    energy: { hop, values },
    onsets: beats.filter((b) => !quiet(b.time)).map((b) => ({ time: b.time, strength: 0.7 })),
    sections: [
      { start: 0, end: drop, label: "verse", energy: 0.35 },
      { start: drop, end: seconds, label: "drop", energy: 0.9 },
    ],
    beats: beats.map((b) => ({ time: b.time, strength: b.strength, isDownbeat: b.downbeat })),
    downbeats: [],
  } as unknown as BeatAnalysis;
  project.steps = newSteps();
  project.style = { ...project.style, reelLength: 15, songPart: "best" };
  const asset = (id: string, kind: Asset["kind"], more: Partial<Asset> = {}) => ({ id, kind, name: id, status: "ready", files: { original: `assets/${id}/o` }, ...more }) as Asset;
  const assets: Record<string, Asset> = { song: asset("song", "audio", { duration: seconds }), face: asset("face", "image", { width: 800, height: 800 }), film: asset("film", "video", { width: 1080, height: 1920, duration: 6 }) };
  return { project, assets };
}
const make = (r: ReturnType<typeof songProject>, more = {}) => {
  const g = generateReel(r.project, r.assets, { seed: "s", styleId: "simple", mode: "full", fresh: true, ...more });
  r.project.clips = g.clips;
  r.project.generation = g.generation;
  return g;
};
const ballOf = (clips: Clip[]) => stepsClips(clips)[0];
const sceneOf = (p: Project) => stepsScene(ballOf(p.clips), p.clips, 9 / 16);

function draw(project: Project, t: number, w = 180, h = 320, getFrame: RenderEnv["getFrame"] = () => null) {
  const s = surface(w, h);
  renderFrame(s, project, t, { pool: new SurfacePool(surface, w, h), factory: surface, assets: {}, quality: "export", getFrame });
  return s.ctx.getImageData(0, 0, w, h).data;
}
const mean = (d: Uint8ClampedArray) => {
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
  return sum / (d.length / 4) / 3;
};
const picture = (look: Partial<BeatStepsLook>, t: number, w?: number, h?: number) => {
  const p = createProject("p", "t");
  p.clips = sampleClips({ ...newSteps().look, ...look }, sampleSong(12), 12);
  return draw(p, t, w, h);
};

describe("Beat Steps: the reel", () => {
  it("needs only a song, and has the song, the ball and nothing else", () => {
    const r = songProject();
    const g = make(r);
    expect(g.warnings).toEqual([]);
    expect(r.project.clips.map((c) => c.type).sort()).toEqual(["audio", "fx"]);
    expect(projectDuration(r.project)).toBeCloseTo(15, 1);
    expect(r.project.clips.every((c) => c.start === 0)).toBe(true);
  });

  it("lands exactly on every beat that is heard", () => {
    const r = songProject();
    make(r);
    const { layout } = sceneOf(r.project);
    const music = r.project.clips.find((c) => c.type === "audio")!;
    const heard = r.project.beats.map((b) => b.time - music.sourceIn).filter((t) => t > 0.3 && t < 15 - endingTime(15) - 0.6);
    expect(heard.length).toBeGreaterThan(18);
    const steps = layout.steps.map((s) => s.at);
    for (const t of heard) expect(Math.min(...steps.map((s) => Math.abs(s - t)))).toBeLessThan(0.002);
    // And the ball is on the step at that moment: lower just there than a little before and after.
    for (const s of layout.steps.slice(2, 12)) {
      const at = ballAt(layout, s.at)!;
      expect(ballAt(layout, s.at - 0.12)!.y).not.toBeCloseTo(at.y, 2);
      expect(lastStepAt(layout, s.at + 0.001)).toBeGreaterThanOrEqual(0);
    }
  });

  it("the ball moves without jumps from start to end", () => {
    const r = songProject({ silent: [[18, 24]] });
    r.project.style.reelLength = 30;
    make(r);
    const { layout } = sceneOf(r.project);
    let last = ballAt(layout, 0);
    let worst = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      const b = ballAt(layout, t);
      if (b && last) worst = Math.max(worst, Math.hypot(b.x - last.x, b.y - last.y));
      last = b;
    }
    expect(worst).toBeLessThan(1);
  });

  it("no landing where nothing is heard: it glides", () => {
    const r = songProject({ silent: [[10, 16]] });
    const song = songOf(r.project, 0, 30);
    expect(song.hits.some((h) => h.t > 10.1 && h.t < 15.9)).toBe(false);
    r.project.style = { ...r.project.style, reelLength: 30, songPart: "start" };
    make(r);
    expect(sceneOf(r.project).layout.rails.length).toBeGreaterThan(0);
  });

  it("the best part has the drop in it, a little before the middle, and the ball bursts there", () => {
    const r = songProject();
    const w = stepsWindow(r.project);
    expect(w.end - w.start).toBeCloseTo(15, 1);
    expect((30 - w.start) / 15).toBeGreaterThan(0.3);
    expect((30 - w.start) / 15).toBeLessThan(0.55);
    make(r);
    expect(ballOf(r.project.clips).fx!.steps!.song.drop).toBeGreaterThan(29.7);
    expect(ballOf(r.project.clips).fx!.steps!.song.drop).toBeLessThan(30.6);
  });

  it("bursts on the beat where the song gets loud, also when its sections are a little off", () => {
    const r = songProject();
    r.project.analysis!.sections = [{ start: 0, end: 33, label: "verse", energy: 0.4 }, { start: 33, end: 60, label: "chorus", energy: 0.9 }] as never;
    expect(songOf(r.project, 20, 40).drop).toBeCloseTo(30, 0);
  });

  it("fewer landings when asked, and never by itself, also in very fast songs", () => {
    const r = songProject();
    const n = (on: "auto" | "all" | "half" | "strong") => songOf({ ...r.project, steps: { ...r.project.steps!, on } }, 10, 25).hits.filter((h) => h.t >= 10 && h.t < 25).length;
    expect(n("all")).toBe(30);
    expect(n("half")).toBe(15);
    expect(n("strong")).toBeLessThan(n("all"));
    const fast = songProject({ bpm: 200 });
    const count = (on: "auto" | "beats") => songOf({ ...fast.project, steps: { ...fast.project.steps!, on } }, 10, 25).hits.length;
    expect(count("auto")).toBe(fast.project.beats.length);
    expect(count("beats")).toBe(fast.project.beats.length);
  });

  it("a beat moved by hand moves the landing; a deleted one is gone", () => {
    const r = songProject();
    make(r);
    const from = r.project.clips.find((c) => c.type === "audio")!.sourceIn;
    const b = r.project.beats.find((x) => x.time > from + 4)!;
    const was = b.time;
    b.time = was + 0.2;
    b.manual = true;
    r.project.clips = refreshSteps(r.project);
    const ts = () => ballOf(r.project.clips).fx!.steps!.song.hits.map((h) => h.t);
    expect(ts()).toContain(Math.round((was + 0.2) * 1000) / 1000);
    expect(ts()).not.toContain(was);
    r.project.beats = r.project.beats.filter((x) => x !== b);
    r.project.clips = refreshSteps(r.project);
    expect(ts()).not.toContain(Math.round((was + 0.2) * 1000) / 1000);
  });

  it("moving, trimming, speeding up and cutting the song keeps the landings on its beats", () => {
    const r = songProject();
    make(r);
    const music = r.project.clips.find((c) => c.type === "audio")!;
    const check = () => {
      const m = r.project.clips.filter((c) => c.type === "audio");
      const { layout } = sceneOf(r.project);
      const at = (t: number) => m.map((c) => c.start + (t - c.sourceIn) / (c.speed || 1)).find((x, i) => x >= m[i].start && x < m[i].start + m[i].duration);
      const want = r.project.beats.map((b) => at(b.time)).filter((t): t is number => t != null && t > 1 && t < 10);
      expect(want.length).toBeGreaterThan(10);
      for (const t of want) expect(Math.min(...layout.steps.map((s) => Math.abs(s.at - t)))).toBeLessThan(0.01);
    };
    Object.assign(music, { start: 0.7 });
    check();
    Object.assign(music, { start: 0, sourceIn: music.sourceIn + 1.3, duration: 13 });
    check();
    Object.assign(music, { speed: 1.25 });
    check();
  });

  it("the same seed makes the same way, another one another way", () => {
    const way = (seed: string) => {
      const r = songProject();
      make(r, { seed });
      return sceneOf(r.project).layout.steps.map((s) => s.x.toFixed(3)).join();
    };
    expect(way("a")).toBe(way("a"));
    expect(way("a")).not.toBe(way("b"));
  });

  it("puts the words that are sung on the steps", () => {
    const r = songProject();
    const w = stepsWindow(r.project);
    const s = w.start + 3;
    r.project.lyrics = { assetId: "song", lines: [{ id: "l", start: s, end: s + 2, text: "Tere bina, zindagi", words: [{ s: 0, e: 0.4 }, { s: 0.5, e: 0.9 }, { s: 1, e: 2 }] }] } as unknown as Project["lyrics"];
    make(r);
    const said = ballOf(r.project.clips).fx!.steps!.song.hits.filter((h) => h.word);
    expect(said.map((h) => h.word).join(" ")).toBe("Tere bina zindagi");
    // On the beats where they are sung.
    expect(Math.abs(said[0].t - s)).toBeLessThan(0.5);
    expect(said.every((h) => h.t > s - 0.5 && h.t < s + 1.2)).toBe(true);
    r.project.steps!.look.words = false;
    make(r);
    expect(ballOf(r.project.clips).fx!.steps!.song.hits.some((h) => h.word)).toBe(false);
  });

  it("words change nothing for figures, which have no place for them, and are there again on steps", () => {
    const r = songProject();
    r.project.steps!.look = withPreset(newSteps().look, "toys");
    make(r);
    const without = ballOf(r.project.clips).fx!.steps!.song.hits;
    const s = stepsWindow(r.project).start + 3;
    r.project.lyrics = { assetId: "song", lines: [{ id: "l", start: s, end: s + 2, text: "la li lu", words: [{ s: 0, e: 0.4 }, { s: 0.33, e: 0.5 }, { s: 1.13, e: 2 }] }] } as unknown as Project["lyrics"];
    make(r);
    expect(r.project.steps!.look.words).toBe(true);
    expect(ballOf(r.project.clips).fx!.steps!.song.hits).toEqual(without);
    r.project.steps!.look = withPreset(r.project.steps!.look, "chrome");
    make(r);
    expect(ballOf(r.project.clips).fx!.steps!.song.hits.map((h) => h.word ?? "").join("").replaceAll(" ", "")).toBe("lalilu");
  });

  it("the assistant is told about the figures, not about steps", () => {
    const r = songProject();
    r.project.steps!.look = { ...withPreset(newSteps().look, "toys"), sign: { on: true, text: "MY NAME", style: "trident", size: 1, where: "both", way: true } };
    make(r);
    const { text } = describeReel(r.project, r.assets);
    expect(text).toMatch(/is hit by little figures \(wooden toy\) with cricket bats/);
    expect(text).toMatch(/the figures go and wooden blocks form/);
    expect(text).not.toMatch(/steps face every way/);
    expect(text).toMatch(/"MY NAME"\) hangs on the wall/);
    // While they are still being placed nobody knows where the name has room.
    workBetween(() => {});
    r.project.steps!.look.zoom = 0.83;
    make(r);
    const now = describeReel(r.project, r.assets).text;
    workBetween(null);
    expect(now).toMatch(/"MY NAME"\) hangs on the wall in large 3D letters \([^)]*\)\./);
  });

  it("says what is missing", () => {
    const r = songProject();
    expect(() => generateSteps({ ...r.project, audioAssetId: null }, r.assets, { seed: "s", mode: "full" })).toThrow(/song/);
    expect(() => generateSteps({ ...r.project, analysis: null }, r.assets, { seed: "s", mode: "full" })).toThrow(/analysed/);
    r.project.beats = [];
    expect(make(r).warnings[0]).toMatch(/No beats/);
    expect(ballOf(r.project.clips).fx!.steps!.song.hits.length).toBeGreaterThan(10);
  });

  it("songs of 2 and of 300 seconds work", () => {
    for (const [seconds, len] of [[2, 15], [300, "full"]] as const) {
      const r = songProject({ seconds, drop: seconds / 2 });
      r.project.style.reelLength = len as never;
      make(r);
      const t0 = performance.now();
      const { layout } = sceneOf(r.project);
      expect(performance.now() - t0).toBeLessThan(1500);
      for (const x of layout.steps) expect(Number.isFinite(x.x) && Number.isFinite(x.y) && x.at >= 0 && x.at <= seconds).toBe(true);
      for (const t of [0, seconds / 2, seconds - 0.05]) draw(r.project, t, 90, 160);
    }
  });
});

/** The song with fast notes between its beats from 12 to 14 s, a quiet note, and an echo. */
function noteProject() {
  const r = songProject();
  const beats = r.project.beats.map((b) => ({ time: b.time + 0.012, strength: 0.8 }));
  const fast = Array.from({ length: 20 }, (_, i) => 12 + i * 0.1).filter((t) => beats.every((b) => Math.abs(b.time - t) > 0.05));
  const notes = [...beats, ...fast.map((time) => ({ time, strength: 0.3 })), { time: 20.69, strength: 0.1 }, { time: 21.09, strength: 0.17 }].sort((a, b) => a.time - b.time);
  r.project.analysis!.notes = notes;
  r.project.steps!.on = "auto";
  return { ...r, fast };
}

describe("Beat Steps: every note", () => {
  it("lands on the fast notes between the beats, and on the sound itself", () => {
    const r = noteProject();
    const ts = songOf(r.project, 0, 30).hits.map((h) => h.t);
    for (const t of r.fast) expect(Math.min(...ts.map((x) => Math.abs(x - t)))).toBeLessThan(0.002);
    // The beat grid says 10.5, the drum is heard at 10.512.
    expect(ts).toContain(10.512);
    expect(ts).not.toContain(10.5);
    // Only the steady beat, when asked.
    r.project.steps!.on = "beats";
    expect(songOf(r.project, 0, 30).hits.filter((h) => h.t > 12 && h.t < 14).length).toBe(4);
  });

  it("leaves out an echo and a sound hardly heard, unless all are wanted", () => {
    const r = noteProject();
    const has = (t: number) => songOf(r.project, 0, 30).hits.some((h) => Math.abs(h.t - t) < 0.01);
    expect(has(20.69)).toBe(false);
    expect(has(21.09)).toBe(false);
    r.project.steps!.on = "all";
    expect(has(20.69)).toBe(true);
  });

  it("a beat deleted by hand stays deleted although its sound is heard", () => {
    const r = noteProject();
    r.project.beats = r.project.beats.filter((b) => b.time !== 8);
    expect(songOf(r.project, 0, 30).hits.some((h) => Math.abs(h.t - 8) < 0.06)).toBe(false);
  });

  it("music without any beat, such as a piano alone: says so, and is followed by its notes when they are chosen", () => {
    const r = songProject();
    r.project.beats = [];
    Object.assign(r.project.analysis!, { beats: [], bpmConfidence: 0, notes: Array.from({ length: 100 }, (_, i) => ({ time: 0.7 + i * 0.57, strength: 0.6 })) });
    const hits = () => ballOf(r.project.clips).fx!.steps!.song.hits.length;
    expect(make(r).warnings.join()).toMatch(/nothing to land on. Choose Notes/);
    expect([hits(), beatUnsure("beats", r.project.analysis!)]).toEqual([0, true]);
    r.project.steps!.on = "auto";
    expect(make(r).warnings).toEqual([]);
    expect(hits()).toBe(100);
  });

  it("offers the notes only where the beat itself is unsure, and never adds them by itself", () => {
    const { project } = noteProject();
    const heard = (bpmConfidence?: number, manualBpm: number | null = null) => ({ ...project.analysis!, bpmConfidence, params: { sensitivity: 0.5, manualBpm } }) as BeatAnalysis;
    expect([0, 0.3, 0.59, 0.6, 1].map((c) => beatUnsure("beats", heard(c)))).toEqual([true, true, true, false, false]);
    // A tempo typed by hand is sure, and older songs don't say how sure they are.
    expect([heard(0.3, 92), heard(), project.analysis!].map((a) => beatUnsure("beats", a))).toEqual([false, false, false]);
    for (const on of ["auto", "all", "half", "strong", "heavy"] as const) expect(beatUnsure(on, heard(0.3)), on).toBe(false);
    const hits = (c: number) => songOf({ ...project, analysis: heard(c), steps: { ...project.steps!, on: "beats" } }, 0, 30).hits;
    expect(hits(0.3)).toEqual(hits(1));
    expect(hits(0.3).filter((h) => h.t > 12 && h.t < 14).length).toBe(4);
  });

  it("words are not on every one of the fast steps", () => {
    const r = noteProject();
    r.project.lyrics = { assetId: "song", lines: [{ id: "l", start: 12, end: 14, text: "a b c d e f g h i j", words: Array.from({ length: 10 }, (_, i) => ({ s: i * 0.2, e: i * 0.2 + 0.2 })) }] } as unknown as Project["lyrics"];
    const said = songOf(r.project, 0, 30).hits.filter((h) => h.word);
    expect(said.map((h) => h.word).join(" ")).toBe("a b c d e f g h i j");
    for (let i = 1; i < said.length; i++) expect(said[i].t - said[i - 1].t).toBeGreaterThan(0.27);
  });
});

describe("Beat Steps: the way down", () => {
  const lay = (way: "mix" | "zigzag" | "stairs", seed = "s") => {
    const r = noteProject();
    r.project.analysis!.energy.values = r.project.analysis!.energy.values.map((v, i) => (i >= 180 && i < 220 ? 0 : v));
    r.project.analysis!.notes = r.project.analysis!.notes!.filter((n) => n.time < 18 || n.time > 22);
    r.project.steps!.look.way = way;
    r.project.style = { ...r.project.style, reelLength: 30, songPart: "start" };
    make(r, { seed });
    return sceneOf(r.project).layout;
  };

  it("side to side: right and down, then left and down", () => {
    const l = lay("zigzag");
    const spots = l.steps.filter((s) => s.at < 12).map((s) => ballAt(l, s.at)!);
    let turns = 0;
    for (let i = 1; i < spots.length; i++) {
      expect(spots[i].y).toBeLessThan(spots[i - 1].y);
      expect(Math.abs(spots[i].x - spots[i - 1].x)).toBeGreaterThan(0.85);
      if (i > 1 && Math.sign(spots[i].x - spots[i - 1].x) !== Math.sign(spots[i - 1].x - spots[i - 2].x)) turns++;
    }
    expect(turns).toBe(spots.length - 2);
    // The steps on the right lean to the left, and the other way round.
    for (const [i, s] of l.steps.filter((x) => x.at < 11).entries()) if (i) expect(Math.sign(s.tilt)).toBe(Math.sign(spots[i].x - spots[i - 1].x));
  });

  it("fast notes and “stairs” go several steps the same way", () => {
    const same = (l: ReturnType<typeof lay>, from: number, to: number) => {
      const xs = l.steps.filter((s) => s.at >= from && s.at < to).map((s) => ballAt(l, s.at)!.x);
      return xs.slice(2).filter((x, i) => Math.sign(x - xs[i + 1]) === Math.sign(xs[i + 1] - xs[i])).length / (xs.length - 2);
    };
    expect(same(lay("zigzag"), 12.1, 14)).toBeGreaterThan(0.5);
    expect(same(lay("stairs"), 0, 12)).toBeGreaterThan(0.3);
    expect(same(lay("zigzag"), 0, 12)).toBe(0);
  });

  it("without music it rolls down a rail that winds to both sides", () => {
    const l = lay("mix");
    const rail = l.rails.find((r) => r.from > 17 && r.from < 19)!;
    expect(rail.parts.length).toBeGreaterThan(1);
    expect(new Set(rail.parts.map((p) => p.side)).size).toBe(2);
    let last = ballAt(l, rail.from)!;
    for (let t = rail.from; t <= rail.to; t += 0.05) {
      const b = ballAt(l, t)!;
      expect(b.y).toBeLessThanOrEqual(last.y + 1e-6);
      last = b;
    }
  });

  it("the ball touches each step on its note, passes the others freely, and stays in the picture", () => {
    for (const way of ["mix", "zigzag", "stairs"] as const)
      for (const seed of ["a", "b"]) {
        const l = lay(way, seed);
        const gap = (b: { x: number; y: number }, s: (typeof l.steps)[number]) => {
          const [c, n, dx, dy] = [Math.cos(s.tilt), Math.sin(s.tilt), b.x - s.x, b.y - s.y];
          return Math.hypot(Math.max(0, Math.abs(dx * c + dy * n) - s.len / 2), Math.max(0, Math.abs(dy * c - dx * n) - s.h / 2));
        };
        for (const s of l.steps) expect(gap(ballAt(l, s.at)!, s)).toBeLessThan(l.r + 0.02);
        let brushes = 0;
        let n = 0;
        for (let t = 0; t < l.ending!.from; t += 1 / 60, n++) {
          const b = ballAt(l, t)!;
          const c = cameraAt(l, t);
          expect(Math.abs(b.x - c.x)).toBeLessThan((c.view * 9) / 32 - 0.2);
          if (l.steps.some((s) => Math.abs(s.at - t) > 0.03 && Math.abs(s.at - t) < 2 && gap(b, s) < l.r * 0.55)) brushes++;
        }
        expect(brushes / n).toBeLessThan(0.02);
      }
  });
});

describe("Beat Steps: changing it", () => {
  it("a new look keeps clips, hand-made ones and the landings", () => {
    const r = songProject();
    make(r);
    const hits = ballOf(r.project.clips).fx!.steps!.song;
    const before = structuredClone(r.project.steps!);
    r.project.steps!.look = withPreset(r.project.steps!.look, "winter");
    r.project.steps!.title = "Wait for it";
    r.project.clips = restyleSteps(before, r.project, r.assets);
    expect(ballOf(r.project.clips).fx!.steps!.step).toBe("crystal");
    expect(ballOf(r.project.clips).fx!.steps!.song).toEqual(hits);
    expect(r.project.clips.find((c) => c.type === "text")!.text!.content).toBe("Wait for it");
  });

  it("the own video goes behind the ball without its sound, and away with another wall", () => {
    const r = songProject();
    r.project.media = [{ assetId: "film", selected: true }] as unknown as Project["media"];
    r.project.steps!.look.wall = "video";
    make(r);
    const rows = r.project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    expect(rows.map((c) => c.duration)).toEqual([6, 6, 3]);
    expect(rows.every((c) => c.volume === 0)).toBe(true);
    const before = structuredClone(r.project.steps!);
    r.project.steps!.look.wall = "plain";
    r.project.clips = restyleSteps(before, r.project, r.assets);
    expect(r.project.clips.some((c) => c.trackId === TRACK_IDS.main)).toBe(false);
  });

  it("the photo of the ball is backed up with the reel, before and after making it", () => {
    const r = songProject();
    r.project.steps!.look = { ...r.project.steps!.look, ball: "photo", photo: "face" };
    expect([...projectAssetIds(r.project)]).toContain("face");
    make(r);
    expect(ballOf(r.project.clips).assetId).toBe("face");
  });

  it("ready looks keep what the user wrote, chose and uploaded", () => {
    const mine: BeatStepsLook = { ...newSteps().look, ending: "name", name: "SAI", words: false, photo: "face", logoGrid: ["#"] };
    for (const style of ["3d", "glow"] as const)
      for (const { id } of looksOf(style)) expect(withPreset({ ...mine, style }, id)).toMatchObject({ style, ending: "name", name: "SAI", words: false, photo: "face", logoGrid: ["#"] });
    let n = 0;
    expect(surprise(mine, () => (n = (n + 0.37) % 1))).toMatchObject({ ending: "name", name: "SAI", photo: "face" });
  });

  it("a split ball layer still falls as one", () => {
    const r = songProject();
    make(r);
    const x = sceneOf(r.project).layout.steps.map((s) => s.x);
    const ball = ballOf(r.project.clips);
    r.project.clips = r.project.clips.flatMap((c) => (c === ball ? splitClip(c, 6) : [c]));
    const parts = stepsClips(r.project.clips);
    expect(parts.length).toBe(2);
    for (const c of parts) expect(stepsScene(c, r.project.clips, 9 / 16).layout.steps.map((s) => s.x)).toEqual(x);
  });
});

describe("Beat Steps: found in the review", () => {
  it("another length: the title is as long as the reel, not longer and not shorter", () => {
    const r = songProject();
    r.project.steps!.title = "Wait";
    r.project.style.reelLength = 30;
    make(r);
    // Colour over the whole reel, added by hand.
    r.project.clips.push(makeClip({ id: "grade", trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 30, fx: { kind: "adjust", intensity: 1, look: "none" } }));
    for (const len of [15, 30] as const) {
      r.project.style.reelLength = len;
      make(r, { fresh: false });
      expect(projectDuration(r.project)).toBeCloseTo(len, 1);
      const text = r.project.clips.find((c) => c.type === "text")!;
      expect(text.start + text.duration).toBeCloseTo(len, 1);
      expect(r.project.clips.find((c) => c.id === "grade")!.duration).toBeCloseTo(len, 1);
    }
  });

  it("a song that ends softly: it glides, the shape comes at the end, and the ball stays on it until the last second", () => {
    const r = songProject({ silent: [[45, 60]] });
    r.project.style.reelLength = "full";
    make(r);
    const { layout } = sceneOf(r.project);
    expect(layout.ending!.from).toBeCloseTo(60 - endingTime(60), 1);
    const seat = ballAt(layout, 58.6)!.y;
    for (let t = 58.6; t < 59.1; t += 0.05) expect(Math.abs(ballAt(layout, t)!.y - seat)).toBeLessThan(0.3);
    r.project.steps!.look.ending = "none";
    make(r);
    const none = sceneOf(r.project).layout;
    expect(none.rails.some((x) => x.to - x.from > 10)).toBe(true);
    expect(none.steps[none.steps.length - 1].at).toBeLessThan(45.5);
  });

  it("the song made longer on the timeline has landings up to its end", () => {
    const r = songProject({ seconds: 90, drop: 60 });
    r.project.style.songPart = "start";
    make(r);
    for (const c of r.project.clips) c.duration = 90;
    const at = sceneOf(r.project).layout.steps.map((s) => s.at);
    expect(Math.max(...at)).toBeGreaterThan(84);
  });

  it("deleting or adding a beat leaves the other landings where they are, also with every second beat", () => {
    for (const marked of [true, false]) {
      const r = songProject();
      if (!marked) for (const b of r.project.beats) b.downbeat = false;
      r.project.steps!.on = "half";
      const ts = () => songOf(r.project, 0, 30).hits.map((h) => h.t);
      const all = ts();
      const gone = all[8];
      r.project.beats = r.project.beats.filter((b) => b.time !== gone);
      expect(ts()).toEqual(all.filter((t) => t !== gone));
      r.project.beats = [...r.project.beats, { ...r.project.beats[0], id: "new", time: gone + 0.21, downbeat: false, manual: true }].sort((a, b) => a.time - b.time);
      expect(ts().filter((t) => Math.abs(t - gone - 0.21) > 0.01)).toEqual(all.filter((t) => t !== gone));
    }
  });

  it("a big moment that is too late for a burst isn't chosen", () => {
    for (const drop of [22, 25, 26.5, 28]) {
      const r = songProject({ drop });
      r.project.style = { ...r.project.style, reelLength: 30, songPart: "start" };
      make(r);
      const { song } = ballOf(r.project.clips).fx!.steps!;
      expect(song.drop).not.toBeNull();
      expect(sceneOf(r.project).layout.drop).toBeCloseTo(song.drop!, 2);
    }
  });

  it("a part without any beat still has a ball, and says so", () => {
    const r = songProject({ silent: [[0, 16]] });
    r.project.style.songPart = "start";
    expect(make(r).warnings.join()).toMatch(/No beats are heard/);
    expect(sceneOf(r.project).layout.steps.length).toBeGreaterThan(10);
    for (const t of [1, 7, 14]) expect(ballAt(sceneOf(r.project).layout, t)).not.toBeNull();
  });

  it("the look's preview keeps its ids, so the song isn't started twice", () => {
    const r = songProject();
    const ids = () => previewSteps(r.project, r.assets).map((c) => c.id);
    const a = ids();
    r.project.steps!.look.step = "neon";
    expect(ids()).toEqual(a);
    expect(new Set(a).size).toBe(a.length);
  });

  it("adding or removing one of the own videos fills the whole reel again", () => {
    const r = songProject();
    r.assets.two = { ...r.assets.film, id: "two" };
    r.project.media = [{ assetId: "film", selected: true }, { assetId: "two", selected: true }] as never;
    r.project.steps!.look.wall = "video";
    make(r);
    const row = () => r.project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    expect(new Set(row().map((c) => c.assetId)).size).toBe(2);
    r.project.media = r.project.media.filter((m) => m.assetId === "two");
    r.project.clips = layVideo(r.project, r.assets);
    expect(row().every((c) => c.assetId === "two")).toBe(true);
    expect(row().reduce((n, c) => n + c.duration, 0)).toBeCloseTo(15, 1);
  });

  it("colour looks change the ball too, lights end with the reel, and a hidden ball can't be tapped", () => {
    const r = songProject();
    make(r);
    expect(reelEnd(r.project.clips)).toBeCloseTo(15, 1);
    const plain = draw(r.project, 6, 90, 160);
    r.project.clips = [...r.project.clips, makeClip({ trackId: TRACK_IDS.grade, type: "fx", start: 0, duration: 15, fx: { kind: "adjust", intensity: 1, look: Object.keys(LOOKS).find((k) => LOOKS[k as LookId].label === "Black & white") as LookId } })];
    const grey = draw(r.project, 6, 90, 160);
    const colourful = (d: Uint8ClampedArray) => d.reduce((n, _, i) => n + (i % 4 === 0 ? Math.abs(d[i] - d[i + 2]) : 0), 0);
    expect(colourful(grey)).toBeLessThan(colourful(plain) * 0.4);
    const ctx = surface(90, 160).ctx;
    const tap = () => clipAtPoint(ctx, r.project, r.assets, 6, 45, 80, 90, 160)?.fx?.kind;
    expect(tap()).toBe("beatSteps");
    r.project.tracks = r.project.tracks.map((t) => (t.id === TRACK_IDS.light ? { ...t, hidden: true } : t));
    expect(tap()).toBeUndefined();
  });
});

describe("Beat Steps: in the editor", () => {
  const S = () => useEditor.getState();
  afterEach(() => vi.restoreAllMocks());
  const open = () => {
    const one = songProject();
    const two = songProject({ bpm: 100 });
    make(one);
    one.project.steps!.look.shift = 0.15;
    const assets = { ...one.assets, song2: { ...one.assets.song, id: "song2" } };
    useEditor.setState({ project: one.project, assets, selection: [], past: [], future: [], txBase: null, time: 0, wizardOpen: false });
    let n = 0;
    const analyze = vi.spyOn(api, "analyze").mockImplementation(async () => ({ id: `job${++n}`, type: "analyze", status: "running", progress: 0 }) as never);
    vi.spyOn(api, "job").mockImplementation(async (id: string) => ({ id, type: "analyze", status: "running", progress: 0 }) as never);
    vi.spyOn(api, "listAssets").mockResolvedValue([]);
    vi.spyOn(api, "saveProject").mockResolvedValue({ updatedAt: "" } as never);
    const heard = (project: Project) => ({ ...project.analysis!, beats: project.beats.map((b) => ({ time: b.time, strength: b.strength, bass: b.bass, downbeat: b.downbeat })) });
    const done = (id: string, p: Project) => S().trackJob({ id, type: "analyze", status: "done", result: { analysis: heard(p) } } as never);
    return { assets, analyze, done, two: two.project, one: one.project };
  };

  it("another song after the reel was made: made again, with its sound and without the last song's correction", async () => {
    const e = open();
    S().setMusic(e.assets.song2);
    await vi.waitFor(() => expect(S().project!.analysisJobId).toBe("job1"));
    e.done("job1", e.two);
    const p = S().project!;
    expect(p.clips.filter((c) => c.type === "audio").map((c) => c.assetId)).toEqual(["song2"]);
    expect(ballOf(p.clips).fx!.steps!.song.assetId).toBe("song2");
    expect(ballOf(p.clips).fx!.steps!.shift).toBeUndefined();
  });

  it("a reel made before every note was heard listens again when it is opened, and keeps beats changed by hand", async () => {
    const e = open();
    const p = structuredClone(e.one);
    p.steps!.look.shift = undefined;
    p.steps!.on = "auto";
    p.beats = p.beats.filter((b) => b.time !== 26);
    p.analysis!.notes = undefined;
    p.clips = refreshSteps(p);
    const notes = [...p.beats.map((b) => ({ time: b.time, strength: 0.8 })), { time: 26.0, strength: 0.8 }, { time: 27.25, strength: 0.7 }].sort((a, b) => a.time - b.time);
    vi.spyOn(api, "getProject").mockResolvedValue(p);
    vi.spyOn(api, "listAssets").mockResolvedValue(Object.values(e.assets));
    vi.spyOn(api, "jobs").mockResolvedValue([]);
    await S().load(p.id);
    await vi.waitFor(() => expect(e.analyze).toHaveBeenCalled());
    await vi.waitFor(() => expect(S().jobs.job1).toBeTruthy());
    const ts = () => ballOf(S().project!.clips).fx!.steps!.song.hits.map((h) => h.t);
    expect(ts()).not.toContain(27.25);
    S().trackJob({ id: "job1", type: "analyze", status: "done", result: { analysis: { ...p.analysis, notes } } } as never);
    expect(ts()).toContain(27.25);
    expect(ts()).not.toContain(26);
    expect(S().project!.beats).toEqual(p.beats);
  });

  it("taking back the song change while the new beats are being found keeps the first song's landings", async () => {
    const e = open();
    const before = ballOf(S().project!.clips).fx!.steps!.song;
    S().setMusic(e.assets.song2);
    await vi.waitFor(() => expect(S().project!.analysisJobId).toBe("job1"));
    S().undo();
    e.done("job1", e.two);
    const p = S().project!;
    expect(p.audioAssetId).toBe("song");
    expect(p.analysis).toEqual(e.one.analysis);
    expect(p.beats).toEqual(e.one.beats);
    expect(ballOf(p.clips).fx!.steps!.song).toEqual(before);
  });
});

describe("Beat Steps: the picture", () => {
  it("every choice can be drawn, at every moment, and differs from the others", () => {
    const seen = new Map<string, string>();
    const at = 0.6 * 9 + 0.12;
    const tell = (d: Uint8ClampedArray) => {
      let h = 0;
      for (let i = 0; i < d.length; i += 7) h = (h * 31 + d[i]) | 0;
      return String(h);
    };
    const all: [string, Partial<BeatStepsLook>][] = [
      ...(["swirl", "lightning", "fire", "ice", "disco", "photo"] as const).map((ball): [string, Partial<BeatStepsLook>] => [`ball ${ball}`, { ball }]),
      ...(["neon", "piano", "disc", "laser", "crystal"] as const).map((step): [string, Partial<BeatStepsLook>] => [`step ${step}`, { step }]),
      ...(["light", "sparks", "waves", "break", "lightning", "powder"] as const).map((h): [string, Partial<BeatStepsLook>] => [`hit ${h}`, { hits: [h] }]),
      ...(["brick", "color", "sky"] as const).map((wall): [string, Partial<BeatStepsLook>] => [`wall ${wall}`, { wall }]),
    ];
    for (const [name, look] of all) {
      const key = tell(picture(look, at, 90, 160));
      expect(seen.get(key), `${name} looks like ${seen.get(key)}`).toBeUndefined();
      seen.set(key, name);
      for (const t of [0, 3.21, 9.9, 11, 11.97]) picture(look, t, 90, 160);
    }
  });

  it("a landing lights up the picture on the beat, not before", () => {
    const at = 0.6 * 9;
    const [before, on, later] = [at - 0.03, at + 0.03, at + 0.45].map((t) => mean(picture({ hits: ["light"], trail: 0 }, t)));
    expect(on).toBeGreaterThan(before * 1.1);
    expect(on).toBeGreaterThan(later * 1.1);
  });

  it("the same moment is always the same picture", () => {
    const [a, b] = [picture({ hits: ["sparks", "powder", "break"] }, 5.6, 90, 160), picture({ hits: ["sparks", "powder", "break"] }, 5.6, 90, 160)];
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("ends as dark as it starts when it should start over, and not otherwise", () => {
    const far = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((x, v, i) => x + Math.abs(v - b[i]), 0) / a.length;
    const [first, last, stays] = [picture({ loop: true }, 0), picture({ loop: true }, 11.99), picture({ loop: false }, 11.99)];
    expect(far(first, last)).toBeLessThan(3);
    expect(far(first, stays)).toBeGreaterThan(far(first, last) * 3);
  });

  it("the endings: hearts, names, logos inside the picture", () => {
    for (const ending of ["heart", "note", "star"] as const) expect(endingPieces({ ending, name: "" }, 8, 14).length).toBeGreaterThan(8);
    expect(canSpell("SAI RAM")).toBe(true);
    expect(canSpell("साई")).toBe(false);
    for (const name of ["I", "SAI", "INSPIRATIONS"]) {
      const p = endingPieces({ ending: "name", name, nameGrid: nameGrid(name) }, 8, 14);
      expect(p.length).toBeGreaterThan(3);
      for (const x of p) expect(Math.abs(x.x)).toBeLessThan(4.01);
    }
    // Nothing written yet: no crash, and the reel still ends.
    for (const look of [{ ending: "name", name: "" }, { ending: "logo", logoGrid: null }] as Partial<BeatStepsLook>[]) picture(look, 11.6, 90, 160);
  });

  it("wide, square and tall pictures work", () => {
    for (const [w, h] of [[320, 180], [200, 200], [160, 200]]) expect(mean(picture({}, 5.5, w, h))).toBeGreaterThan(3);
  });
});
