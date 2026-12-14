import { describe, expect, it } from "vitest";
import { SURE, trackShot, type CamStep } from "@/lib/engine/camera-motion";
import { generateReel } from "@/lib/engine/generator";
import { transformAt } from "@/lib/engine/keyframes";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { TRACK_IDS } from "@/lib/engine/project";
import { Rng } from "@/lib/engine/random";
import { buildReferenceTemplate, HIST_BINS, type RefFrame, type RefMusic } from "@/lib/engine/reference";
import type { AnalysisBeat, Clip } from "@/lib/engine/types";
import { fakeProject } from "../fixtures";

type Move = "zoom" | "pan" | "turn" | "shaky" | "unclear" | "still";

/** Per-frame step for each kind of shot (30 frames a second). */
function stepFor(m: Move, rng: Rng): CamStep {
  switch (m) {
    case "zoom":
      return { s: 1.008, r: 0, x: 0, y: 0, c: 0.9 };
    case "pan":
      return { s: 1, r: 0, x: -0.004, y: 0, c: 0.9 };
    case "turn":
      return { s: 1, r: 0.25, x: 0, y: 0, c: 0.9 };
    case "shaky":
      return { s: 1, r: 0, x: rng.range(-0.02, 0.02), y: rng.range(-0.02, 0.02), c: 0.85 };
    case "unclear":
      return { s: 1.01, r: 0, x: 0.003, y: 0, c: 0.1 };
    case "still":
      return { s: 1, r: 0, x: 0, y: 0, c: 0.9 };
  }
}

/** A made-up reel: coloured shots cut at `cuts`, each with a camera move. */
function scanWithMoves(duration: number, cuts: number[], moves: Move[]) {
  const rng = new Rng("moves");
  const palettes = Array.from({ length: cuts.length + 1 }, () => {
    const h = new Array(HIST_BINS).fill(0);
    for (let k = 0; k < 4; k++) h[rng.int(0, HIST_BINS - 1)] += rng.range(0.5, 1);
    const sum = h.reduce((a, b) => a + b, 0);
    return { hist: h.map((v) => v / sum), y: rng.range(0.25, 0.7) };
  });
  const frames: RefFrame[] = [];
  let prevShot = 0;
  for (let i = 0; i / 30 < duration; i++) {
    const t = i / 30;
    const shot = cuts.filter((c) => c <= t + 1e-9).length;
    const p = palettes[shot];
    frames.push({
      t,
      y: p.y,
      ySd: 0.2,
      r: 0.5,
      g: 0.4,
      b: 0.3,
      sat: 0.3,
      diff: shot !== prevShot ? 0.3 : 0.015,
      bars: 0,
      hist: p.hist,
      ...(i > 0 ? { cam: { ...stepFor(moves[shot % moves.length], rng), from: (i - 1) / 30 } } : {}),
    });
    prevShot = shot;
  }
  return { duration, frames, aspect: 9 / 16 };
}

function music(bpm: number, duration: number): RefMusic {
  const period = 60 / bpm;
  const beats: AnalysisBeat[] = [];
  for (let t = 0, k = 0; t < duration; t += period, k++)
    beats.push({ time: Math.round(t * 1000) / 1000, strength: k % 4 === 0 ? 1 : 0.6, isDownbeat: k % 4 === 0, bar: Math.floor(k / 4), beatInBar: k % 4, type: k % 4 === 0 ? "strong" : "weak" });
  return {
    bpm,
    beats,
    downbeats: beats.filter((b) => b.isDownbeat).map((b) => b.time),
    sections: [{ start: 0, end: duration, label: "verse", energy: 0.6 }],
    energy: { hop: 0.1, values: Array.from({ length: Math.ceil(duration * 10) }, () => 0.6) },
  };
}

// 120 BPM: a cut every 2 beats (1 s).
const cuts = Array.from({ length: 11 }, (_, i) => i + 1);
const moves: Move[] = ["zoom", "pan", "turn", "shaky", "unclear", "still"];
const built = buildReferenceTemplate(scanWithMoves(12, cuts, moves), music(120, 12), { id: "my-moves", name: "Moves" });

/** No empty edge: the picture always covers the frame (zoom ≥ 1 + twice the shift). */
function covers(c: Clip) {
  for (let k = 0; k <= 20; k++) {
    const tr = transformAt(c, (c.duration * k) / 20);
    expect(tr.scaleX + 1e-3).toBeGreaterThanOrEqual(1 + 2 * Math.max(Math.abs(tr.x), Math.abs(tr.y)));
  }
}

