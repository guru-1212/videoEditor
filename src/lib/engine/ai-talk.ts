/**
 * "AI Talk" reels: a recording of two AIs talking over one still picture, with a ball between them
 * that grows and sparks with the voices (drawn in ai-talk-draw.ts).
 *
 * The recording is listened to once (`hearVoice`): how loud it is, and in a recording with both
 * voices, who talks when (told apart by how high the voice is). That is kept with the project, so
 * the preview and the export draw the same ball. Pure.
 */
import type { GenerateOptions, GenerateResult } from "./generator";
import { sourceTimeAt } from "./keyframes";
import { makeClip, TRACK_IDS } from "./project";
import { hashString } from "./random";
import { keptParts, soundPlan, talkClips, union, without, type Range } from "./talk-fit";
import { BASE_TEXT } from "./text-templates";
import { ASPECT_RATIOS, DEFAULT_TRANSFORM, type AiSide, type AiTalkLook, type AiTalkSetup, type AiTalkVoice, type Asset, type AspectRatio, type Clip, type Project, type TextSpec } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const DEFAULT_LINE = "AI vs AI";
export const DEFAULT_TITLE = "Two AIs. One question.";

/** The colours of the picture that comes with the template. */
export const PICTURE_COLORS: [string, string] = ["#5ad2ff", "#ffb45f"];

/** Ready colour sets: left AI, ball, right AI. */
export const TALK_COLORS: { id: string; name: string; a: string; ball: string; b: string }[] = [
  { id: "original", name: "Blue & gold", a: PICTURE_COLORS[0], ball: "#be82ff", b: PICTURE_COLORS[1] },
  { id: "greenPink", name: "Green & pink", a: "#46f096", ball: "#ffe178", b: "#ff5aaa" },
  { id: "redBlue", name: "Red & blue", a: "#ff554b", ball: "#c8a0ff", b: "#5096ff" },
  { id: "purpleLime", name: "Purple & lime", a: "#b06bff", ball: "#5affe6", b: "#c8f03c" },
  { id: "orangeAqua", name: "Orange & aqua", a: "#ff8c32", ball: "#ffffff", b: "#32e6dc" },
  { id: "silver", name: "Silver", a: "#dce6f5", ball: "#78c8ff", b: "#dce6f5" },
];

export function newTalkLook(): AiTalkLook {
  const c = TALK_COLORS[0];
  return { colorA: c.a, colorB: c.b, colorBall: c.ball, x: 0.5, y: 0.47, size: 0.11, recolor: true, own: [...PICTURE_COLORS], cover: true };
}

export function newTalk(): AiTalkSetup {
  return { voices: [], together: false, clean: true, picture: null, sources: [], line: DEFAULT_LINE, title: DEFAULT_TITLE, look: newTalkLook() };
}

/* ------------------------------------------------------------------ */
/* Loudness                                                            */
/* ------------------------------------------------------------------ */

/** Seconds per loudness step. */
export const LEVEL_HOP = 0.04;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VALUE = new Map([...LETTERS].map((c, i) => [c, i / 63]));

export const encodeLevels = (v: ArrayLike<number>): string => Array.from(v, (x) => LETTERS[Math.round(clamp(x, 0, 1) * 63)]).join("");

/** Loudness 0..1 at a second of the recording (0 outside it). */
export function levelAt(v: Pick<AiTalkVoice, "level">, t: number): number {
  const at = t / LEVEL_HOP;
  if (at < 0 || at > v.level.length) return 0;
  const i = Math.floor(at);
  const a = VALUE.get(v.level[i]) ?? 0;
  return a + ((VALUE.get(v.level[i + 1]) ?? 0) - a) * (at - i);
}

/** RMS per step. */
function rms(samples: Float32Array, rate: number): Float32Array {
  const step = LEVEL_HOP * rate;
  const n = Math.floor(samples.length / step);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.round(i * step);
    const to = Math.min(samples.length, Math.round((i + 1) * step));
    let s = 0;
    for (let k = from; k < to; k++) s += samples[k] * samples[k];
    out[i] = Math.sqrt(s / Math.max(1, to - from));
  }
  return out;
}

