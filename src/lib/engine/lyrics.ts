/**
 * The song's words on the reel. The words come from the speech model (client/captions.ts) in
 * song seconds; here they become lines, and the lines become animated text clips for the part of
 * the song the reel uses: each line comes in with its own transition, the word being sung lights
 * up, and the text reacts to the beats (a punch on kicks, bigger on loud beats, a big line on the
 * drop). Pure: tests feed it words and beats.
 */
import { cleanWords, spreadWords, type HeardWord } from "./captions";
import { makeClip, TRACK_IDS } from "./project";
import { toRoman } from "./translit";
import type { Clip, Keyframe, LyricBeatMove, LyricLine, LyricLookId, TextAnimation, TextDrift, TextOutAnimation, TextSpec, WordMove } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

type BeatMove = LyricBeatMove;

/** Line entrances offered for the song's words (one move for every line). */
export const LYRIC_MOTIONS: { id: TextAnimation; label: string }[] = [
  { id: "pop", label: "Pop" },
  { id: "wordByWord", label: "Word by word" },
  { id: "slideUp", label: "Slide up" },
  { id: "zoomOut", label: "Zoom" },
  { id: "blurIn", label: "Blur in" },
  { id: "typewriter", label: "Typewriter" },
  { id: "bounce", label: "Bounce" },
  { id: "tracking", label: "Spread" },
  { id: "glitch", label: "Glitch" },
  { id: "wave", label: "Wave" },
  { id: "fade", label: "Fade" },
];

/** How each word comes in when it is sung. */
export const LYRIC_WORD_MOVES: { id: WordMove; label: string }[] = [
  { id: "pop", label: "Pop" },
  { id: "slideUp", label: "Slide up" },
  { id: "blurIn", label: "Blur in" },
  { id: "bounce", label: "Bounce" },
  { id: "zoomOut", label: "Zoom" },
  { id: "fade", label: "Fade" },
];

/** Slow movement while a line is on screen. */
export const LYRIC_DRIFTS: { id: TextDrift; label: string }[] = [
  { id: "none", label: "Still" },
  { id: "float", label: "Float" },
  { id: "drift", label: "Drift" },
  { id: "sway", label: "Sway" },
  { id: "breathe", label: "Breathe" },
  { id: "grow", label: "Slow zoom" },
];

/** How the words show: as they are sung, one at a time, or the whole line at once. */
export const LYRIC_REVEALS: { id: "words" | "single" | "line"; label: string }[] = [
  { id: "words", label: "Words as sung" },
  { id: "single", label: "One word" },
  { id: "line", label: "Whole line" },
];

/** Beat moves offered for the song's words. */
export const LYRIC_BEAT_MOVES: { id: BeatMove; label: string }[] = [
  { id: "punch", label: "Punch" },
  { id: "bounce", label: "Jump" },
  { id: "shake", label: "Shake" },
  { id: "soft", label: "Pulse" },
  { id: "none", label: "Still" },
];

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
  /** How each word comes in as it is sung. */
  wordMove: WordMove;
  /** Words already sung stay at this opacity (missing = fully visible). */
  past?: number;
  /** Slow movement while a line is on screen. */
  drift?: TextDrift;
}