describe("copied camera moves: template", () => {
  it("finds each shot's move", () => {
    const cam = built.preset.camera!;
    expect(cam).toBeTruthy();
    expect(cam.shots).toHaveLength(12);
    const tags = cam.shots.map((s) => s.tags);
    expect(tags[0]).toContain("zoomIn");
    expect(tags[1]).toContain("panRight");
    expect(tags[2]).toContain("rotateCW");
    expect(tags[3]).toContain("shake");
    expect(cam.shots[4].conf).toBeLessThan(SURE);
    expect(tags[5]).toEqual(["still"]);
    expect(cam.shots[0].conf).toBeGreaterThan(0.7);
    // Zoom 1.008 a frame for 30 frames ≈ 27%.
    const z = cam.shots[0].keys[cam.shots[0].keys.length - 1].s;
    expect(z).toBeGreaterThan(1.2);
    expect(z).toBeLessThan(1.32);
    expect(built.report.moves?.sure).toBe(10);
  });
  it("keeps no camera when nothing moved clearly", () => {
    const t = buildReferenceTemplate(scanWithMoves(8, [2, 4, 6], ["still"]), music(120, 8), { id: "my-still", name: "Still" });
    expect(t.preset.camera).toBeUndefined();
    expect(t.report.moves?.sure).toBe(4);
  });
  it("old scans without moves still work", () => {
    const s = scanWithMoves(8, [2, 4, 6], ["zoom"]);
    for (const f of s.frames) delete f.cam;
    const t = buildReferenceTemplate(s, music(120, 8), { id: "my-old", name: "Old" });
    expect(t.preset.camera).toBeUndefined();
    expect(t.report.moves).toBeNull();
  });
});

describe("copied camera moves: on the user's photos", () => {
  const make = (copyMoves?: boolean) => {
    const { project, assets } = fakeProject({ duration: 40, reelLength: 15 });
    project.style = { ...project.style, presetId: "my-moves", custom: built.preset, ...(copyMoves === false ? { copyMoves } : {}) };
    const res = generateReel(project, assets, { seed: "m", styleId: "my-moves", mode: "full" });
    return res.clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").sort((a, b) => a.start - b.start);
  };

  it("copies clear moves, never leaves an empty edge, and falls back when unsure or still", () => {
    const clips = make();
    const copied = clips.filter((c) => c.motion?.preset === "copied");
    expect(copied.length).toBeGreaterThan(clips.length / 3);
    for (const c of copied) {
      expect(c.gen?.refShot).toBeDefined();
      expect(c.motion!.path!.conf).toBeGreaterThanOrEqual(SURE);
      covers(c);
    }
    // The unclear and still shots get an ordinary move, and say why.
    const fallback = clips.filter((c) => c.gen?.refShot != null && c.motion?.preset !== "copied");
    expect(fallback.length).toBeGreaterThan(0);
    for (const c of fallback) {
      const shot = built.preset.camera!.shots[c.gen!.refShot!];
      expect(shot.conf < SURE || shot.tags.join() === "still").toBe(true);
    }
    // The shaky shot brings the Shake effect.
    const shaky = copied.filter((c) => c.motion!.path!.tags!.includes("shake"));
    expect(shaky.length).toBeGreaterThan(0);
    for (const c of shaky) expect(c.effects.some((e) => e.type === "shake")).toBe(true);
    // Turned shots carry the turn.
    const turned = copied.find((c) => c.motion!.path!.tags!.includes("rotateCW"));
    expect(turned?.keyframes.rotation?.length).toBeGreaterThan(1);
  });

  it("shots follow the reference in order", () => {
    const clips = make();
    const idx = clips.map((c) => c.gen?.refShot);
    // Consecutive clips copy consecutive shots (wrapping around), at least most of the way.
    let steps = 0;
    for (let i = 1; i < idx.length; i++) if (idx[i] === ((idx[i - 1] ?? -2) + 1) % 12) steps++;
    expect(steps).toBeGreaterThan((idx.length - 1) * 0.7);
  });

  it("can be turned off", () => {
    expect(make(false).some((c) => c.motion?.preset === "copied")).toBe(false);
  });

  it("intensity scales the move; the subject is kept in view", () => {
    const keys = built.preset.camera!.shots[0].keys;
    const full = buildMotionKeyframes({ preset: "copied", intensity: 1, path: { keys } }, { duration: 2 });
    const half = buildMotionKeyframes({ preset: "copied", intensity: 0.5, path: { keys } }, { duration: 2 });
    const zoom = (m: typeof full) => m.scaleX![m.scaleX!.length - 1].v / m.scaleX![0].v;
    expect(Math.log(zoom(half))).toBeCloseTo(Math.log(zoom(full)) / 2, 2);
    // Subject at the left: the zoom leans left (positive x moves the picture right, bringing the left in).
    const left = buildMotionKeyframes({ preset: "copied", intensity: 1, path: { keys }, focusX: 0.2, focusY: 0.5 }, { duration: 2 });
    expect(left.x![left.x!.length - 1].v).toBeGreaterThan(0);
  });
  it("says why a shot is not sure: too short, or a picture that can't be tracked", () => {
    const frames = (n: number, c: number, dt = 1 / 15) =>
      Array.from({ length: n }, (_, i) => ({ t: i * dt, cam: i === 0 ? undefined : ({ s: 1.008, r: 0, x: 0, y: 0, c, from: (i - 1) * dt } as CamStep) }));
    const short = trackShot(frames(30, 0.9), 0, 0.13);
    expect(short.conf).toBeLessThan(SURE);
    expect(short.why).toBe("short");
    const busy = trackShot(frames(30, 0.1), 0, 2);
    expect(busy.conf).toBeLessThan(SURE);
    expect(busy.why).toBe("unclear");
    const clear = trackShot(frames(30, 0.9), 0, 2);
    expect(clear.conf).toBeGreaterThanOrEqual(SURE);
    expect(clear.why).toBeUndefined();
  });
});