/** 0..1 per step: 0 in the pauses, 1 at the voice's loudest (in dB, as the ear hears it). */
function loudness(raw: Float32Array): Float32Array {
  const out = new Float32Array(raw.length);
  if (!raw.length) return out;
  const sorted = Float32Array.from(raw).sort();
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  const loud = at(0.97);
  if (loud < 0.002) return out;
  const noise = at(0.05);
  // The quiet end: 26 dB under the loud end, but always a little over the room's own noise.
  const floor = Math.min(loud * 0.5, Math.max(loud * 0.05, noise * 1.8));
  const range = Math.log(loud / floor);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] <= floor ? 0 : clamp(Math.log(raw[i] / floor) / range, 0, 1);
  return out;
}

/** Up at once, down like a spring settling: the ball moves smoothly instead of flickering. */
function settle(v: Float32Array): Float32Array {
  const out = new Float32Array(v.length);
  let y = 0;
  for (let i = 0; i < v.length; i++) {
    y = v[i] > y ? y + (v[i] - y) * 0.75 : Math.max(v[i], y * 0.8 - 0.01);
    out[i] = Math.max(0, y);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Who talks                                                           */
/* ------------------------------------------------------------------ */

/** A pause at least this long ends a talking part. */
const PAUSE = 0.24;
const SHORTEST = 0.16;

/** The talking parts [start, end] between the pauses. */
export function talkingParts(level: ArrayLike<number>): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < level.length; i++) {
    if (level[i] <= 0.08) continue;
    const s = i * LEVEL_HOP;
    const last = out[out.length - 1];
    if (last && s - last[1] < PAUSE) last[1] = s + LEVEL_HOP;
    else out.push([s, s + LEVEL_HOP]);
  }
  return out.filter(([a, b]) => b - a >= SHORTEST).map(([a, b]) => [r3(a), r3(b)]);
}

/** How high the voice is in [from, to] (log2 of Hz), or null when no clear tone is heard. */
function pitchOf(x: Float32Array, rate: number, from: number, to: number): number | null {
  const size = Math.round(0.04 * rate);
  const lo = Math.floor(rate / 400);
  const hi = Math.ceil(rate / 70);
  const heard: number[] = [];
  const frames = Math.min(60, Math.max(3, Math.floor((to - from) / 0.05)));
  for (let f = 0; f < frames; f++) {
    const at = Math.round((from + ((to - from) * (f + 0.5)) / frames) * rate) - (size >> 1);
    if (at < 0 || at + size + hi >= x.length) continue;
    let e0 = 0;
    for (let k = 0; k < size; k++) e0 += x[at + k] * x[at + k];
    if (e0 / size < 1e-6) continue;
    let e = 0;
    for (let k = 0; k < size; k++) e += x[at + lo + k] * x[at + lo + k];
    const corr: number[] = [];
    let best = 0;
    for (let lag = lo; lag <= hi; lag++) {
      let c = 0;
      for (let k = 0; k < size; k++) c += x[at + k] * x[at + k + lag];
      const v = c / Math.sqrt(e0 * e + 1e-12);
      corr.push(v);
      if (v > best) best = v;
      e += x[at + lag + size] * x[at + lag + size] - x[at + lag] * x[at + lag];
    }
    if (best < 0.55) continue;
    // The first strong peak: a later one is the same tone an octave lower.
    const i = corr.findIndex((v, k) => v > best * 0.88 && v >= (corr[k - 1] ?? -1) && v >= (corr[k + 1] ?? -1));
    if (i >= 0) heard.push(Math.log2(rate / (lo + i)));
  }
  if (heard.length < 3) return null;
  heard.sort((a, b) => a - b);
  return heard[heard.length >> 1];
}

