/**
 * What a shot shows, described the same way for a reference reel's shots and for the user's own
 * footage, so each reference shot can be filled with the footage that looks like it: how close the
 * person is (framing), where they are in the frame, and how much they move.
 *
 * The people come from a pose finder (client/pose.ts: MediaPipe Pose Landmarker, on the phone).
 * Everything here is plain maths on its points, so it runs (and is tested) anywhere.
 */

/** One body point from the pose finder: 0..1 in the frame, and how surely it is visible (0..1). */
export interface PosePoint {
  x: number;
  y: number;
  v: number;
}

/**
 * The main person at one moment. `box` is their outline (0..1 of the frame: left, top, right,
 * bottom), missing when nobody was found. `kp` holds KEY_POINTS as x, y pairs (-1: not visible).
 */
export interface SubjectSample {
  t: number;
  box?: [number, number, number, number];
  kp?: number[];
}

/** The people in a video (or photo), measured once and kept with it. */
export interface FootageSubjects {
  /** Format version (a new one is measured again). */
  v: 1;
  samples: SubjectSample[];
}

export const SUBJECTS_VERSION = 1 as const;

export type Framing = "none" | "wide" | "medium" | "close";

/** What a shot (or a stretch of footage) shows. */
export interface ShotLook {
  framing: Framing;
  /** Where the person is, 0..1 (0.5, 0.5 without one). */
  x: number;
  y: number;
  /** How much the person moves, 0..1 (about one body height a second is 1). */
  act: number;
  /** Share of the moments measured that showed a person, 0..1. */
  seen: number;
}

/**
 * The body points kept (of the pose finder's 33): shoulders, elbows, wrists, hips, knees, ankles.
 * Enough to place the person, tell how much of them is in the frame and how they move.
 */
export const KEY_POINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28] as const;
const SHOULDERS = [0, 1];
const HIPS = [6, 7];
const KNEES = [8, 9];
const ANKLES = [10, 11];
/** The pose finder's face points (nose, eyes, ears, mouth): part of the outline, not kept. */
const FACE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const SEEN = 0.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

type Box = [number, number, number, number];

function outline(points: PosePoint[]): Box | null {
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  let n = 0;
  for (const i of [...FACE, ...KEY_POINTS]) {
    const p = points[i];
    if (!p || p.v < SEEN) continue;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
    n++;
  }
  if (n < 3) return null;
  // The points sit inside the body: widen a little to its edge (the head above the eyes most).
  const w = x1 - x0;
  const h = y1 - y0;
  return [clamp(x0 - w * 0.12, 0, 1), clamp(y0 - h * 0.1, 0, 1), clamp(x1 + w * 0.12, 0, 1), clamp(y1 + h * 0.04, 0, 1)];
}

const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
function overlap(a: Box, b: Box): number {
  const i = area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
}

/**
 * The person the footage is about, among everyone the pose finder saw: the biggest and most
 * central, staying with the same one as the moment before (a gym mirror or a person passing in
 * the back doesn't take over). Null when nobody clear is in the frame.
 */
export function pickSubject(people: PosePoint[][], prev?: Box | null): { box: Box; points: PosePoint[] } | null {
  let best: { box: Box; points: PosePoint[]; w: number } | null = null;
  for (const points of people) {
    const box = outline(points);
    if (!box) continue;
    const h = box[3] - box[1];
    const cx = (box[0] + box[2]) / 2;
    const cy = (box[1] + box[3]) / 2;
    const central = 1 - Math.min(1, Math.hypot(cx - 0.5, (cy - 0.5) * 0.6) * 1.4);
    const w = h * (0.45 + 0.55 * central) + (prev ? overlap(box, prev) * 0.35 : 0);
    if (!best || w > best.w) best = { box, points, w };
  }
  if (!best) return null;
  // Someone tiny far away isn't the subject of the shot.
  if (best.box[3] - best.box[1] < 0.1) return null;
  return { box: best.box, points: best.points };
}

/** One moment's sample from the people the pose finder saw (`prev`: the sample before it). */
export function subjectSample(t: number, people: PosePoint[][], prev?: SubjectSample | null): SubjectSample {
  const s = pickSubject(people, prev?.box ?? null);
  if (!s) return { t: r3(t) };
  const kp: number[] = [];
  for (const i of KEY_POINTS) {
    const p = s.points[i];
    if (p && p.v >= SEEN) kp.push(r3(clamp(p.x, 0, 1)), r3(clamp(p.y, 0, 1)));
    else kp.push(-1, -1);
  }
  return { t: r3(t), box: s.box.map(r3) as Box, kp };
}

const visible = (kp: number[] | undefined, idx: number[]) => !!kp && idx.some((i) => kp[i * 2] >= 0);

/**
 * How close the person is: a whole body small in the frame is wide, the head and upper body
 * only is close, anything between is medium.
 */
export function framingOf(s: SubjectSample): Framing {
  if (!s.box) return "none";
  const h = s.box[3] - s.box[1];
  if (h < 0.3) return "wide";
  if (s.kp && !visible(s.kp, HIPS) && visible(s.kp, SHOULDERS)) return "close";
  if (visible(s.kp, ANKLES) && h < 0.62) return "wide";
  if (h > 0.9 && !visible(s.kp, KNEES)) return "close";
  return "medium";
}

