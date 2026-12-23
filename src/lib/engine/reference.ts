/**
 * Template from a reference reel: measure how someone else's reel is edited and turn that into a
 * StylePreset that cuts the user's own media the same way, on the user's own song.
 *
 * Input is what the phone measures while it plays the reference (one small frame summary per
 * video frame, see client/reference-scan.ts) plus the beat analysis of the reference's sound.
 * Everything here is pure, so it runs in tests on made-up frames.
 *
 * The edit is stored in beats, not seconds (shot lengths before and after the reveal, the effect
 * on the reveal, beat effects), so it re-fits any song: see CutRecipe and fitToTempo in styles.ts.
 */
import type { BeatAnalysis, FxKind, LookId, MotionPreset, TransitionType } from "./types";
import type { Tone } from "./tone";
import { lookOf, type Framing, type ShotLook, type SubjectSample } from "./shot-look";
import { gridDistance, readTransition } from "./transition-kind";
import type { CutRecipe, ReferenceCues, RefShot, ShotText, StylePreset } from "./styles";
import { moveCounts, moveShot, SURE, toCamShot, trackShot, type CamStep, type CameraTrack, type MoveTag } from "./camera-motion";

/** Colour histogram size: 4 levels each of R, G and B. */
export const HIST_BINS = 64;

/** One measured video frame. Values are 0..1. */
export interface RefFrame {
  /** Media time, s. */
  t: number;
  /** Mean brightness. */
  y: number;
  /** Brightness spread (contrast). */
  ySd: number;
  r: number;
  g: number;
  b: number;
  /** Mean saturation. */
  sat: number;
  /** Mean brightness change per pixel since the previous measured frame. */
  diff: number;
  /** 1 when the top and bottom bands are black (cinema bars), else 0. */
  bars: number;
  /** Colour histogram, HIST_BINS bins summing to 1. */
  hist: number[];
  /** Change of the part that changed most since the previous frame (missing: an older scan). */
  peak?: number;
  /** Fine detail: mean brightness step between neighbouring pixels. */
  edge?: number;
  /** The darkest level (3% of the picture is darker). */
  low?: number;
  /** GRID_W×GRID_H colour cells, to tell transitions apart. */
  grid?: number[];
  /** Camera move since the last frame measured for motion (absent: not measured). */
  cam?: CamStep;
}

export interface ReferenceScan {
  duration: number;
  frames: RefFrame[];
  /** The main person, a few times a second (missing: the pose finder wasn't available). */
  subjects?: SubjectSample[];
  /** Width / height of the video (for turning moves on a tall frame). */
  aspect?: number;
}

/** The reference's music, as the beat analyzer found it (null: no sound, or no beat). */
export type RefMusic = (Pick<BeatAnalysis, "bpm" | "beats" | "downbeats" | "sections" | "energy"> & Partial<Pick<BeatAnalysis, "onsets">>) | null;

export type RefEventKind =
  /** Shot changes. */
  | "cut"
  | "whip"
  | "flashCut"
  | "dissolve"
  | "fadeBlack"
  | "fadeWhite"
  /** Effects inside a shot. */
  | "flash"
  | "punch";

export interface RefEvent {
  t: number;
  kind: RefEventKind;
  strength: number;
  /** Which transition it is (missing: a plain cut, or one that couldn't be told). */
  type?: TransitionType;
  /** The transition's length, s. */
  len?: number;
}

/** A shot change as the user can correct it. */
export interface RefChange {
  t: number;
  type: TransitionType;
  len?: number;
}

/** What the user set by hand for the shot starting at a time (ms, see shotKey). */
export interface ShotEdit {
  speed?: number;
  move?: MoveTag;
  text?: ShotText;
}

export interface TemplateEdits {
  /** The shot changes, replacing the detected ones. */
  cuts?: RefChange[];
  shots?: Record<number, ShotEdit>;
}

export const shotKey = (start: number) => Math.round(start * 1000);

/** One shot of the reference, as the review screen lists it. */
export interface ShotInfo {
  start: number;
  end: number;
  transition: TransitionType;
  speed: number;
  moves: MoveTag[];
  /** The move was measured clearly (or set by hand). */
  sure: boolean;
  text: ShotText | null;
  /** How close the person is in it (missing: not looked at). */
  framing?: Framing;
}

export const SHOT_CHANGES: RefEventKind[] = ["cut", "whip", "flashCut", "dissolve", "fadeBlack", "fadeWhite"];

export interface ReferenceReport {
  duration: number;
  shots: number;
  /** Median shot length, s. */
  medianShot: number;
  bpm: number | null;
  /** Share of cuts that land on a beat (null without music). */
  onBeat: number | null;
  /** Median shot length in beats (null without music). */
  medianBeats: number | null;
  /** Where the edit changes gear (s), if it does. */
  reveal: number | null;
  holdIntro: boolean;
  flashes: number;
  punches: number;
  transitions: Partial<Record<RefEventKind, number>>;
  motion: "calm" | "medium" | "high";
  look: LookId;
  letterbox: boolean;
  /** Templates in beats follow the song; without a usable beat the shots are kept in seconds. */
  inBeats: boolean;
  /** The shots in beats, in order (null: not in beats). */
  pattern: number[] | null;
  /** How far the picture was behind the sound (s), corrected before counting beats. */
  lag: number;
  /** The beat finder counted at half speed; the beat was doubled. */
  doubled: boolean;
  /** Camera moves found inside shots (null: the video wasn't measured for them). */
  moves: { sure: number; total: number; tags: Partial<Record<MoveTag, number>> } | null;
  /** How close the person is in its shots (null: the shots weren't looked at for people). */
  framing: Partial<Record<Framing, number>> | null;
  warnings: string[];
}

