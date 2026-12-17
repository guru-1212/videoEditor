/**
 * Lyrics that need no speech model: timed lyrics from a lyrics library (LRC text), words timed by
 * the user tapping along, and moving all lines so they sit on the user's copy of the song.
 * Pure: song seconds in, lines out.
 */
import { spreadWords } from "./captions";
import type { LyricLine } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** How long a line stays up when the next one is far away (an instrumental part). */
const holdFor = (text: string) => Math.max(1.8, Math.min(8, text.split(" ").length * 0.7 + 0.8));

/** A line from `start`, gone by `next` at the latest; the words share its time. */
function line(text: string, start: number, next: number): LyricLine {
  const end = r3(Math.max(start + 0.3, Math.min(next, start + holdFor(text))));
  const words = spreadWords([{ text, start: 0, end: r3(end - start) }]).map((w) => ({ s: r3(w.start), e: r3(w.end) }));
  return { start: r3(start), end, text, words };
}

/**
 * Lines from LRC text ("[01:23.45] words"). A time with no words ends the line before it; one line
 * may carry several times (a repeated chorus).
 */
export function linesFromLrc(lrc: string): LyricLine[] {
  const marks: { t: number; text: string }[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d{1,3}):(\d{2}(?:[.:]\d{1,3})?)\]/g)];
    if (!times.length) continue;
    const text = row
      .replace(/\[[^\]]*\]|<[^>]*>/g, " ")
      .replace(/[♪♫]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    for (const m of times) marks.push({ t: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text });
  }
  marks.sort((a, b) => a.t - b.t);
  return marks.flatMap((m, i) => (m.text ? [line(m.text, m.t, marks[i + 1]?.t ?? Infinity)] : []));
}

/** Lines timed by tapping: `taps[i]` is the song time when row i started. Untapped rows are left out. */
export function linesFromTaps(rows: string[], taps: number[]): LyricLine[] {
  const n = Math.min(rows.length, taps.length);
  return Array.from({ length: n }, (_, i) => line(rows[i], Math.max(0, taps[i]), i + 1 < n ? taps[i + 1] : Infinity));
}

/** Every line `by` seconds later (negative: earlier). Lines before the song's start are kept. */
export function shiftLines(lines: LyricLine[], by: number): LyricLine[] {
  return lines.map((l) => ({ ...l, start: r3(l.start + by), end: r3(l.end + by) }));
}

/** The words as typed or copied: one line of the song per line. */
export function lyricRows(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const SCRIPTS: [string, RegExp][] = [
  ["telugu", /[ఀ-౿]/],
  ["hindi", /[ऀ-ॿ]/],
  ["tamil", /[஀-௿]/],
  ["kannada", /[ಀ-೿]/],
  ["malayalam", /[ഀ-ൿ]/],
  ["bengali", /[ঀ-৿]/],
  ["gujarati", /[઀-૿]/],
  ["punjabi", /[਀-੿]/],
];

/** The language of these words, told by their letters; English when they are Roman letters. */
export function languageOf(text: string): string {
  return SCRIPTS.find(([, re]) => re.test(text))?.[0] ?? "english";
}

/** A song name to search for, from a file name. "" when the name says nothing about the song. */
export function songQuery(name: string): string {
  const q = name
    .replace(/\.(mp3|m4a|aac|wav|ogg|opus|flac|mp4|mov|webm|mkv)$/i, "")
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, " ")
    .replace(/(https?:\/\/)?(www\.)?[\w-]+\.(com|in|net|org|me|fm|co)\b/gi, " ")
    .replace(/\b\d{2,3}\s?k(bps)?\b/gi, " ")
    .replace(/\b(official|full|video|audio|song|lyrical|lyrics|hd|4k|mp3|status|ringtone|download)\b/gi, " ")
    .replace(/[_\-–|+.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // "VID 20260101 0004", "instagram reel", "AUD 12": nothing to search for.
  return /^(vid|aud|img|ptt|recording|instagram|reel|voice|track|untitled|from link)?[\s\d]*$/i.test(q) || /^(instagram|reel)\b/i.test(q) ? "" : q;
}
