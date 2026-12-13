/**
 * The song's words on the reel. The words come from the speech model (client/captions.ts) in
 * song seconds; here they become lines, and the lines become animated text clips for the part of
 * the song the reel uses: each line comes in with its own transition, the word being sung lights
 * up, and the text reacts to the beats (a punch on kicks, bigger on loud beats, a big line on the
 * drop). Pure: tests feed it words and beats.
 */
import { cleanWords, spreadWords, type HeardWord } from "./captions";
import { makeClip, TRACK_IDS } from "./project";
import type { Clip, Keyframe, LyricLine, LyricLookId, TextAnimation, TextOutAnimation, TextSpec } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

type BeatMove = "punch" | "soft" | "bounce" | "shake" | "none";

export interface LyricLook {
  label: string;
  spec: Partial<TextSpec>;
  /** Entrances, one per line in turn (the line "transitions"). */
  in: TextAnimation[];
  out: TextOutAnimation[];
  /** How the text moves on the beats. */
  beat: BeatMove;
  /** Height on the screen (0 = middle, + = lower). */
  y: number;
}

export const LYRIC_LOOKS: Record<LyricLookId, LyricLook> = {
  karaoke: {
    label: "Karaoke",
    spec: { font: "Montserrat", weight: 900, size: 0.05, color: "#ffffff", highlight: "#facc15", uppercase: true, shadow: true },
    in: ["pop"],
    out: ["fade"],
    beat: "punch",
    y: 0.2,
  },
  wordPop: {
    label: "Word by word",
    spec: { font: "Anton", weight: 400, size: 0.064, color: "#ffffff", highlight: "#f472b6", uppercase: true, shadow: true },
    in: ["wordByWord"],
    out: ["shrink"],
    beat: "punch",
    y: 0.12,
  },
  neon: {
    label: "Neon",
    spec: { font: "Montserrat", weight: 700, size: 0.05, color: "#ecfeff", glow: "#22d3ee", highlight: "#f0abfc", shadow: false },
    in: ["blurIn", "tracking"],
    out: ["blurOut"],
    beat: "punch",
    y: 0.15,
  },
  bounce: {
    label: "Bounce",
    spec: { font: "Bebas Neue", weight: 400, size: 0.075, color: "#fde047", highlight: "#ffffff", shadow: true, letterSpacing: 0.02 },
    in: ["bounce", "slideUp"],
    out: ["slideDown"],
    beat: "bounce",
    y: 0.16,
  },
  cinematic: {
    label: "Cinematic",
    spec: { font: "Playfair Display", weight: 400, size: 0.046, color: "#ffffff", letterSpacing: 0.06, shadow: true },
    in: ["tracking", "fade", "blurIn"],
    out: ["blurOut", "fade"],
    beat: "none",
    y: 0.26,
  },
  handwritten: {
    label: "Handwritten",
    spec: { font: "Dancing Script", weight: 700, size: 0.062, color: "#fff7ed", highlight: "#fb7185", shadow: true },
    in: ["typewriter", "wave"],
    out: ["fade"],
    beat: "soft",
    y: 0.18,
  },
  impact: {
    label: "Impact",
    spec: { font: "Anton", weight: 400, size: 0.078, color: "#ffffff", highlight: "#ef4444", uppercase: true, shadow: true },
    in: ["zoomOut", "glitch", "slideUp", "pop"],
    out: ["zoomIn", "shrink"],
    beat: "shake",
    y: 0,
  },
  boxed: {
    label: "Boxed",
    spec: { font: "Inter", weight: 800, size: 0.042, color: "#ffffff", background: "#000000b3", highlight: "#38bdf8", shadow: false },
    in: ["slideUp", "slideDown"],
    out: ["slideUp"],
    beat: "punch",
    y: 0.22,
  },
};

export const LYRIC_LOOK_IDS = Object.keys(LYRIC_LOOKS) as LyricLookId[];

/** Things speech models write for music without singing ("♪", "[Music]", "Thank you."). */
function noise(w: HeardWord): boolean {
  const t = w.text.trim();
  return !/[\p{L}\p{N}]/u.test(t) || /^[♪♫*]+|[♪♫*]+$/.test(t);
}