/** Low-pass by averaging, then keep every nth sample: enough for a voice's pitch, and much faster. */
function thin(x: Float32Array, rate: number): { x: Float32Array; rate: number } {
  const n = Math.max(1, Math.floor(rate / 7000));
  if (n === 1) return { x, rate };
  const out = new Float32Array(Math.floor(x.length / n));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += x[i * n + k];
    out[i] = s / n;
  }
  return { x: out, rate: rate / n };
}

/** Voices closer than this (octaves, about three notes) can't be told apart. */
const APART = 0.24;

/** Two groups of voices by pitch: who says each part, or null when they sound alike. */
function tellApart(pitch: (number | null)[], parts: [number, number][]): AiSide[] | null {
  const known = pitch.map((p, i) => ({ p, w: parts[i][1] - parts[i][0] })).filter((x): x is { p: number; w: number } => x.p != null);
  if (known.length < 2) return null;
  let lo = Math.min(...known.map((x) => x.p));
  let hi = Math.max(...known.map((x) => x.p));
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const mean = (l: typeof known) => l.reduce((s, x) => s + x.p * x.w, 0) / Math.max(1e-6, l.reduce((s, x) => s + x.w, 0));
    const a = known.filter((x) => x.p <= mid);
    const b = known.filter((x) => x.p > mid);
    if (!a.length || !b.length) return null;
    [lo, hi] = [mean(a), mean(b)];
  }
  const mid = (lo + hi) / 2;
  const spread = Math.sqrt(known.reduce((s, x) => s + Math.pow(x.p - (x.p <= mid ? lo : hi), 2) * x.w, 0) / known.reduce((s, x) => s + x.w, 0));
  if (hi - lo < APART || hi - lo < spread * 2.2) return null;
  // Too little of one voice is a mistake, not a second speaker.
  const high = known.filter((x) => x.p > mid).reduce((s, x) => s + x.w, 0) / known.reduce((s, x) => s + x.w, 0);
  if (high < 0.08 || high > 0.92) return null;
  // The first voice is AI 1, on the left.
  const first = pitch.find((p) => p != null)! > mid;
  let last: AiSide = "a";
  return pitch.map((p) => (last = p == null ? last : p > mid === first ? "a" : "b"));
}

export interface HeardVoice {
  level: string;
  parts: AiTalkVoice["parts"];
  /** Two voices were told apart. False: every part says "a" until the user marks them. */
  sure: boolean;
}

/** Listen to a recording (mono samples). No parts = it is silent. */
export function hearVoice(samples: Float32Array, rate: number): HeardVoice {
  const level = loudness(rms(samples, rate));
  const found = talkingParts(level);
  const t = thin(samples, rate);
  const who = tellApart(found.map(([a, b]) => pitchOf(t.x, t.rate, a, b)), found);
  return { level: encodeLevels(settle(level)), parts: found.map(([s, e], i) => ({ s, e, who: who?.[i] ?? "a" })), sure: !!who };
}

/** Who talks at a second of the recording: in a pause, the one who talked last. */
export function speakerAt(v: Pick<AiTalkVoice, "who" | "parts">, t: number): AiSide {
  if (v.who !== "both") return v.who;
  let who: AiSide = v.parts[0]?.who ?? "a";
  for (const p of v.parts) {
    if (p.s > t + 0.02) break;
    who = p.who;
  }
  return who;
}

/** People press a little after they hear it. */
const REACTION = 0.3;

/**
 * "From here this AI talks" (pressed while listening): the part at `t` and those after it, up to
 * where the speaker already changes. Pressed well inside a part, the part is cut there.
 */
