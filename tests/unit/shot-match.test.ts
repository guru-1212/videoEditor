import { describe, expect, it } from "vitest";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { buildReferenceTemplate } from "@/lib/engine/reference";
import { framingOf, KEY_POINTS, lookOf, lookScore, pickSubject, subjectSample, validSubjects, type FootageSubjects, type PosePoint, type ShotLook, type SubjectSample } from "@/lib/engine/shot-look";
import { matchShots } from "@/lib/engine/shot-match";
import { STYLES, type StylePreset } from "@/lib/engine/styles";
import type { Asset, Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

/* ------------------------------------------------------------------ */
/* Pretend people (the 33 pose points, as MediaPipe gives them)        */
/* ------------------------------------------------------------------ */

/**
 * A standing person: head at `top`, feet at `top + h`, centred at `cx`. Points outside the
 * picture (below 1) are not visible, as on a real close-up. `lift` raises the arms (0..1).
 */
function person(cx: number, top: number, h: number, lift = 0): PosePoint[] {
  const at = (dx: number, dy: number): PosePoint => {
    const x = cx + dx * h;
    const y = top + dy * h;
    return { x, y, v: x >= 0 && x <= 1 && y >= 0 && y <= 1 ? 0.95 : 0.05 };
  };
  const p: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
  for (let i = 0; i <= 10; i++) p[i] = at(((i % 3) - 1) * 0.03, 0.05); // face
  p[11] = at(-0.11, 0.18);
  p[12] = at(0.11, 0.18); // shoulders
  p[13] = at(-0.16, 0.32 - lift * 0.25);
  p[14] = at(0.16, 0.32 - lift * 0.25); // elbows
  p[15] = at(-0.18, 0.45 - lift * 0.45);
  p[16] = at(0.18, 0.45 - lift * 0.45); // wrists
  p[23] = at(-0.08, 0.52);
  p[24] = at(0.08, 0.52); // hips
  p[25] = at(-0.08, 0.75);
  p[26] = at(0.08, 0.75); // knees
  p[27] = at(-0.08, 0.98);
  p[28] = at(0.08, 0.98); // ankles
  return p;
}

const CLOSE = () => person(0.5, 0.15, 1.9); // head and shoulders fill the frame, hips below it
const MEDIUM = () => person(0.5, 0.05, 1.15); // down to the knees
const WIDE = () => person(0.5, 0.45, 0.42); // the whole body, small

/** A video's people: the same framing all along, arms going up and down when `reps`. */
function footage(make: (lift: number) => PosePoint[], seconds: number, reps = false): FootageSubjects {
  const samples: SubjectSample[] = [];
  for (let t = 0.25; t < seconds; t += 0.5) samples.push(subjectSample(t, [make(reps ? (Math.sin(t * 3) + 1) / 2 : 0)], samples.at(-1)));
  return { v: 1, samples };
}

describe("describing a shot", () => {
  it("tells close-ups, medium and wide shots apart, and shots with nobody", () => {
    expect(framingOf(subjectSample(0, [CLOSE()]))).toBe("close");
    expect(framingOf(subjectSample(0, [MEDIUM()]))).toBe("medium");
    expect(framingOf(subjectSample(0, [WIDE()]))).toBe("wide");
    expect(framingOf(subjectSample(0, []))).toBe("none");
  });

  it("follows the person the video is about, not a small reflection at the side", () => {
    const me = person(0.5, 0.1, 0.8);
    const mirror = person(0.88, 0.3, 0.45);
    expect(pickSubject([mirror, me])!.box[0]).toBeLessThan(0.5);
    // Someone tiny far away isn't the subject.
    expect(pickSubject([person(0.2, 0.5, 0.08)])).toBeNull();
  });

  it("stays with the same person from one moment to the next", () => {
    const a = person(0.35, 0.1, 0.7);
    const b = person(0.65, 0.1, 0.72); // about as big, but not where the subject was
    const first = subjectSample(0, [a]);
    expect(subjectSample(0.5, [b, a], first).box![0]).toBeLessThan(0.4);
  });

  it("measures movement: a set of reps moves, standing still doesn't", () => {
    const still = lookOf(footage(() => MEDIUM(), 6).samples, 1, 5);
    const reps = lookOf(footage((l) => person(0.5, 0.05, 1.15, l), 6, true).samples, 1, 5);
    expect(still.act).toBeLessThan(0.05);
    expect(reps.act).toBeGreaterThan(still.act + 0.2);
    expect(reps.framing).toBe("medium");
    expect(reps.x).toBeCloseTo(0.5, 1);
  });

  it("scores a close-up highest against a close-up, then medium, then wide", () => {
    const at = (s: SubjectSample[]) => lookOf(s, 0, 2);
    const close = at(footage(CLOSE, 2).samples);
    const medium = at(footage(MEDIUM, 2).samples);
    const wide = at(footage(WIDE, 2).samples);
    expect(lookScore(close, close)).toBeGreaterThan(lookScore(close, medium));
    expect(lookScore(close, medium)).toBeGreaterThan(lookScore(close, wide));
    expect(lookScore(close, close)).toBeGreaterThan(0.9);
  });

  it("only keeps measurements of the right shape", () => {
    expect(validSubjects(footage(MEDIUM, 3))).toBe(true);
    expect(validSubjects({ v: 1, samples: [{ t: 0, kp: [1, 2] }] })).toBe(false);
    expect(validSubjects({ v: 2, samples: [] })).toBe(false);
    expect(validSubjects("x")).toBe(false);
    expect(KEY_POINTS.length).toBe(12);
  });
});

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

function videos(): Record<string, Asset> {
  const base = fakeAssets(0, 2);
  return {
    near: { ...base.asset0, id: "near", name: "near", duration: 12, subjects: footage(CLOSE, 12) },
    far: { ...base.asset1, id: "far", name: "far", duration: 12, subjects: footage(WIDE, 12) },
  };
}
const look = (framing: ShotLook["framing"]): ShotLook => ({ framing, x: 0.5, y: framing === "wide" ? 0.66 : 0.6, act: 0, seen: 1 });

describe("matching footage to a reference's shots", () => {
  it("gives close-up shots the close footage and wide shots the wide footage", () => {
    const a = videos();
    const want = ["close", "wide", "close", "wide", "close"] as const;
    const picks = matchShots(
      want.map((f) => ({ dur: 1, speed: 1, weight: 0.5, look: look(f) })),
      [a.far, a.near],
    );
    expect(picks.map((p) => p.asset.id)).toEqual(["near", "far", "near", "far", "near"]);
    expect(picks[0].note).toBe("close-up → close-up");
    expect(picks[0].fit).toBeGreaterThan(0.9);
    // Different parts of the same video each time.
    const nearIn = picks.filter((p) => p.asset.id === "near").map((p) => p.sourceIn);
    expect(new Set(nearIn).size).toBe(nearIn.length);
  });

  it("keeps the user's order when asked and only picks the part of each video", () => {
    const a = videos();
    const picks = matchShots([{ dur: 1, speed: 1, weight: 0.5, look: look("close") }], [a.far, a.near], { order: [a.far] });
    expect(picks[0].asset.id).toBe("far");
  });

  it("finds the stretch of a video that looks like the shot", () => {
    const base = fakeAssets(0, 1);
    // Wide for 6 s, then a close-up.
    const samples = [...footage(WIDE, 6).samples, ...footage(CLOSE, 6).samples.map((s) => ({ ...s, t: s.t + 6 }))];
    const v: Asset = { ...base.asset0, id: "mixed", duration: 12, subjects: { v: 1, samples } };
    const [close] = matchShots([{ dur: 1.5, speed: 1, weight: 1, look: look("close") }], [v]);
    const [wide] = matchShots([{ dur: 1.5, speed: 1, weight: 1, look: look("wide") }], [v]);
    expect(close.sourceIn).toBeGreaterThanOrEqual(6);
    expect(wide.sourceIn + 1.5).toBeLessThanOrEqual(6);
  });
});

/* ------------------------------------------------------------------ */
/* In a generated reel                                                 */
/* ------------------------------------------------------------------ */

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);