export interface ReferenceTemplate {
  preset: StylePreset;
  report: ReferenceReport;
  events: RefEvent[];
  shots: ShotInfo[];
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
const median = (v: number[]) => quantile(v, 0.5);
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** Half the L1 distance of two histograms: 0 same colours … 1 nothing in common. */
export function histDistance(a: number[], b: number[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - (b[i] ?? 0));
  return d / 2;
}

/** Index of the last frame at or before t (0 if none). */
function idxAt(frames: RefFrame[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/* ------------------------------------------------------------------ */
/* 1. Find the cuts, transitions and effects                           */
/* ------------------------------------------------------------------ */

const CUT_HIST = 0.3;
const BLACK = 0.07;
const WHITE = 0.9;

/**
 * Shot changes and in-shot effects, in time order.
 * - cut: the colours change at once.
 * - flash / flashCut: a short burst of white; a flashCut changes the shot behind it.
 * - fadeBlack / fadeWhite: the picture goes through black or white over a moment.
 * - dissolve: the colours change steadily over about half a second with no single jump.
 * - whip: a cut inside heavy motion (whip pans, zoom blurs).
 * - punch: a sudden jolt inside a shot (zoom punch, shake) with the same colours.
 */
export function detectEvents(frames: RefFrame[]): RefEvent[] {
  const n = frames.length;
  if (n < 3) return [];
  const h = frames.map((f, i) => (i ? histDistance(frames[i - 1].hist, f.hist) : 0));
  const d = frames.map((f) => f.diff);
  const localMedian = (arr: number[], i: number, span = 1) => {
    const a = idxAt(frames, frames[i].t - span);
    const b = idxAt(frames, frames[i].t + span);
    const vals: number[] = [];
    for (let k = a; k <= b; k++) if (k !== i && k > 0) vals.push(arr[k]);
    return median(vals);
  };

  // Hard cuts: a colour jump well above the shot's own change.
  let cuts: RefEvent[] = [];
  for (let i = 1; i < n; i++) {
    const base = localMedian(h, i);
    const dBase = localMedian(d, i);
    const colour = h[i] >= CUT_HIST && h[i] >= base * 2.5 + 0.08;
    // Shots with similar colours: the picture itself changes everywhere at once.
    const picture = h[i] >= 0.16 && d[i] >= 0.16 && d[i] >= dBase * 3 + 0.05 && h[i] >= base * 3 + 0.05;
    if (colour || picture) cuts.push({ t: frames[i].t, kind: "cut", strength: Math.max(h[i], d[i]) });
  }
  cuts = suppress(cuts, 0.12);

  const events: RefEvent[] = [];
  const consumed = new Set<RefEvent>();
  const takeCutsIn = (a: number, b: number) => {
    for (const c of cuts) if (c.t >= a && c.t <= b) consumed.add(c);
  };

  // White flashes (short bright runs) and fades through black or white (longer runs).
  const runs = (test: (f: RefFrame) => boolean) => {
    const out: [number, number][] = [];
    let s = -1;
    for (let i = 0; i <= n; i++) {
      const on = i < n && test(frames[i]);
      if (on && s < 0) s = i;
      if (!on && s >= 0) {
        out.push([s, i - 1]);
        s = -1;
      }
    }
    return out;
  };
  const around = (i: number, dt: number) => frames[idxAt(frames, frames[i].t + dt)];

  for (const [a, b] of runs((f) => f.y >= WHITE)) {
    const before = around(a, -0.2);
    const after = around(b, 0.2);
    if (a === 0 || before.y >= WHITE || after.y >= WHITE) continue; // a white picture, not a flash
    const len = frames[b].t - frames[a].t;
    const changed = histDistance(before.hist, after.hist) >= 0.3;
    // Did it ramp up (a fade) or jump (a flash)?
    const ramp = around(a, -0.15).y < WHITE && frames[a].y - around(a, -0.15).y < 0.35 && len >= 0.25;
    const t = (frames[a].t + frames[b].t) / 2;
    if (ramp && changed) events.push({ t, kind: "fadeWhite", strength: 1 });
    else events.push({ t, kind: changed ? "flashCut" : "flash", strength: clamp(frames[a].y - Math.min(before.y, after.y), 0, 1) });
    takeCutsIn(frames[a].t - 0.25, frames[b].t + 0.25);
  }
  for (const [a, b] of runs((f) => f.y <= BLACK)) {
    if (a === 0 || b === n - 1) continue; // fade in from black / out to black at the ends
    const before = around(a, -0.3);
    const after = around(b, 0.3);
    if (before.y <= BLACK || after.y <= BLACK) continue;
    const t = (frames[a].t + frames[b].t) / 2;
    events.push({ t, kind: "fadeBlack", strength: 1 });
    takeCutsIn(frames[a].t - 0.4, frames[b].t + 0.4);
  }

  // Cuts inside heavy motion: whips and zoom blurs.
  const shotMotion = median(d.slice(1));
  for (const c of cuts) {
    if (consumed.has(c)) continue;
    const i = idxAt(frames, c.t);
    const near = [i - 2, i - 1, i + 1, i + 2].filter((k) => k > 0 && k < n).map((k) => d[k]);
    const whip = near.length >= 3 && median(near) >= Math.max(0.09, shotMotion * 3);
    events.push({ ...c, kind: whip ? "whip" : "cut" });
  }

  // Dissolves: a big colour change over ~0.3–0.8 s with no single jump.
  const changes = () => events.filter((e) => SHOT_CHANGES.includes(e.kind));
  for (let i = 1; i < n; i++) {
    const j = idxAt(frames, frames[i].t - 0.5);
    if (j >= i - 3) continue; // too few frames in the window to tell
    const total = histDistance(frames[j].hist, frames[i].hist);
    let step = 0;
    for (let k = j + 1; k <= i; k++) step = Math.max(step, h[k]);
    if (total < 0.45 || step >= CUT_HIST * 0.8 || step > total * 0.45) continue;
    const t = (frames[j].t + frames[i].t) / 2;
    if (changes().some((e) => Math.abs(e.t - t) < 0.6)) continue;
    // Steady, not one camera move: the middle frame sits between the two ends.
    const m = frames[idxAt(frames, t)];
    if (histDistance(frames[j].hist, m.hist) > total * 0.85 || histDistance(m.hist, frames[i].hist) > total * 0.85) continue;
    events.push({ t, kind: "dissolve", strength: total });
  }

  // Punches: a jolt in the picture that keeps the colours (zoom punch, shake, speed ramp).
  const dMed = shotMotion;
  for (let i = 1; i < n; i++) {
    if (d[i] < Math.max(0.07, dMed * 3.5) || h[i] >= CUT_HIST * 0.6) continue;
    if (d[i] < localMedian(d, i, 0.6) * 2.5) continue;
    if (events.some((e) => Math.abs(e.t - frames[i].t) < 0.2)) continue;
    events.push({ t: frames[i].t, kind: "punch", strength: d[i] });
  }

  const merged = [...suppress(events.filter((e) => e.kind === "punch"), 0.18), ...events.filter((e) => e.kind !== "punch")];
  return merged.sort((a, b) => a.t - b.t);
}

/** Keep the strongest event within each `gap` seconds. */
function suppress(events: RefEvent[], gap: number): RefEvent[] {
  const byStrength = [...events].sort((a, b) => b.strength - a.strength);
  const kept: RefEvent[] = [];
  for (const e of byStrength) if (!kept.some((k) => Math.abs(k.t - e.t) < gap)) kept.push(e);
  return kept.sort((a, b) => a.t - b.t);
}

/* ------------------------------------------------------------------ */
/* 2. Colour, motion and framing                                       */
/* ------------------------------------------------------------------ */

interface Picture {
  look: LookId;
  looks: Partial<Record<LookId, number>>;
  accent: string;
  letterbox: boolean;
}

export function measurePicture(frames: RefFrame[]): Picture {
  const normal = frames.filter((f) => f.y > BLACK + 0.03 && f.y < WHITE - 0.03);
  const fs = normal.length ? normal : frames;
  const sat = mean(fs.map((f) => f.sat));
  const contrast = mean(fs.map((f) => f.ySd));
  const warmth = mean(fs.map((f) => f.r - f.b));
  const bright = mean(fs.map((f) => f.y));
  const tint = mean(fs.map((f) => f.r + f.b - 2 * f.g)); // magenta (+) or green (−)
  const looks: Partial<Record<LookId, number>> = {};
  const add = (k: LookId, w: number) => (looks[k] = (looks[k] ?? 0) + w);
  if (sat < 0.07) {
    add("bw", 3);
    if (contrast > 0.24) add("noir", 2);
  } else {
    if (warmth > 0.07) add("warm", 2 + warmth * 8);
    if (warmth > 0.1 && bright > 0.5) add("gold", 1);
    if (warmth < -0.04) add("cool", 2 - warmth * 8);
    if (sat > 0.4) add("vivid", 2);
    if (sat > 0.35 && contrast > 0.24) add("punch", 2);
    if (contrast < 0.17) {
      add("matte", 1.5);
      add("film", 1);
    }
    if (sat < 0.22 && warmth > 0.03) add("vintage", 1.5);
    if (tint > 0.06 && warmth > 0.02) add("rose", 1);
    if (sat >= 0.2 && sat <= 0.45 && warmth > 0.02 && warmth < 0.12 && contrast >= 0.2) add("tealOrange", 1);
  }
  if (!Object.keys(looks).length) add("none", 2);
  const look = (Object.entries(looks) as [LookId, number][]).sort((a, b) => b[1] - a[1])[0][0];

  // Accent: the reel's most colourful moments, brightened.
  const colourful = [...fs].sort((a, b) => b.sat - a.sat).slice(0, Math.max(1, Math.round(fs.length * 0.2)));
  const rgb = [mean(colourful.map((f) => f.r)), mean(colourful.map((f) => f.g)), mean(colourful.map((f) => f.b))];
  const top = Math.max(...rgb, 0.01);
  const lo = Math.min(...rgb);
  const accent =
    "#" +
    rgb
      .map((v) => {
        // Stretch towards full saturation and brightness so the dot reads on a dark panel.
        const s = top - lo > 0.02 ? (v - lo) / (top - lo) : 0.6;
        return Math.round(clamp(0.35 + s * 0.6, 0, 1) * 255)
          .toString(16)
          .padStart(2, "0");
      })
      .join("");

  const letterbox = frames.length > 0 && mean(frames.map((f) => f.bars)) > 0.6;
  return { look, looks, accent, letterbox };
}

/** How much the picture moves inside shots: 0 still … 1 very busy. */
export function measureMotion(frames: RefFrame[], events: RefEvent[]): number {
  const quiet = frames.filter((f, i) => i > 0 && !events.some((e) => Math.abs(e.t - f.t) < 0.15));
  const m = median(quiet.map((f) => f.diff));
  return clamp((m - 0.008) / 0.06, 0, 1);
}

/* ------------------------------------------------------------------ */
/* 3. The edit in beats                                                */
/* ------------------------------------------------------------------ */

/** Shot lengths a template uses, in beats. */
const BEAT_STEPS = [0.5, 1, 2, 3, 4, 6, 8, 12, 16];
function toStep(beats: number): number {
  let best = BEAT_STEPS[0];
  for (const s of BEAT_STEPS) if (Math.abs(Math.log(s / beats)) < Math.abs(Math.log(best / Math.max(beats, 0.01)))) best = s;
  return best;
}
const range = (vals: number[]): [number, number] => {
  const lo = toStep(quantile(vals, 0.25));
  return [lo, Math.max(lo, toStep(quantile(vals, 0.75)))];
};

/** The first big lift in the music (a drop or chorus), like the generator's firstDrop. */
function musicDrop(music: NonNullable<RefMusic>): number | null {
  const named = music.sections.find((s) => s.start > 0.8 && s.energy >= 0.6 && (s.label === "drop" || s.label === "chorus"));
  if (named) return named.start;
  let best: number | null = null;
  let jump = 0.15;
  for (let k = 1; k < music.sections.length; k++) {
    const d = music.sections[k].energy - music.sections[k - 1].energy;
    if (music.sections[k].start > 0.8 && d > jump) {
      jump = d;
      best = music.sections[k].start;
    }
  }
  return best;
}

interface Shot {
  start: number;
  end: number;
}

/** Where time t sits on a beat grid, in beats (fractional), carrying on past either end. */
export function beatPosition(beats: number[], t: number): number {
  const n = beats.length;
  if (n < 2) return 0;
  if (t <= beats[0]) return (t - beats[0]) / (beats[1] - beats[0]);
  if (t >= beats[n - 1]) return n - 1 + (t - beats[n - 1]) / (beats[n - 1] - beats[n - 2]);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (beats[m] <= t) lo = m;
    else hi = m;
  }
  return lo + (t - beats[lo]) / (beats[hi] - beats[lo]);
}

/** Distance (s) from t to the nearest time in a sorted list. */
function nearestGap(sorted: number[], t: number): { d: number; at: number } {
  let lo = 0;
  let hi = sorted.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (sorted[m] <= t) lo = m;
    else hi = m;
  }
  const a = sorted[lo];
  const b = sorted[hi];
  return Math.abs(t - a) <= Math.abs(t - b) ? { d: t - a, at: a } : { d: t - b, at: b };
}

export interface BeatGrid {
  beats: number[];
  bpm: number;
  /** The picture's lag behind the sound (s): subtract it from cut times. */
  lag: number;
  /** The beat finder counted at half speed; the grid has the in-between beats added. */
  doubled: boolean;
}

/**
 * Line the cuts up with the music's beat:
 * - a steady lag (the picture a little behind or ahead of the sound, from how the video was saved
 *   or measured) is found from the cuts near a beat and taken out;
 * - when many cuts land halfway between the beats the beat finder heard, the song really moves
 *   twice as fast: those halves become beats.
 */
export function fitBeatGrid(beats: number[], bpm: number, cuts: number[]): BeatGrid {
  if (beats.length < 2 || !cuts.length) return { beats, bpm, lag: 0, doubled: false };
  const period = 60 / bpm;
  // Only an edit that clearly follows the beat shows a lag: most cuts near a beat, all off by
  // about the same amount. Cuts placed freely would make up a lag that isn't there.
  const near = cuts.map((t) => nearestGap(beats, t).d).filter((d) => Math.abs(d) <= Math.min(0.15, period * 0.3));
  let lag = 0;
  if (near.length >= 4 && near.length >= cuts.length * 0.6) {
    const m = median(near);
    const spread = median(near.map((d) => Math.abs(d - m)));
    if (Math.abs(m) >= 0.015 && spread <= 0.025) lag = clamp(m, -0.12, 0.12);
  }
  const fixed = cuts.map((t) => t - lag);
  // Double only on clear evidence: nearly every cut on a beat or exactly halfway, a fair share
  // halfway, and a tempo that stays believable.
  const tight = Math.min(0.04, period * 0.08);
  const mids = beats.slice(1).map((b, i) => (b + beats[i]) / 2);
  const whole = fixed.filter((t) => Math.abs(nearestGap(beats, t).d) <= tight).length;
  const half = mids.length ? fixed.filter((t) => Math.abs(nearestGap(mids, t).d) <= tight).length : 0;
  if (bpm * 2 <= 200 && half >= 3 && half >= 0.35 * (whole + half) && whole + half >= 0.75 * fixed.length) {
    const doubled: number[] = [];
    beats.forEach((b, i) => {
      doubled.push(b);
      if (i < mids.length) doubled.push(mids[i]);
    });
    return { beats: doubled, bpm: bpm * 2, lag, doubled: true };
  }
  return { beats, bpm, lag, doubled: false };
}

/** Resample a curve from one hop to another (nearest earlier value). */
function resample(values: number[], from: number, to: number): number[] {
  if (Math.abs(from - to) < 1e-6) return values;
  const n = Math.floor((values.length * from) / to);
  return Array.from({ length: n }, (_, i) => values[Math.min(values.length - 1, Math.floor((i * to) / from))]);
}

export interface SoundMatch {
  /** Song time = reference time + offset. */
  offset: number;
  /** How alike the two sounds are where they overlap, 0..1. */
  score: number;
  /** Share of the reference's note starts found in the song at that offset (null: none kept). */
  onsets: number | null;
}

/**
 * Is the user's song the reference's song? Slide the reference's loudness along the song's and
 * take the place they line up best, then fine-tune it on the note starts (to a few ms). Null when
 * the two aren't the same music (another song, a sped-up version, or talking over it).
 */
export function matchReferenceSound(
  cues: Pick<ReferenceCues, "hop" | "sound" | "onsets">,
  song: { energy: { hop: number; values: number[] }; onsets?: { time: number }[] },
): SoundMatch | null {
  const hop = song.energy.hop;
  if (!(hop > 0) || !(cues.hop > 0) || !cues.sound.length) return null;
  const ref = resample(cues.sound, cues.hop, hop);
  const s = song.energy.values;
  const N = ref.length;
  const M = s.length;
  if (N < 30 || M < 30) return null;
  const refMean = mean(ref);
  if (Math.sqrt(mean(ref.map((v) => (v - refMean) ** 2))) < 0.03) return null; // flat: nothing to recognise

  // Most of the reference must lie inside the song.
  const minOverlap = Math.max(30, Math.round(N * 0.85));
  const scores: { k: number; ncc: number }[] = [];
  for (let k = minOverlap - N; k <= M - minOverlap; k++) {
    const i0 = Math.max(0, -k);
    const i1 = Math.min(N, M - k);
    const n = i1 - i0;
    if (n < minOverlap) continue;
    let sa = 0;
    let sb = 0;
    let saa = 0;
    let sbb = 0;
    let sab = 0;
    for (let i = i0; i < i1; i++) {
      const a = ref[i];
      const b = s[i + k];
      sa += a;
      sb += b;
      saa += a * a;
      sbb += b * b;
      sab += a * b;
    }
    const va = saa - (sa * sa) / n;
    const vb = sbb - (sb * sb) / n;
    if (va <= 1e-9 || vb <= 1e-9) continue;
    scores.push({ k, ncc: (sab - (sa * sb) / n) / Math.sqrt(va * vb) });
  }
  // The best few places, at least 2 s apart (a chorus can come back; any of them will do).
  const peaks: { k: number; ncc: number }[] = [];
  for (const c of [...scores].sort((a, b) => b.ncc - a.ncc)) {
    if (c.ncc < 0.6 || peaks.length >= 4) break;
    if (peaks.every((p) => Math.abs(p.k - c.k) * hop >= 2)) peaks.push(c);
  }
  if (!peaks.length) return null;

  const songOnsets = (song.onsets ?? []).map((o) => o.time).sort((a, b) => a - b);
  if (cues.onsets.length < 8 || songOnsets.length < 8) {
    // Nothing finer to go on: only a very close loudness match counts.
    const p = peaks[0];
    return p.ncc >= 0.92 ? { offset: Math.round(p.k * hop * 1000) / 1000, score: r2(p.ncc), onsets: null } : null;
  }

  // Loudness alone can look alike between songs. The note starts decide, and place it to a few
  // ms: most of the reference's must line up with the song's, clearly more than chance would.
  const WINDOW = 0.035;
  const hits = (shift: number) => cues.onsets.filter((t) => Math.abs(nearestGap(songOnsets, t + shift).d) <= WINDOW).length;
  let best: SoundMatch | null = null;
  for (const p of peaks) {
    const base = p.k * hop;
    let shift = base;
    let most = -1;
    for (let d = -hop * 1.5; d <= hop * 1.5 + 1e-9; d += 0.005) {
      const h = hits(base + d);
      if (h > most || (h === most && Math.abs(d) < Math.abs(shift - base))) {
        most = h;
        shift = base + d;
      }
    }
    const share = most / cues.onsets.length;
    // How often a note start would line up by chance, from how busy the song is there.
    const from = Math.max(0, shift);
    const to = Math.min(songOnsets[songOnsets.length - 1], shift + N * hop);
    const density = songOnsets.filter((t) => t >= from && t <= to).length / Math.max(1, to - from);
    const chance = 1 - Math.exp(-density * WINDOW * 2);
    if (share >= Math.max(0.5, chance + 0.3) && (!best || share > (best.onsets ?? 0))) {
      best = { offset: Math.round(shift * 1000) / 1000, score: r2(p.ncc), onsets: r2(share) };
    }
  }
  return best;
}

/**
 * Where the cutting changes gear: the split that leaves each side most even (least spread of
 * log shot length), kept only with 2+ shots each side and at least a 1.7× change in pace.
 */
function gearChange(lengths: number[]): number | null {
  const logs = lengths.map((l) => Math.log(Math.max(l, 0.01)));
  const spread = (v: number[]) => {
    const m = mean(v);
    return v.reduce((s, x) => s + (x - m) ** 2, 0);
  };
  let best: number | null = null;
  let bestCost = Infinity;
  for (let k = 2; k <= lengths.length - 2; k++) {
    const cost = spread(logs.slice(0, k)) + spread(logs.slice(k));
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = k;
    }
  }
  if (best == null) return null;
  const ratio = median(lengths.slice(0, best)) / median(lengths.slice(best));
  return Math.abs(Math.log(ratio)) >= Math.log(1.7) ? best : null;
}