export function markSpeaker(parts: AiTalkVoice["parts"], t: number, who: AiSide): AiTalkVoice["parts"] {
  const out = parts.map((p) => ({ ...p }));
  let i = -1;
  out.forEach((p, k) => p.s <= t && (i = k));
  if (i < 0) i = 0;
  if (!out[i] || out[i].who === who) return out;
  const cut = r3(t - REACTION);
  if (cut - out[i].s > 0.6 && out[i].e - cut > 0.3) {
    out.splice(i + 1, 0, { s: cut, e: out[i].e, who: out[i].who });
    out[i].e = cut;
    i++;
  } else if (t > out[i].e && i + 1 < out.length && t > (out[i].e + out[i + 1].s) / 2) i++; // in the pause: the next one
  const old = out[i].who;
  if (old === who) return out;
  for (let k = i; k < out.length && out[k].who === old; k++) out[k].who = who;
  return out;
}

/** Two recordings of one talk: about as long as each other, and hardly ever both talking. */
export function looksTogether(a: AiTalkVoice, b: AiTalkVoice): boolean {
  const la = a.level.length;
  const lb = b.level.length;
  if (!la || !lb || Math.abs(la - lb) > Math.max(la, lb) * 0.06) return false;
  const n = Math.min(la, lb);
  let both = 0;
  let one = 0;
  for (let i = 0; i < n; i++) {
    const x = (VALUE.get(a.level[i]) ?? 0) > 0.25;
    const y = (VALUE.get(b.level[i]) ?? 0) > 0.25;
    if (x && y) both++;
    else if (x || y) one++;
  }
  return one > 0 && both < one * 0.2;
}

const decode = (level: string) => Float32Array.from(level, (c) => VALUE.get(c) ?? 0);

/** How alike two stretches of loudness are: 1 = the same shape. */
function alike(x: Float32Array, i: number, y: Float32Array, k: number, n: number): number {
  let [sx, sy, sxx, syy, sxy] = [0, 0, 0, 0, 0];
  for (let j = 0; j < n; j++) {
    const a = x[i + j];
    const b = y[k + j];
    sx += a;
    sy += b;
    sxx += a * a;
    syy += b * b;
    sxy += a * b;
  }
  const v = (sxx - (sx * sx) / n) * (syy - (sy * sy) / n);
  return v < 1e-6 ? 0 : (sxy - (sx * sy) / n) / Math.sqrt(v);
}
const ALIKE = 0.9;

/**
 * A recording that was cut in another app: find each of its parts in the recordings the reel had,
 * and take over who talks there (also what the user marked by hand). Null: it is another talk.
 */
export function carrySpeakers(old: AiTalkVoice[], now: Pick<HeardVoice, "level" | "parts">): Pick<AiTalkVoice, "who" | "parts"> | null {
  const x = decode(now.level);
  const from = old.map((v) => decode(v.level));
  let last = { v: 0, by: 0 };
  let found = 0;
  let all = 0;
  const used = new Set<AiTalkVoice["who"]>();
  const parts: AiTalkVoice["parts"] = [];
  for (const p of now.parts) {
    all += p.e - p.s;
    // At least 2.4 s of it, or a single word would fit in many places.
    const mid = (p.s + p.e) / 2;
    const half = Math.min(3, Math.max(1.2, (p.e - p.s) / 2 + 0.2));
    const i = Math.max(0, Math.min(Math.round((mid - half) / LEVEL_HOP), x.length - Math.round((2 * half) / LEVEL_HOP)));
    const n = Math.min(x.length - i, Math.round((2 * half) / LEVEL_HOP));
    let best = { r: 0, v: 0, by: 0 };
    const look = (v: number, lo: number, hi: number) => {
      for (let k = Math.max(0, lo); k <= Math.min(from[v].length - n, hi); k++) {
        const r = alike(x, i, from[v], k, n);
        if (r > best.r) best = { r, v, by: (k - i) * LEVEL_HOP };
      }
    };
    // Most cuts leave long stretches in place: look there first.
    const near = i + Math.round(last.by / LEVEL_HOP);
    if (n >= 20 && from.length) {
      look(last.v, near - 4, near + 4);
      if (best.r < ALIKE) from.forEach((_, v) => look(v, 0, Infinity));
    }
    if (best.r < ALIKE) {
      parts.push({ ...p, who: parts[parts.length - 1]?.who ?? p.who });
      continue;
    }
    found += p.e - p.s;
    last = best;
    const v = old[best.v];
    used.add(v.who);
    const said = v.who === "both" ? v.parts.flatMap((q) => (Math.min(q.e, p.e + best.by) - Math.max(q.s, p.s + best.by) > 0.08 ? [{ s: r3(Math.max(q.s - best.by, p.s)), e: r3(Math.min(q.e - best.by, p.e)), who: q.who }] : [])) : [];
    parts.push(...(said.length ? said : [{ ...p, who: speakerAt(v, mid + best.by) }]));
  }
  if (!all || found < all * 0.6) return null;
  const [only] = used;
  return { who: used.size === 1 ? only : "both", parts };
}