/** A reel template that alternates close-ups and wide shots, two beats each. */
function template(looks = true): StylePreset {
  const shots = (["close", "wide", "close", "wide"] as const).map((f) => ({ transition: "cut" as const, ...(looks ? { look: look(f) } : {}) }));
  return { ...STYLES.hypeEdit, id: "my-alt", name: "Alt", exact: true, recipe: { intro: [2, 2], main: [2, 2], pattern: { intro: [], main: [2, 2, 2, 2] } }, shots };
}

function setup(looks = true): { project: Project; assets: Record<string, Asset> } {
  const { project, assets } = fakeProject({ assets: videos(), duration: 40, reelLength: 12 });
  project.style = { ...project.style, presetId: "my-alt", custom: template(looks), orderMode: "smart" };
  return { project, assets };
}
const run = (p: Project, a: Record<string, Asset>) => generateReel(p, a, { seed: "m1", styleId: "my-alt", mode: "full" });

describe("Generate with a reel template", () => {
  it("fills each shot with the footage that looks like it", () => {
    const { project, assets } = setup();
    const m = main(run(project, assets).clips);
    expect(m.length).toBeGreaterThan(6);
    for (const c of m) {
      const wanted = c.gen!.refShot! % 2 === 0 ? "near" : "far";
      expect(c.assetId).toBe(wanted);
      expect(c.gen!.match).toBeGreaterThan(0.8);
    }
  });

  it("is made as before when matching is off, or the template has no people in it", () => {
    const off = setup();
    off.project.style.matchShots = false;
    const none = setup(false);
    const key = (clips: Clip[]) => main(clips).map((c) => `${c.start}:${c.assetId}:${c.sourceIn}`);
    expect(key(run(off.project, off.assets).clips)).toEqual(key(run(none.project, none.assets).clips));
    expect(main(run(off.project, off.assets).clips).every((c) => c.gen!.match === undefined)).toBe(true);
  });

  it("aims the moves at the person (from where they are in the footage)", () => {
    const { project, assets } = setup();
    const base = assets.near.subjects!.samples;
    // The person stands on the right of the frame in this video.
    assets.near = { ...assets.near, subjects: { v: 1, samples: base.map((s) => ({ ...s, box: [0.6, s.box![1], 0.95, s.box![3]] as [number, number, number, number] })) } };
    const m = main(run(project, assets).clips).filter((c) => c.assetId === "near");
    expect(m[0].motion?.focusX).toBeGreaterThan(0.7);
  });
});