export const LYRIC_LOOKS: Record<LyricLookId, LyricLook> = {
  karaoke: {
    label: "Karaoke",
    spec: { font: "Montserrat", weight: 900, size: 0.05, color: "#ffffff", highlight: "#facc15", uppercase: true, shadow: true },
    in: ["pop"],
    out: ["fade"],
    beat: "punch",
    y: 0.2,
    wordMove: "pop",
  },
  wordPop: {
    label: "Word by word",
    spec: { font: "Anton", weight: 400, size: 0.064, color: "#ffffff", highlight: "#f472b6", uppercase: true, shadow: true },
    in: ["wordByWord"],
    out: ["shrink"],
    beat: "punch",
    y: 0.12,
    wordMove: "pop",
    drift: "breathe",
  },
  neon: {
    label: "Neon",
    spec: { font: "Montserrat", weight: 700, size: 0.05, color: "#ecfeff", glow: "#22d3ee", highlight: "#f0abfc", shadow: false },
    in: ["blurIn", "tracking"],
    out: ["blurOut"],
    beat: "punch",
    y: 0.15,
    wordMove: "blurIn",
    past: 0.7,
    drift: "breathe",
  },
  bounce: {
    label: "Bounce",
    spec: { font: "Bebas Neue", weight: 400, size: 0.075, color: "#fde047", highlight: "#ffffff", shadow: true, letterSpacing: 0.02 },
    in: ["bounce", "slideUp"],
    out: ["slideDown"],
    beat: "bounce",
    y: 0.16,
    wordMove: "bounce",
  },
  cinematic: {
    label: "Cinematic",
    spec: { font: "Playfair Display", weight: 400, size: 0.046, color: "#ffffff", letterSpacing: 0.06, shadow: true },
    in: ["tracking", "fade", "blurIn"],
    out: ["blurOut", "fade"],
    beat: "none",
    y: 0.26,
    wordMove: "fade",
    past: 0.5,
    drift: "grow",
  },
  handwritten: {
    label: "Handwritten",
    spec: { font: "Dancing Script", weight: 700, size: 0.062, color: "#fff7ed", highlight: "#fb7185", shadow: true },
    in: ["typewriter", "wave"],
    out: ["fade"],
    beat: "soft",
    y: 0.18,
    wordMove: "slideUp",
    past: 0.75,
    drift: "sway",
  },
  impact: {
    label: "Impact",
    spec: { font: "Anton", weight: 400, size: 0.078, color: "#ffffff", highlight: "#ef4444", uppercase: true, shadow: true },
    in: ["zoomOut", "glitch", "slideUp", "pop"],
    out: ["zoomIn", "shrink"],
    beat: "shake",
    y: 0,
    wordMove: "zoomOut",
  },
  boxed: {
    label: "Boxed",
    spec: { font: "Inter", weight: 800, size: 0.042, color: "#ffffff", background: "#000000b3", highlight: "#38bdf8", shadow: false },
    in: ["slideUp", "slideDown"],
    out: ["slideUp"],
    beat: "punch",
    y: 0.22,
    wordMove: "slideUp",
  },
  ghost: {
    label: "Ghost",
    spec: { font: "Montserrat", weight: 800, size: 0.062, color: "#ffffff", highlight: "#ffffff", ghost: true, ghostFill: 0.14, shadow: false, uppercase: true, letterSpacing: 0.03 },
    in: ["fade", "blurIn"],
    out: ["blurOut"],
    beat: "soft",
    y: 0.14,
    wordMove: "blurIn",
    past: 0.7,
    drift: "float",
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
  /** Placed by the user (missing = the look's place and size). */
  x?: number | null;
  y?: number | null;
  scale?: number | null;
  /** One entrance for every line (missing = the look's mix), and the beat move. */
  motion?: TextAnimation | null;
  beat?: BeatMove | null;
  /** Words as they are sung (default), one word at a time, or the whole line. */
  reveal?: "line" | "words" | "single" | null;
  wordMove?: WordMove | null;
  /** 1 = solid (default), lower = see-through. */
  opacity?: number | null;
  ghost?: boolean | null;
  drift?: TextDrift | null;
  seed: string;
  base: TextSpec;
}

/** Text clips (Titles row) for the lines sung during the reel. */
export function lyricClips(lines: LyricLine[], o: LyricClipOptions): Clip[] {
  const look = LYRIC_LOOKS[o.look] ?? LYRIC_LOOKS.karaoke;
  const x = o.x ?? 0;
  const y = o.y ?? look.y;
  const scale = o.scale && o.scale > 0 ? o.scale : 1;
  const beat = o.beat ?? look.beat;
  // A line move that builds the text itself (typewriter, word by word, wave) is the whole line's own reveal.
  const lineBuild = o.motion === "typewriter" || o.motion === "wordByWord" || o.motion === "wave";
  const reveal = o.reveal ?? (lineBuild ? "line" : "words");
  const ghost = o.ghost ?? !!look.spec.ghost;
  const opacity = o.opacity != null && o.opacity > 0 && o.opacity < 1 ? o.opacity : 1;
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
      animation: o.motion ?? (onDrop ? "zoomOut" : look.in[n % look.in.length]),
      animationOut: look.out[n % look.out.length],
      ...(look.spec.highlight || o.motion === "wordByWord" || reveal !== "line" ? { words } : {}),
    };
    if (reveal !== "line") {
      // The words come in one by one by themselves; these line moves would cut the text up.
      spec.reveal = reveal;
      spec.wordMove = o.wordMove ?? look.wordMove;
      if (look.past != null && reveal === "words") spec.pastOpacity = look.past;
      if (spec.animation === "wordByWord" || spec.animation === "typewriter" || spec.animation === "wave") spec.animation = "fade";
    }
    if (ghost) spec.ghost = true;
    else delete spec.ghost;
    const drift = o.drift ?? look.drift;
    if (drift && drift !== "none") spec.drift = drift;
    spec.size = r3((spec.size ?? 0.05) * scale * (onDrop ? 1.2 : 1));
    const clip = makeClip({
      trackId: TRACK_IDS.text,
      type: "text",
      start,
      duration: r3(end - start),
      text: spec,
      transform: { x, y, scaleX: 1, scaleY: 1, rotation: 0, rotateY: 0, opacity, blur: 0 },
      label: "Lyrics",
      gen: { seed: o.seed, slot: -1, reason: "lyrics" },
    });
    const inside = o.beats.filter((q) => q.t >= start && q.t < end).map((q) => ({ ...q, t: q.t - start }));
    clip.keyframes = beatKeyframes(clip.id, clip.duration, inside, beat, y, onDrop ? 1.3 : 1);
    if (clip.keyframes.x) for (const k of clip.keyframes.x) k.v = r3(k.v + x);
    out.push(clip);
    n++;
  }
  return out;
}