const TRANSITION_KIND: Partial<Record<TransitionType, RefEventKind>> = { crossfade: "dissolve", flash: "flashCut", fadeBlack: "fadeBlack", fadeWhite: "fadeWhite", whipLeft: "whip", whipRight: "whip" };
const KIND_TRANSITION: Partial<Record<RefEventKind, TransitionType>> = { dissolve: "crossfade", flashCut: "flash", fadeBlack: "fadeBlack", fadeWhite: "fadeWhite", whip: "whipLeft" };

/** Name each shot change's transition, and find the gradual ones the colour jumps missed. */
export function readChanges(frames: RefFrame[], events: RefEvent[], duration: number): RefEvent[] {
  if (!frames.some((f) => f.grid)) return events;
  const found = events.filter((e) => SHOT_CHANGES.includes(e.kind)).sort((a, b) => a.t - b.t);
  // Gradual changes without any jump: a clearly different picture half a second later.
  const at = (t: number) => frames[idxAt(frames, t)];
  for (let t = 0.4; t < duration - 0.4; t += 0.1) {
    if (found.some((e) => Math.abs(e.t - t) < 0.55)) continue;
    const a = at(t - 0.3);
    const b = at(t + 0.3);
    if (!a.grid || !b.grid || gridDistance(a.grid, b.grid) < 22 || histDistance(a.hist, b.hist) < 0.3) continue;
    const read = readTransition(frames, t, t - 0.4, t + 0.4);
    if (read && Math.abs(read.t - t) < 0.15) found.push({ t: read.t, kind: TRANSITION_KIND[read.type] ?? "cut", strength: 1, type: read.type, len: read.len });
  }
  found.sort((a, b) => a.t - b.t);
  const changes: RefEvent[] = [];
  found.forEach((e, k) => {
    // Look between the neighbouring changes only, at a few window positions: the colour jump that
    // was found isn't always the middle of the transition.
    const prev = changes[changes.length - 1];
    const from = prev ? prev.t + Math.max(0.06, (prev.len ?? 0) / 2) : 0;
    const to = k + 1 < found.length ? found[k + 1].t - Math.min(0.22, (found[k + 1].t - e.t) / 2) : duration;
    let read = e.type ? null : readTransition(frames, e.t, from, to);
    if (!e.type) {
      for (const [shift, reach] of [[-0.16, 0.34], [0.16, 0.34], [0, 0.45]]) {
        const other = readTransition(frames, e.t + shift, from, to, reach);
        if (other && (!read || other.left < read.left - 0.04)) read = other;
      }
    }
    let next = e;
    if (read && Math.abs(read.t - e.t) < 0.32) {
      // A short burst of white is a flash; a slow one is a fade through white.
      const white = e.kind === "flashCut" || read.type === "fadeWhite";
      const type: TransitionType = white ? (read.len <= 0.27 ? "flash" : "fadeWhite") : read.type;
      next = { t: read.t, kind: TRANSITION_KIND[type] ?? "cut", strength: e.strength, type, len: read.len };
    }
    // Two jumps inside one transition are one change.
    if (prev && next.t - prev.t < Math.max(0.18, ((prev.len ?? 0) + (next.len ?? 0)) / 2 - 0.1)) {
      if (!prev.type && next.type) changes[changes.length - 1] = next;
    } else changes.push(next);
  });
  // Jolts inside a transition are part of it, not effects of their own.
  const rest = events.filter((e) => !SHOT_CHANGES.includes(e.kind) && !changes.some((c) => Math.abs(c.t - e.t) < (c.len ?? 0) / 2 + 0.12));
  return [...changes, ...rest].sort((a, b) => a.t - b.t);
}