/** A word longer than this is the model stretching it over the music before it. */
const LONGEST_WORD = 1;

/** Lines of the song's words (song seconds), from the words the model heard. */
export function lyricsFromWords(words: HeardWord[]): LyricLine[] {
  const clean = cleanWords(words.filter((w) => !noise(w))).map((w) => ({ ...w, text: w.text.replace(/[♪♫]/g, "").trim() }));
  // Drop a phrase repeated over and over in a quiet part (a known speech-model slip).
  const out: HeardWord[] = [];
  for (const w of clean) {
    const same = out.slice(-6).filter((x) => x.text.toLowerCase() === w.text.toLowerCase()).length;
    if (same >= 4) continue;
    // The model's word times run back-to-back, so the first word after a pause swallows the
    // pause (e.g. 0.0–3.5 s for a word sung at 3 s): it really starts shortly before it ends.
    out.push(w.end - w.start > LONGEST_WORD ? { ...w, start: r3(w.end - 0.6) } : w);
  }
  return toLines(out);
}

/** Lines: at a pause, a full stop, a new capitalised phrase, or when a line gets long. */
function toLines(words: HeardWord[]): LyricLine[] {
  const groups: HeardWord[][] = [];
  let cur: HeardWord[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
    const capital = cur.length >= 3 && /^\p{Lu}/u.test(w.text) && !/^I(\b|'|’)/.test(w.text);
    if (prev && (cur.length >= 7 || chars > 36 || w.start - prev.end > 0.45 || /[.?!।]$/.test(prev.text) || capital)) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);
  const lines = groups.map((g) => ({
    start: r3(g[0].start),
    end: r3(Math.max(g[g.length - 1].end + 0.15, g[0].start + 0.4)),
    text: g.map((w) => w.text).join(" "),
    words: g.map((w) => ({ s: r3(w.start - g[0].start), e: r3(w.end - g[0].start) })),
  }));
  for (let i = 0; i < lines.length - 1; i++) if (lines[i].end > lines[i + 1].start) lines[i].end = r3(Math.max(lines[i].start + 0.2, lines[i + 1].start));
  return lines;
}

/** A line with new words: the times stay when the number of words stays, otherwise they are shared out. */
export function editLyricLine(line: LyricLine, text: string): LyricLine {
  const t = text.replace(/\s+/g, " ").trim();
  const n = t ? t.split(" ").length : 0;
  if (n === line.words.length) return { ...line, text: t };
  const words = spreadWords([{ text: t, start: 0, end: Math.max(0.2, line.end - line.start) }]).map((w) => ({ s: w.start, e: w.end }));
  return { ...line, text: t, words };
}

export interface LyricBeat {
  t: number;
  downbeat?: boolean;
  inst?: "kick" | "snare" | "hat";
  level?: number;
}

/** How hard the text reacts to a beat: louder and kick beats more. */
function beatPower(b: LyricBeat): number {
  let f = b.level == null ? (b.downbeat ? 1.3 : 0.8) : b.level >= 0.67 ? 1.6 : b.level >= 0.34 ? 1.1 : 0.7;
  if (b.inst === "kick") f *= 1.2;
  else if (b.inst === "hat") f *= 0.6;
  return f;
}

function key(id: string, k: number, t: number, v: number): Keyframe {
  return { id: `${id}-b${k}`, t: r3(t), v: r3(v), easing: "easeOut" };
}

/** Keyframes that make a text clip react to the beats inside it (clip seconds). */
export function beatKeyframes(id: string, duration: number, beats: LyricBeat[], move: BeatMove, baseY: number, boost = 1): Clip["keyframes"] {
  if (move === "none") return {};
  const sx: Keyframe[] = [];
  const sy: Keyframe[] = [];
  const x: Keyframe[] = [];
  const y: Keyframe[] = [];
  let k = 0;
  let last = -1;
  // Not during the entrance (first ~0.4 s) or the exit (last 0.3 s).
  for (const b of beats.filter((q) => q.t > 0.4 && q.t < duration - 0.35).sort((p, q) => p.t - q.t)) {
    if (b.t - last < 0.22) continue;
    last = b.t;
    const f = beatPower(b) * boost;
    if (move === "punch" || move === "soft") {
      const a = (move === "soft" ? 0.035 : 0.075) * f;
      for (const arr of [sx, sy]) arr.push(key(id, k++, b.t - 0.02, 1), key(id, k++, b.t, 1 + a), key(id, k++, b.t + 0.16, 1));
    } else if (move === "bounce") {
      y.push(key(id, k++, b.t - 0.02, baseY), key(id, k++, b.t + 0.05, baseY - 0.02 * f), key(id, k++, b.t + 0.2, baseY));
    } else if (move === "shake") {
      const a = 0.012 * f;
      x.push(key(id, k++, b.t - 0.01, 0), key(id, k++, b.t + 0.03, a), key(id, k++, b.t + 0.07, -a), key(id, k++, b.t + 0.12, 0));
      // A strong hit also punches.
      if (f >= 1.4) for (const arr of [sx, sy]) arr.push(key(id, k++, b.t - 0.02, 1), key(id, k++, b.t, 1 + 0.06 * f), key(id, k++, b.t + 0.15, 1));
    }
  }
  const out: Clip["keyframes"] = {};
  const sorted = (a: Keyframe[]) => a.sort((p, q) => p.t - q.t);
  if (sx.length) {
    out.scaleX = sorted(sx);
    out.scaleY = sorted(sy);
  }
  if (x.length) out.x = sorted(x);
  if (y.length) out.y = sorted(y);
  return out;
}

export interface LyricClipOptions {
  /** The part of the song the reel uses (song seconds) and the reel's length. */
  songStart: number;
  songEnd: number;
  duration: number;
  /** Beats in timeline seconds. */
  beats: LyricBeat[];
  /** The drop (timeline seconds), if any: that line comes in big. */
  drop: number | null;
  look: LyricLookId;
  font?: string | null;
  seed: string;
  base: TextSpec;
}

/** Text clips (Titles row) for the lines sung during the reel. */
export function lyricClips(lines: LyricLine[], o: LyricClipOptions): Clip[] {
  const look = LYRIC_LOOKS[o.look] ?? LYRIC_LOOKS.karaoke;
  const out: Clip[] = [];
  let n = 0;
  for (const line of lines) {
    const a = line.start - o.songStart;
    const b = line.end - o.songStart;
    if (b <= 0.15 || a >= o.duration - 0.2) continue;
    const start = r3(Math.max(0, a));
    const end = r3(Math.min(o.duration, b));
    if (end - start < 0.25) continue;
    const shift = a - start; // words before the reel starts are already sung
    const words = line.words.map((w) => ({ s: r3(w.s + shift), e: r3(w.e + shift) }));
    const onDrop = o.drop != null && o.drop >= start - 0.3 && o.drop < end;
    const spec: TextSpec = {
      ...o.base,
      ...look.spec,
      ...(o.font ? { font: o.font } : {}),
      content: line.text,
      animation: onDrop ? "zoomOut" : look.in[n % look.in.length],
      animationOut: look.out[n % look.out.length],
      ...(look.spec.highlight ? { words } : {}),
    };
    if (onDrop) spec.size = r3((spec.size ?? 0.05) * 1.2);
    const clip = makeClip({
      trackId: TRACK_IDS.text,
      type: "text",
      start,
      duration: r3(end - start),
      text: spec,
      transform: { x: 0, y: look.y, scaleX: 1, scaleY: 1, rotation: 0, rotateY: 0, opacity: 1, blur: 0 },
      label: "Lyrics",
      gen: { seed: o.seed, slot: -1, reason: "lyrics" },
    });
    const inside = o.beats.filter((q) => q.t >= start && q.t < end).map((q) => ({ ...q, t: q.t - start }));
    clip.keyframes = beatKeyframes(clip.id, clip.duration, inside, look.beat, look.y, onDrop ? 1.3 : 1);
    out.push(clip);
    n++;
  }
  return out;
}