/** A word reduced to how it sounds in Roman letters, so "पुलिस", "pulis" and "Police" compare. */
function soundKey(w: string, language: string): string {
  return toRoman(w, language)
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/(aa|ee|oo|ii|uu)/g, (m) => m[0])
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/c(?!h)/g, "k")
    .replace(/(.)\1+/g, "$1");
}

/** How alike two sound keys are, 0..1 (1 - edit distance / longer length). */
function alike(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

/**
 * Pasted words (one line per line of text) timed to the song. The words the speech model heard
 * (`heard`, even if badly spelt) are matched to the pasted words by how they sound, in order,
 * so each pasted line starts when its words were sung, even when the whole song was pasted and
 * only part of it was heard. Lines with no heard match are placed between their neighbours.
 * Without enough heard words, the lines are spread evenly over [from, to).
 */
export function alignPasted(text: string, heard: LyricLine[], from: number, to: number, language = "english"): LyricLine[] {
  return alignPastedDetailed(text, heard, from, to, language).lines;
}

/** Like alignPasted, and says how many pasted lines had at least one word found in the singing. */
export function alignPastedDetailed(text: string, heard: LyricLine[], from: number, to: number, language = "english"): { lines: LyricLine[]; matched: number; total: number } {
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!rows.length || !(to > from)) return { lines: [], matched: 0, total: 0 };
  const H = heard
    .flatMap((l) => {
      const ws = l.text.split(" ");
      return l.words.map((w, i) => ({ key: soundKey(ws[i] ?? "", language), s: l.start + w.s, e: l.start + w.e }));
    })
    .filter((h) => h.key)
    .sort((x, y) => x.s - y.s);
  const P = rows.flatMap((r, line) => r.split(" ").map((w) => ({ key: soundKey(w, language), line })));
  const spread = () => {
    const step = (to - from) / rows.length;
    return { lines: fixOverlaps(rows.map((r, i) => timedLine(r, r3(from + i * step), r3(from + (i + 1) * step - 0.1)))), matched: 0, total: rows.length };
  };
  if (H.length < 3) return spread();

  // Match pasted words to heard words in order (free to skip pasted words before and after the
  // heard part, and heard noise before and after the pasted part).
  const GAP = -0.5;
  const n = P.length;
  const m = H.length;
  const score: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const back: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0)); // 0 diag, 1 up (skip pasted), 2 left (skip heard)
  for (let i = 1; i <= n; i++) back[i][0] = 1;
  for (let j = 1; j <= m; j++) back[0][j] = 2;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sim = alike(P[i - 1].key, H[j - 1].key);
      const d = score[i - 1][j - 1] + (sim >= 0.5 ? sim * 2 : -1);
      const u = score[i - 1][j] + (j === m ? 0 : GAP);
      const l = score[i][j - 1] + (i === n ? 0 : GAP);
      if (d >= u && d >= l) score[i][j] = d;
      else if (u >= l) {
        score[i][j] = u;
        back[i][j] = 1;
      } else {
        score[i][j] = l;
        back[i][j] = 2;
      }
    }
  }
  // Pasted words before the heard part are skipped for free: start from the best end row.
  const time = new Array<{ s: number; e: number } | null>(n).fill(null);
  let i = n;
  let j = m;
  let best = -Infinity;
  for (let k = 0; k <= n; k++) if (score[k][m] > best) [best, i] = [score[k][m], k];
  let matched = 0;
  while (i > 0 && j > 0) {
    const bk = back[i][j];
    if (bk === 0) {
      if (alike(P[i - 1].key, H[j - 1].key) >= 0.5) {
        time[i - 1] = { s: H[j - 1].s, e: H[j - 1].e };
        matched++;
      }
      i--;
      j--;
    } else if (bk === 1) i--;
    else j--;
  }
  if (matched < 3) return spread();

  // Line times: from their matched words; lines without any are placed between neighbours at
  // the pace of the matched part (so lines before/after the heard part fall outside the reel).
  const raw = rows.map((r, line) => {
    const idx = P.map((p, k) => (p.line === line ? k : -1)).filter((k) => k >= 0);
    const hit = idx.filter((k) => time[k]);
    if (!hit.length) return null;
    const first = hit[0];
    const last = hit[hit.length - 1];
    const perWord = (time[last]!.e - time[first]!.s) / Math.max(1, last - first + 1) || 0.4;
    return { start: Math.max(0, time[first]!.s - (first - idx[0]) * perWord), end: time[last]!.e + (idx[idx.length - 1] - last) * perWord };
  });
  const known = raw.map((t, k) => (t ? k : -1)).filter((k) => k >= 0);
  const pace = known.length > 1 ? (raw[known[known.length - 1]]!.start - raw[known[0]]!.start) / (known[known.length - 1] - known[0]) : 2.5;
  const lines = rows.map((r, k) => {
    let t = raw[k];
    if (!t) {
      const prev = known.filter((q) => q < k).pop();
      const next = known.find((q) => q > k);
      if (prev != null && next != null) {
        const f = (k - prev) / (next - prev);
        const s0 = raw[prev]!.start + (raw[next]!.start - raw[prev]!.start) * f;
        t = { start: s0, end: s0 + (raw[next]!.start - raw[prev]!.start) / (next - prev) };
      } else if (prev != null) t = { start: raw[prev]!.start + (k - prev) * pace, end: raw[prev]!.start + (k - prev + 1) * pace };
      else t = { start: raw[next!]!.start - (next! - k) * pace, end: raw[next!]!.start - (next! - k - 1) * pace };
    }
    return timedLine(r, r3(t.start), r3(Math.max(t.start + 0.4, t.end)));
  });
  // Each word at the moment it was heard; the words between two heard ones share the time.
  let at = 0;
  const exact = fixOverlaps(lines).map((l) => {
    const heard = l.words.map((_, k) => time[at + k]);
    at += l.words.length;
    return heard.some(Boolean) ? { ...l, words: heardTimes(l, heard) } : l;
  });
  return { lines: exact, matched: known.length, total: rows.length };
}