/**
 * Was the shot's video slowed down? Slow motion without made-up in-between frames repeats each
 * frame, so every second one barely differs. Only visible while the camera holds still.
 */
export function shotSpeed(frames: RefFrame[], from: number, to: number): number {
  const v = frames.filter((f) => f.t > from && f.t < to && f.peak != null).map((f) => f.peak!);
  if (v.length < 10) return 1;
  if (quantile(v, 0.8) < 0.0015) return 1; // nothing moves enough to tell
  // A repeat stands out against the frames right around it, not against the whole shot (a zoom
  // that slows down is not slow motion).
  let repeats = 0;
  for (let i = 0; i < v.length; i++) if (v[i] < Math.max(...v.slice(Math.max(0, i - 2), i + 3)) * 0.3) repeats++;
  const share = repeats / v.length;
  return share >= 0.3 && share <= 0.75 ? 0.5 : 1;
}

/** The reel's overall colour, from the frames that aren't a flash or a fade. */
function measureTone(frames: RefFrame[]): Tone {
  const normal = frames.filter((f) => f.y > BLACK + 0.03 && f.y < WHITE - 0.03);
  const fs = normal.length ? normal : frames;
  const m = (get: (f: RefFrame) => number) => Math.round(mean(fs.map(get)) * 1000) / 1000;
  return { y: m((f) => f.y), sd: m((f) => f.ySd), sat: m((f) => f.sat), r: m((f) => f.r), g: m((f) => f.g), b: m((f) => f.b), ...(fs.every((f) => f.low != null) ? { low: m((f) => f.low!) } : {}) };
}

