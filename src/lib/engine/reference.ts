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
import type { CutRecipe, StylePreset } from "./styles";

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
}

export interface ReferenceScan {
  duration: number;
  frames: RefFrame[];
}

/** The reference's music, as the beat analyzer found it (null: no sound, or no beat). */
export type RefMusic = Pick<BeatAnalysis, "bpm" | "beats" | "downbeats" | "sections" | "energy"> | null;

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
  warnings: string[];
}

export interface ReferenceTemplate {
  preset: StylePreset;
  report: ReferenceReport;
  events: RefEvent[];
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
const BEAT_STEPS = [1, 2, 3, 4, 6, 8, 12, 16];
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

export function buildReferenceTemplate(scan: ReferenceScan, music: RefMusic, meta: { id: string; name: string; source?: string }): ReferenceTemplate {
  const warnings: string[] = [];
  const frames = scan.frames.filter((f) => f.t >= 0 && f.t <= scan.duration + 0.1).sort((a, b) => a.t - b.t);
  if (frames.length < 10) throw new Error("Couldn't read enough of the video to measure it. Try another file.");
  const events = detectEvents(frames);
  const changes = events.filter((e) => SHOT_CHANGES.includes(e.kind) && e.t > 0.15 && e.t < scan.duration - 0.15);
  const flashes = events.filter((e) => e.kind === "flash");
  const punches = events.filter((e) => e.kind === "punch");

  const bounds = [0, ...changes.map((e) => e.t), scan.duration];
  const shots: Shot[] = [];
  for (let k = 0; k + 1 < bounds.length; k++) if (bounds[k + 1] - bounds[k] > 0.05) shots.push({ start: bounds[k], end: bounds[k + 1] });
  if (shots.length < 2) warnings.push("Only one shot was found: the template keeps long shots.");
  // The last shot is usually cut short by the end of the video: leave it out of the timing.
  const timed = shots.length > 2 ? shots.slice(0, -1) : shots;
  const secs = timed.map((s) => s.end - s.start);

  const beats = (music?.beats ?? []).map((b) => b.time);
  const bpm = music && music.bpm > 0 && beats.length >= 8 ? music.bpm : null;
  if (!music) warnings.push("No music found in this video: the shot lengths are kept in seconds.");
  else if (!bpm) warnings.push("No steady beat in this video's music: the shot lengths are kept in seconds.");
  const period = bpm ? 60 / bpm : 0;

  // How tightly the cuts sit on the beat.
  let onBeat: number | null = null;
  if (bpm && changes.length) {
    const tol = clamp(period * 0.22, 0.08, 0.15);
    const hits = changes.filter((e) => beats.some((b) => Math.abs(b - e.t) <= tol)).length;
    onBeat = hits / changes.length;
    if (onBeat < 0.4) warnings.push("The cuts in this video don't follow its beat closely; the template follows yours loosely too.");
  }
  const inBeats = !!bpm && (onBeat ?? 1) >= 0.4;

  // The edit's structure: a held first shot, or a change of pace at a reveal.
  const lens = inBeats ? secs.map((s) => s / period) : secs;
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
    recipe = {
      intro,
      main,
      ...(holdIntro ? { holdIntro: true } : {}),
      ...(revealFx ? { revealFx } : {}),
      ...([...flashes, ...punches].filter(beforeReveal).length >= 2 ? { introFx: true } : {}),
      refBpm: Math.round(bpm! * 10) / 10,
    };
  }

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
  };

  const transitionsCount: Partial<Record<RefEventKind, number>> = {};
  for (const e of events) transitionsCount[e.kind] = (transitionsCount[e.kind] ?? 0) + 1;
  const report: ReferenceReport = {
    duration: r2(scan.duration),
    shots: shots.length,
    medianShot: r2(mid),
    bpm: bpm ? Math.round(bpm) : null,
    onBeat: onBeat == null ? null : r2(onBeat),
    medianBeats: bpm ? r2(median(secs) / period) : null,
    reveal: reveal == null ? null : r2(reveal),
    holdIntro,
    flashes: flashes.length,
    punches: punches.length,
    transitions: transitionsCount,
    motion: motion < 0.3 ? "calm" : motion < 0.65 ? "medium" : "high",
    look: pic.look,
    letterbox: pic.letterbox,
    inBeats,
    warnings,
  };
  return { preset, report, events };
}

/** The template in words, for its card. */
function describe(o: { recipe?: CutRecipe; mid: number; transitions: RefEvent[]; flashes: number; punches: number; look: LookId; holdIntro: boolean; source?: string }): string {
  const parts: string[] = [];
  const every = ([a, b]: [number, number]) => (a === b && a === 1 ? "every beat" : a === b ? `every ${a} beats` : `every ${a}–${b} beats`);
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