/* ------------------------------------------------------------------ */
/* What the ball follows                                               */
/* ------------------------------------------------------------------ */

export interface TalkSound {
  /** How loud each AI is at timeline time t. */
  at(t: number): Record<AiSide, number>;
  /** 0..1 how much each AI is the one talking: stays on through the short gaps between words. */
  talking(t: number): Record<AiSide, number>;
}

/** The voices as they lie on the timeline now: moved, trimmed or muted clips count. */
export function talkSound(voices: AiTalkVoice[], clips: Clip[]): TalkSound {
  const byId = new Map(voices.map((v) => [v.assetId, v]));
  const list = clips.flatMap((c) => {
    const voice = (c.type === "audio" || c.type === "media") && c.assetId && c.volume > 0.001 ? byId.get(c.assetId) : undefined;
    return voice ? [{ c, voice }] : [];
  });
  const at = (t: number) => {
    const out = { a: 0, b: 0 };
    for (const { c, voice } of list) {
      if (t < c.start || t >= c.start + c.duration) continue;
      const src = sourceTimeAt(c, t - c.start);
      const who = speakerAt(voice, src);
      out[who] = Math.max(out[who], levelAt(voice, src));
    }
    return out;
  };
  return {
    at,
    talking(t) {
      const out = { a: 0, b: 0 };
      for (let k = 0; k <= 12; k++) {
        const l = at(t - k * 0.07);
        const fade = Math.min(1, (13 - k) / 7);
        out.a = Math.max(out.a, Math.min(1, l.a * 2.2) * fade);
        out.b = Math.max(out.b, Math.min(1, l.b * 2.2) * fade);
      }
      return out;
    },
  };
}

/* ------------------------------------------------------------------ */
/* The reel                                                            */
/* ------------------------------------------------------------------ */

const SEED = "aitalk";
const mine = (c: Clip) => !!c.gen?.seed.startsWith(SEED);

/** A text size (fraction of the frame height) at which the title fits in three lines. */
function titleSize(title: string, ratio: number): number {
  const longest = Math.max(1, ...title.split(/\s+/).map((w) => w.length));
  const perLine = Math.max(longest, title.length / 3 + 2);
  return r3(clamp((0.86 * ratio) / (0.62 * perLine), 0.02, ratio < 0.7 ? 0.046 : ratio < 1.2 ? 0.055 : 0.07));
}

/** Where the small line sits: clear of Instagram's bar at the top (from the middle, in frame heights). The title starts under it. */
const LINE_Y: Record<AspectRatio, number> = { "9:16": -0.385, "4:5": -0.44, "1:1": -0.445, "16:9": -0.45 };

/** The recordings as the setup wants them: one after the other, or both from the start; only the parts that are kept. */
function laySound(setup: AiTalkSetup, voices: AiTalkVoice[], assets: Record<string, Asset>, gen: Clip["gen"]): Clip[] {
  const kept = voices.map((v) => keptParts(v, assets[v.assetId].duration!));
  // Two recordings of one talk stay beside each other: what only one of them leaves out is a pause in it.
  const both = union(kept.flat().map((x): Range => [...x]));
  let total = 0;
  return voices.flatMap((v, i) =>
    kept[i].map(([a, b]) => {
      const start = setup.together ? a - without([[0, a]], both).reduce((s, [x, y]) => s + y - x, 0) : total;
      total += b - a;
      return makeClip({ trackId: setup.together && i % 2 ? TRACK_IDS.audio2 : TRACK_IDS.music, type: "audio", assetId: v.assetId, start: r3(start), sourceIn: r3(a), duration: r3(b - a), label: assets[v.assetId].name, gen, ...(setup.clean && { voice: true }) });
    }),
  );
}