const measuredEvents = new WeakMap<ReferenceScan, RefEvent[]>();

export function buildReferenceTemplate(scan: ReferenceScan, music: RefMusic, meta: { id: string; name: string; source?: string }, edits: TemplateEdits = {}): ReferenceTemplate {
  const warnings: string[] = [];
  const frames = scan.frames.filter((f) => f.t >= 0 && f.t <= scan.duration + 0.1).sort((a, b) => a.t - b.t);
  if (frames.length < 10) throw new Error("Couldn't read enough of the video to measure it. Try another file.");
  // Reading the reel is the slow part and corrections don't change it: kept for the next rebuild.
  let events = measuredEvents.get(scan);
  if (!events) measuredEvents.set(scan, (events = readChanges(frames, detectEvents(frames), scan.duration)));
  if (edits.cuts) {
    const byHand: RefEvent[] = edits.cuts.map((c) => ({ t: c.t, kind: TRANSITION_KIND[c.type] ?? "cut", strength: 1, ...(c.type !== "cut" ? { type: c.type, len: c.len } : {}) }));
    events = [...byHand, ...events.filter((e) => !SHOT_CHANGES.includes(e.kind))].sort((a, b) => a.t - b.t);
  }
  const changes = events.filter((e) => SHOT_CHANGES.includes(e.kind) && e.t > 0.15 && e.t < scan.duration - 0.15);
  const flashes = events.filter((e) => e.kind === "flash");
  const punches = events.filter((e) => e.kind === "punch");

  const bounds = [0, ...changes.map((e) => e.t), scan.duration];
  const shots: Shot[] = [];
  for (let k = 0; k + 1 < bounds.length; k++) if (bounds[k + 1] - bounds[k] > 0.05) shots.push({ start: bounds[k], end: bounds[k + 1] });
  if (shots.length < 2) warnings.push("Only one shot was found: the template keeps long shots.");
  // The last shot is often cut short by the end of the video: leave it out of the timing.
  const timed = shots.length > 2 ? shots.slice(0, -1) : shots;
  const secs = timed.map((s) => s.end - s.start);

  const heard = (music?.beats ?? []).map((b) => b.time).sort((a, b) => a - b);
  const heardBpm = music && music.bpm > 0 && heard.length >= 8 ? music.bpm : null;
  if (!music) warnings.push("No music found in this video: the shot lengths are kept in seconds.");
  else if (!heardBpm) warnings.push("No steady beat in this video's music: the shot lengths are kept in seconds.");
  // Line the cuts up with the beat: take out the picture's lag, fix a beat heard at half speed.
  const grid = heardBpm ? fitBeatGrid(heard, heardBpm, changes.map((e) => e.t)) : { beats: heard, bpm: 0, lag: 0, doubled: false };
  const beats = grid.beats;
  const bpm = heardBpm ? grid.bpm : null;
  const period = bpm ? 60 / bpm : 0;
  const lagged = (t: number) => t - grid.lag;

  // How tightly the cuts sit on the beat (or exactly halfway between two).
  let onBeat: number | null = null;
  const tol = clamp(period * 0.22, 0.08, 0.15);
  const halfTol = Math.min(0.04, period * 0.08);
  /** On the beat, loosely (for the share of cuts on the beat), or tightly (to lock it to the beat). */
  const isOnBeat = (t: number, tight = false) => {
    if (!bpm) return false;
    const p = beatPosition(beats, lagged(t));
    const off = Math.abs(p - Math.round(p * 2) / 2) * period;
    const whole = Number.isInteger(Math.round(p * 2) / 2);
    if (tight) return off <= (whole ? Math.min(0.05, period * 0.12) : halfTol);
    return whole ? off <= tol : off <= halfTol;
  };
  if (bpm && changes.length) {
    onBeat = changes.filter((e) => isOnBeat(e.t)).length / changes.length;
    if (onBeat < 0.4) warnings.push("The cuts in this video don't follow its beat closely; the template follows yours loosely too.");
  }
  const inBeats = !!bpm && (onBeat ?? 1) >= 0.4;

  // Shot lengths in beats, counted on the grid: each cut locked to its nearest half beat, so small
  // timing errors don't add up and tempo drift in the reference doesn't stretch the count.
  const qPos = (t: number) => Math.round(beatPosition(beats, lagged(t)) * 2) / 2;
  const beatLens = inBeats
    ? timed.map((s, k) => {
        const a = k === 0 ? beatPosition(beats, lagged(s.start)) : qPos(s.start);
        return Math.max(0.5, Math.round((qPos(s.end) - a) * 2) / 2);
      })
    : [];

  // The edit's structure: a held first shot, or a change of pace at a reveal.
  const lens = inBeats ? beatLens : secs;
  const rest = lens.slice(1);
  const holdIntro = shots.length >= 4 && lens[0] >= (inBeats ? 4 : 2) && lens[0] >= 2.5 * median(rest);
  let revealIdx: number | null = holdIntro ? 1 : gearChange(lens);
  const drop = music ? musicDrop(music) : null;
  if (revealIdx == null && drop != null) {
    const k = shots.findIndex((s) => s.start >= drop - 0.2);
    if (k >= 2 && k <= timed.length - 2) revealIdx = k;
  }
  const reveal = revealIdx != null ? shots[revealIdx].start : null;

  const nearReveal = reveal != null ? events.find((e) => Math.abs(e.t - reveal) <= 0.2 && e.kind !== "cut" && e.kind !== "dissolve") : undefined;
  const revealFx: FxKind | undefined = !nearReveal
    ? undefined
    : nearReveal.kind === "flash" || nearReveal.kind === "flashCut" || nearReveal.kind === "fadeWhite"
      ? "flash"
      : nearReveal.kind === "whip"
        ? "shake"
        : "zoomPunch";
  const beforeReveal = (e: RefEvent) => reveal != null && e.t < reveal - 0.2;

  let recipe: CutRecipe | undefined;
  if (inBeats) {
    const k = revealIdx ?? 0;
    const introLens = holdIntro ? [lens[0]] : lens.slice(0, Math.min(k, lens.length));
    const mainLens = lens.slice(Math.min(k, lens.length - 1));
    const main = range(mainLens.length ? mainLens : lens);
    const intro: [number, number] = holdIntro ? [Math.max(4, toStep(lens[0] * 0.5)), Math.max(8, toStep(lens[0]))] : introLens.length ? range(introLens) : main;
    // Shot for shot: before the reveal (ending on it) and from it (repeated to the end).
    const cap = (v: number[]) => v.slice(0, 96);
    // When the video ends on a beat, the last shot is whole: the copy includes it.
    const last = shots.length > 2 ? shots[shots.length - 1] : null;
    const lastBeats = last ? beatPosition(beats, lagged(last.end)) - qPos(last.start) : 0;
    const all = last && lastBeats >= 0.9 && Math.abs(lastBeats - Math.round(lastBeats)) < 0.12 ? [...lens, Math.round(lastBeats)] : lens;
    const pattern =
      revealIdx != null ? { intro: cap(holdIntro ? [all[0]] : all.slice(0, revealIdx)), main: cap(all.slice(revealIdx)) } : { intro: [], main: cap(all) };
    if (!pattern.main.length) pattern.main = cap(all);
    recipe = {
      intro,
      main,
      ...(holdIntro ? { holdIntro: true } : {}),
      ...(revealFx ? { revealFx } : {}),
      ...([...flashes, ...punches].filter(beforeReveal).length >= 2 ? { introFx: true } : {}),
      refBpm: Math.round(bpm! * 10) / 10,
      ...(pattern.main.length ? { pattern } : {}),
    };
  }

  // The edit moment by moment, to copy it exactly when the user's song is this song.
  const ms = (t: number) => Math.round(lagged(t) * 1000) / 1000;
  const cues: ReferenceCues = {
    duration: r2(scan.duration),
    cuts: changes.map((e) => ({ t: ms(e.t), kind: e.kind as ReferenceCues["cuts"][number]["kind"], onBeat: isOnBeat(e.t, true), ...(e.type ? { type: e.type } : {}) })),
    fx: [...flashes.map((e) => ({ t: ms(e.t), kind: "flash" as FxKind })), ...punches.map((e) => ({ t: ms(e.t), kind: "zoomPunch" as FxKind }))].sort((a, b) => a.t - b.t),
    reveal: reveal == null ? null : ms(reveal),
    hop: music?.energy.hop ?? 0.1,
    sound: (music?.energy.values ?? []).slice(0, Math.ceil(scan.duration / (music?.energy.hop || 0.1)) + 1).map(r2),
    onsets: [...(music?.onsets ?? [])]
      .filter((o) => o.time <= scan.duration)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 400)
      .map((o) => Math.round(o.time * 1000) / 1000)
      .sort((a, b) => a - b),
  };

  // Transitions: how often the shot change is more than a plain cut, and which kinds.
  const count = (k: RefEventKind) => changes.filter((e) => e.kind === k).length;
  const soft = changes.length - count("cut");
  const transitionRate = changes.length ? clamp(soft / changes.length, 0.02, 0.95) : 0.3;
  const transitions: Partial<Record<TransitionType, number>> = {};
  const addT = (t: TransitionType, w: number) => w > 0 && (transitions[t] = (transitions[t] ?? 0) + w);
  addT("crossfade", count("dissolve"));
  addT("fadeBlack", count("fadeBlack"));
  addT("fadeWhite", count("fadeWhite"));
  addT("flash", count("flashCut"));
  addT("whipLeft", count("whip") * 0.4);
  addT("whipRight", count("whip") * 0.4);
  addT("zoomBlur", count("whip") * 0.4);
  if (!Object.keys(transitions).length) Object.assign(transitions, { crossfade: 1, zoomIn: 0.5 });

  // Motion inside shots, and the beat effects on top.
  const motion = measureMotion(frames, events);
  const motions: Partial<Record<MotionPreset, number>> =
    motion < 0.3
      ? { kenBurns: 3, zoomIn: 2, zoomOut: 2, driftH: 1 }
      : motion < 0.65
        ? { zoomIn: 3, kenBurns: 2, panLeft: 1.5, panRight: 1.5, centerZoom: 1.5, springIn: 1 }
        : { beatPulse: 3, centerZoom: 2, dynamicScale: 2, shake: 1, elasticPop: 1.5, zoomIn: 1 };
  const strongBeats = bpm ? Math.max(1, music!.downbeats.length || beats.length / 4) : Math.max(1, scan.duration / 2);
  const beatFx: Partial<Record<FxKind, number>> = {};
  const fxShare = (n: number) => r2(clamp(n / strongBeats, 0, 0.4));
  if (flashes.length) beatFx.flash = fxShare(flashes.length);
  if (punches.length) beatFx.zoomPunch = fxShare(punches.length);
  if (punches.length / Math.max(1, scan.duration) > 0.6) beatFx.shake = 0.2;

  // Camera moves inside each shot (zoom, pan, turn, shake), to copy onto the user's photos.
  const measured = frames.some((f) => f.cam);
  // Each shot is measured between its transitions.
  const change = (t: number) => changes.find((e) => Math.abs(e.t - t) < 0.001);
  const inner = (s: Shot): [number, number] => [s.start + (change(s.start)?.len ?? 0) / 2, s.end - (change(s.end)?.len ?? 0) / 2];
  const camShots = measured ? shots.map((s) => toCamShot(trackShot(frames, ...inner(s), scan.aspect ?? 9 / 16))) : [];
  // What the user set by hand wins over what was measured.
  const set = shots.map((s) => edits.shots?.[shotKey(s.start)] ?? {});
  set.forEach((e, k) => {
    if (e.move) camShots[k] = moveShot(e.move, shots[k].end - shots[k].start);
  });
  for (let k = 0; k < shots.length; k++) camShots[k] ??= moveShot("still", shots[k].end - shots[k].start, false);
  const speeds = shots.map((s, k) => set[k].speed ?? shotSpeed(frames, inner(s)[0] + 0.05, inner(s)[1] - 0.05));
  // What each shot shows (from the people found while it was measured), to fill it with footage like it.
  const looks: (ShotLook | null)[] = scan.subjects?.length ? shots.map((s) => lookOf(scan.subjects!, ...inner(s))) : shots.map(() => null);
  const refShots: RefShot[] = shots.map((s, k) => {
    const e = change(s.start);
    const type: TransitionType = e ? (e.type ?? KIND_TRANSITION[e.kind] ?? "cut") : "cut";
    const look = looks[k];
    return {
      transition: type,
      ...(e?.len && type !== "cut" ? { transitionLen: e.len } : {}),
      ...(speeds[k] !== 1 ? { speed: speeds[k] } : {}),
      ...(set[k].text?.content.trim() ? { text: set[k].text } : {}),
      ...(look ? { look } : {}),
    };
  });
  if (scan.subjects && !scan.subjects.some((x) => x.box)) warnings.push("No person found in this reel: your clips are matched to its shots by movement only.");
  const camera: CameraTrack | undefined =
    camShots.some((c) => c.set || (c.conf >= SURE && !(c.tags.length === 1 && c.tags[0] === "still"))) ? { shots: camShots, reveal: revealIdx } : undefined;
  if (measured && camShots.length && !camera) warnings.push("No clear camera moves inside the shots: your photos get moves that match its pace.");

  const pic = measurePicture(frames);
  const mid = median(secs.length ? secs : [scan.duration]);
  const energyResponse = (() => {
    // Do louder passages get shorter shots?
    if (!music?.energy.values.length || timed.length < 4) return 0.5;
    const e = timed.map((s) => music.energy.values[Math.min(music.energy.values.length - 1, Math.floor((s.start + s.end) / 2 / music.energy.hop))] ?? 0);
    const me = mean(e);
    const ms = mean(secs);
    let num = 0;
    let de = 0;
    let ds = 0;
    for (let k = 0; k < e.length; k++) {
      num += (e[k] - me) * (secs[k] - ms);
      de += (e[k] - me) ** 2;
      ds += (secs[k] - ms) ** 2;
    }
    const corr = de > 0 && ds > 0 ? num / Math.sqrt(de * ds) : 0;
    return r2(clamp(0.5 - corr * 0.4, 0.2, 0.9));
  })();

  const fast = mid < 1;
  const slow = mid >= 2.5;
  const preset: StylePreset = {
    id: meta.id as StylePreset["id"],
    name: meta.name,
    description: describe({ recipe, mid, transitions: changes, flashes: flashes.length, punches: punches.length, look: pic.look, holdIntro, source: meta.source }),
    accent: pic.accent,
    pace: { min: r2(Math.max(0.3, quantile(secs, 0.1) * 0.8)), target: r2(Math.max(0.35, mid)), max: r2(Math.max(mid * 1.6, quantile(secs, 0.9) * 1.2, 0.8)) },
    energyResponse,
    beatSync: onBeat == null ? 0.6 : r2(clamp(0.5 + onBeat * 0.5, 0.5, 1)),
    transitionRate: r2(transitionRate),
    transitions,
    transitionLength: count("dissolve") + count("fadeBlack") > soft / 2 && soft > 0 ? 1.3 : 1,
    motionIntensity: r2(0.6 + motion * 0.65),
    zoomIntensity: r2(0.7 + motion * 0.55),
    rotationIntensity: r2(0.1 + motion * 0.5 * (punches.length ? 1 : 0.4)),
    motions,
    motionEasing: motion < 0.3 ? ["easeInOut", "linear"] : motion < 0.65 ? ["easeOut", "easeInOut"] : ["sharp", "easeOut", "backOut"],
    beatFx,
    looks: pic.looks,
    clipEffects: motion > 0.6 ? { motionBlur: 0.4 } : {},
    blurFill: 0.4,
    letterbox: pic.letterbox ? 0.85 : 0,
    videoSpeed: [1, 1],
    title: fast
      ? { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 }
      : slow
        ? { font: "Playfair Display", animation: "fade", weight: 700, uppercase: false, letterSpacing: 0 }
        : { font: "Montserrat", animation: "slideUp", weight: 900, uppercase: false, letterSpacing: 0 },
    ...(recipe ? { recipe } : {}),
    textTemplate: "none",
    cues,
    exact: true,
    ...(camera ? { camera } : {}),
    shots: refShots,
    shotReveal: revealIdx,
    tone: measureTone(frames),
  };

  const transitionsCount: Partial<Record<RefEventKind, number>> = {};
  for (const e of events) transitionsCount[e.kind] = (transitionsCount[e.kind] ?? 0) + 1;
  const report: ReferenceReport = {
    duration: r2(scan.duration),
    shots: shots.length,
    medianShot: r2(mid),
    bpm: bpm ? Math.round(bpm) : null,
    onBeat: onBeat == null ? null : r2(onBeat),
    medianBeats: bpm ? r2(inBeats ? median(beatLens) : median(secs) / period) : null,
    reveal: reveal == null ? null : r2(reveal),
    holdIntro,
    flashes: flashes.length,
    punches: punches.length,
    transitions: transitionsCount,
    motion: motion < 0.3 ? "calm" : motion < 0.65 ? "medium" : "high",
    look: pic.look,
    letterbox: pic.letterbox,
    inBeats,
    pattern: inBeats ? beatLens : null,
    lag: r2(grid.lag),
    doubled: grid.doubled,
    moves: measured ? moveCounts(camShots) : null,
    framing: scan.subjects?.length ? looks.reduce<Partial<Record<Framing, number>>>((m, l) => (l ? { ...m, [l.framing]: (m[l.framing] ?? 0) + 1 } : m), {}) : null,
    warnings,
  };
  const list: ShotInfo[] = shots.map((s, k) => ({
    start: s.start,
    end: s.end,
    transition: refShots[k].transition,
    speed: speeds[k],
    moves: camShots[k].tags,
    sure: !!camShots[k].set || camShots[k].conf >= SURE,
    text: set[k].text ?? null,
    ...(looks[k] ? { framing: looks[k]!.framing } : {}),
  }));
  return { preset, report, events, shots: list };
}