describe("Continue video with a reel template", () => {
  it("cuts to the template's pattern all the way, also between one video and the next", () => {
    const base = fakeAssets(0, 2);
    const assets: Record<string, Asset> = {
      a: { ...base.asset0, id: "a", name: "a", duration: 10 },
      b: { ...base.asset1, id: "b", name: "b", duration: 9 },
    };
    const { project } = fakeProject({ assets, duration: 60, reelLength: 15 });
    // Shots of 3 beats, cut on any beat ("Exact" off): Continue video keeps the 3-beat rhythm.
    const style: StylePreset = { ...STYLES.hypeEdit, id: "my-three", name: "Three", exact: false, recipe: { intro: [3, 3], main: [3, 3], pattern: { intro: [], main: [3] } } };
    project.style = { ...project.style, presetId: "my-three", custom: style, orderMode: "continue" };
    const res = generateReel(project, assets, { seed: "c3", styleId: "my-three", mode: "full" });
    const m = main(res.clips);
    const period = 0.5; // 120 BPM
    const songStart = res.generation.songStart;
    const firstBeat = project.beats.find((b) => b.time >= songStart - 1e-3)!.time - songStart;
    // Where video a ends and b begins is a cut of the pattern too.
    expect(m.some((c) => c.assetId === "b")).toBe(true);
    for (const c of m.filter((c) => c.start > 0.01)) {
      const beats = (c.start - firstBeat) / period;
      expect(Math.abs(beats / 3 - Math.round(beats / 3))).toBeLessThan(0.02);
    }
  });
});

describe("a template made from a reel", () => {
  it("describes each of its shots from the people found while it was measured", async () => {
    const { fakeScan, fakeMusic } = await import("./reference-fixtures");
    const scan = fakeScan({ duration: 8, cuts: [2, 4, 6], seed: "people" });
    // A close-up for the first two shots, then wide.
    const subjects: SubjectSample[] = [];
    for (let t = 0.1; t < 8; t += 0.25) subjects.push(subjectSample(t, [t < 4 ? CLOSE() : WIDE()], subjects.at(-1)));
    const built = buildReferenceTemplate({ ...scan, subjects }, fakeMusic(120, 8), { id: "my-people", name: "People" });
    const looks = built.preset.shots!.map((s) => s.look?.framing);
    expect(looks).toEqual(["close", "close", "wide", "wide"]);
    expect(built.report.framing).toEqual({ close: 2, wide: 2 });
    expect(built.shots[0].framing).toBe("close");
  });
});