/** How far the person moved between two samples, in body heights per second (null: can't tell). */
function moveBetween(a: SubjectSample, b: SubjectSample): number | null {
  if (!a.kp || !b.kp || !a.box || !b.box) return null;
  const dt = b.t - a.t;
  if (!(dt > 0.05) || dt > 1.5) return null;
  const body = Math.max(0.1, (a.box[3] - a.box[1] + b.box[3] - b.box[1]) / 2);
  const d: number[] = [];
  for (let i = 0; i < a.kp.length; i += 2) {
    if (a.kp[i] < 0 || b.kp[i] < 0) continue;
    d.push(Math.hypot(b.kp[i] - a.kp[i], b.kp[i + 1] - a.kp[i + 1]));
  }
  if (d.length < 2) return null;
  // The parts that move most (a curl moves the arms, a squat the hips and knees): the rest stays put.
  const top = d.sort((x, y) => y - x).slice(0, 4);
  return top.reduce((x, y) => x + y, 0) / top.length / body / dt;
}

function median(values: number[]): number {
  if (!values.length) return 0.5;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const NO_ONE: ShotLook = { framing: "none", x: 0.5, y: 0.5, act: 0, seen: 0 };

/**
 * What the footage shows between `from` and `to` (s). A stretch shorter than the gap between
 * samples takes the nearest sample, so every shot gets a description.
 */
export function lookOf(samples: SubjectSample[], from: number, to: number): ShotLook {
  if (!samples.length) return NO_ONE;
  let inside = samples.filter((s) => s.t >= from - 1e-3 && s.t <= to + 1e-3);
  if (!inside.length) {
    const mid = (from + to) / 2;
    let near = samples[0];
    for (const s of samples) if (Math.abs(s.t - mid) < Math.abs(near.t - mid)) near = s;
    inside = [near];
  }
  const people = inside.filter((s) => s.box);
  const seen = people.length / inside.length;
  if (seen < 0.5) return { ...NO_ONE, seen: r3(seen) };
  const votes: Record<Framing, number> = { none: 0, wide: 0, medium: 0, close: 0 };
  for (const s of people) votes[framingOf(s)]++;
  const framing = (["medium", "close", "wide"] as Framing[]).reduce((a, b) => (votes[b] > votes[a] ? b : a));
  // Movement: from the samples next to each other, also just outside the stretch when it holds one.
  const k0 = Math.max(0, samples.indexOf(inside[0]) - (inside.length < 2 ? 1 : 0));
  const k1 = Math.min(samples.length - 1, samples.indexOf(inside[inside.length - 1]) + (inside.length < 2 ? 1 : 0));
  const moves: number[] = [];
  for (let k = k0; k < k1; k++) {
    const m = moveBetween(samples[k], samples[k + 1]);
    if (m != null) moves.push(m);
  }
  return {
    framing,
    x: r3(median(people.map((s) => (s.box![0] + s.box![2]) / 2))),
    y: r3(median(people.map((s) => (s.box![1] + s.box![3]) / 2))),
    act: r3(clamp(moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : 0, 0, 1)),
    seen: r3(seen),
  };
}

const ORDER: Record<Framing, number> = { wide: 0, medium: 1, close: 2, none: -1 };

/**
 * How well a stretch of footage fits a reference shot, 0..1. Framing counts most (a close-up
 * shot wants a close-up), then where the person is and how much they move.
 */
export function lookScore(ref: ShotLook, cand: ShotLook): number {
  let framing: number;
  if (ref.framing === "none" || cand.framing === "none") framing = ref.framing === cand.framing ? 1 : ref.framing === "none" ? 0.3 : 0.15;
  else framing = [1, 0.45, 0][Math.abs(ORDER[ref.framing] - ORDER[cand.framing])];
  const act = 1 - Math.abs(ref.act - cand.act);
  if (ref.framing === "none" || cand.framing === "none") return r3(0.75 * framing + 0.25 * act);
  const place = 1 - Math.min(1, Math.hypot(ref.x - cand.x, ref.y - cand.y) / 0.5);
  return r3(0.6 * framing + 0.2 * place + 0.2 * act);
}

/** Labels for the generator's notes ("close-up → close-up"). */
export const FRAMING_LABEL: Record<Framing, string> = { none: "no person", wide: "wide", medium: "medium", close: "close-up" };

/** The person's middle in the footage between `from` and `to`, to aim zooms at (null: nobody). */
export function subjectFocus(subjects: FootageSubjects | undefined, from: number, to: number): { x: number; y: number } | null {
  if (!subjects?.samples.length) return null;
  const look = lookOf(subjects.samples, from, to);
  return look.framing === "none" ? null : { x: look.x, y: look.y };
}

/** A footage measurement sent to be kept: the right shape and a sensible size (checked before saving). */
export function validSubjects(x: unknown): x is FootageSubjects {
  if (!x || typeof x !== "object") return false;
  const s = x as FootageSubjects;
  if (s.v !== SUBJECTS_VERSION || !Array.isArray(s.samples) || s.samples.length > 2000) return false;
  const num = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  return s.samples.every(
    (p) =>
      p && num(p.t) && (p.box === undefined || (Array.isArray(p.box) && p.box.length === 4 && p.box.every(num))) && (p.kp === undefined || (Array.isArray(p.kp) && p.kp.length === KEY_POINTS.length * 2 && p.kp.every(num))),
  );
}

/** Kept footage measurements are usable (measured, in the current format). */
export const hasSubjects = (s: FootageSubjects | undefined): s is FootageSubjects => !!s && s.v === SUBJECTS_VERSION && Array.isArray(s.samples);