/** "every beat", "every half beat", "every 2 beats", "every ½–1 beats". */
export function everyBeats([a, b]: [number, number]): string {
  const n = (v: number) => (v === 0.5 ? "½" : v % 1 ? String(v).replace(".5", "½") : String(v));
  if (a === b) return a === 1 ? "every beat" : a === 0.5 ? "every half beat" : `every ${n(a)} beats`;
  return `every ${n(a)}–${n(b)} beats`;
}

/** A shot-by-shot pattern in words: "2 · 2 · 1 · ½ · ½ …". */
export function patternText(p: number[], max = 12): string {
  const n = (v: number) => (v === 0.5 ? "½" : v % 1 ? String(v).replace(".5", "½") : String(v));
  return p.slice(0, max).map(n).join(" · ") + (p.length > max ? " …" : "");
}

/** The template in words, for its card. */
function describe(o: { recipe?: CutRecipe; mid: number; transitions: RefEvent[]; flashes: number; punches: number; look: LookId; holdIntro: boolean; source?: string }): string {
  const parts: string[] = [];
  const every = everyBeats;
  if (o.recipe) {
    const r = o.recipe;
    if (r.holdIntro) parts.push(`Holds the first shot, then cuts ${every(r.main)}`);
    else if (every(r.intro) === every(r.main)) parts.push(`A cut ${every(r.main)}`);
    else parts.push(`Cuts ${every(r.intro)}, then ${every(r.main)} from the drop`);
  } else {
    parts.push(`Shots of about ${o.mid.toFixed(1)} s`);
  }
  const fx: string[] = [];
  if (o.flashes) fx.push("flashes");
  if (o.punches) fx.push("zoom punches");
  if (o.transitions.some((e) => e.kind === "dissolve")) fx.push("dissolves");
  if (o.transitions.some((e) => e.kind === "whip")) fx.push("whips");
  if (fx.length) parts.push(fx.join(", "));
  if (o.look !== "none") parts.push(`${o.look === "tealOrange" ? "teal & orange" : o.look === "bw" ? "black & white" : o.look} colour`);
  return `${parts.join(" · ")}.${o.source ? ` Made from ${o.source}.` : ""}`;
}