/** The reel: the picture, the recording (cut only where the user did), the ball and the words, all as long as the talk. */
export function generateTalk(project: Project, assets: Record<string, Asset>, opts: Pick<GenerateOptions, "seed" | "mode" | "fresh">): GenerateResult {
  const setup = project.talk!;
  const info: GenerateResult["generation"] = {
    seed: opts.seed,
    styleId: "simple",
    createdAt: new Date().toISOString(),
    songStart: 0,
    songEnd: 0,
    signature: { transitions: [], motions: [], look: "none" },
    cuts: 0,
  };
  const old = project.clips.filter(mine);
  // "New variation" of a reel that is there: other sparks, everything else stays as the user left it.
  if (old.length && !opts.fresh) {
    if (opts.mode !== "full") return { clips: project.clips, generation: project.generation ?? info, warnings: [] };
    return { clips: project.clips.map((c) => (mine(c) && c.fx ? { ...c, gen: { ...c.gen!, seed: `${SEED}-${opts.seed}` } } : c)), generation: { ...(project.generation ?? info), seed: opts.seed }, warnings: [] };
  }

  const voices = setup.voices.filter((v) => assets[v.assetId]?.status === "ready" && (assets[v.assetId].duration ?? 0) > 0);
  if (!voices.length) throw new Error("Add the recording of your two AIs first.");
  if (!setup.picture || !assets[setup.picture]) throw new Error("The picture is missing. Pick it again in the Look step.");

  const gen = { seed: `${SEED}-${opts.seed}`, slot: -1 };
  // The recordings are the same as on the timeline: they stay as they were cut and moved there.
  const there = talkClips(project.clips, new Set(voices.map((v) => v.assetId)));
  const clips = there.length && setup.laid === soundPlan(setup) ? there : laySound(setup, voices, assets, gen);
  const total = r3(Math.max(...clips.map((c) => c.start + c.duration)));

  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  clips.push(makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: setup.picture, start: 0, duration: total, gen }));
  clips.push(makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: total, label: "Talking ball", gen, fx: { kind: "aiTalk", intensity: 1, talk: { ...setup.look, voices, picture: setup.picture } } }));
  const words = (content: string, y: number, spec: Partial<TextSpec>) => {
    if (!content.trim()) return;
    clips.push(
      makeClip({
        trackId: TRACK_IDS.text,
        type: "text",
        start: 0,
        duration: total,
        label: content.trim(),
        text: { ...BASE_TEXT, font: "Montserrat", animation: "fade", animationOut: "none", content: content.trim(), ...spec },
        transform: { ...DEFAULT_TRANSFORM, y },
        gen,
      }),
    );
  };
  const lineY = LINE_Y[project.settings.aspectRatio];
  words(setup.line, lineY, { size: w > h ? 0.036 : 0.021, weight: 700, letterSpacing: 0.18, color: setup.look.colorBall });
  const title = setup.title.trim();
  const size = titleSize(title, w / h);
  const rows = clamp(Math.ceil((title.length * 0.64 * size) / (0.84 * (w / h))), 1, 3);
  words(title, r3(lineY + 0.026 + (rows * size * 1.18) / 2), { size, weight: 900 });

  // What the user added by hand (their captions, for example) stays.
  return { clips: [...clips, ...project.clips.filter((c) => !mine(c) && !there.includes(c))], generation: { ...info, songEnd: total }, warnings: [] };
}

/** A number per reel, so two reels don't spark alike. */
export const talkSeed = (clip: Clip): number => hashString(clip.gen?.seed ?? clip.id);