/** Word times of a line (from its start) out of the words that were heard; null = not heard. */
function heardTimes(l: LyricLine, heard: ({ s: number; e: number } | null)[]): LyricLine["words"] {
  const len = l.end - l.start;
  const starts = heard.map((h) => (h ? Math.min(len, Math.max(0, h.s - l.start)) : null));
  // Out of order (a wrong match): left to the words around it.
  for (let i = 1, last = starts[0] ?? 0; i < starts.length; i++) {
    const s = starts[i];
    if (s != null && s < last) starts[i] = null;
    else if (s != null) last = s;
  }
  const out: number[] = [];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (s != null) {
      out.push(s);
      continue;
    }
    let j = i;
    while (j < starts.length && starts[j] == null) j++;
    const from = i ? out[i - 1] : 0;
    const to = j < starts.length ? starts[j]! : len;
    const parts = j - i + (i ? 1 : 0);
    out.push(from + ((to - from) * (i ? 1 : 0)) / Math.max(1, parts));
  }
  return out.map((s, i) => ({ s: r3(s), e: r3(Math.max(s + 0.05, Math.min(out[i + 1] ?? len, heard[i] ? heard[i]!.e - l.start : Infinity))) }));
}

function fixOverlaps(lines: LyricLine[]): LyricLine[] {
  for (let i = 0; i < lines.length - 1; i++) if (lines[i].end > lines[i + 1].start) lines[i].end = r3(Math.max(lines[i].start + 0.2, lines[i + 1].start));
  return lines;
}

function timedLine(text: string, start: number, end: number): LyricLine {
  const words = spreadWords([{ text, start: 0, end: Math.max(0.2, end - start) }]).map((w) => ({ s: w.start, e: w.end }));
  return { start, end, text, words };
}
