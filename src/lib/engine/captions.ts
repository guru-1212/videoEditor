/**
 * Auto captions: words heard in the video (with their times, from the speech model in
 * client/captions.ts) grouped into short caption lines, each a text clip that highlights the
 * word being said. Pure: tests feed it word lists.
 */
import type { TextSpec } from "./types";

/** A heard word, in timeline seconds. */
export interface HeardWord {
  text: string;
  start: number;
  end: number;
}

export interface CaptionLine {
  start: number;
  end: number;
  text: string;
  /** Each word's time, relative to the line's start (same order as the words of text). */
  words: { s: number; e: number }[];
}

export type CaptionStyleId = "pop" | "box" | "clean";

export const CAPTION_STYLES: Record<CaptionStyleId, { label: string; spec: Partial<TextSpec> }> = {
  pop: {
    label: "Bold, yellow word",
    spec: { font: "Montserrat", size: 0.048, weight: 900, color: "#ffffff", highlight: "#facc15", uppercase: true, shadow: true, background: null, animation: "pop", animationOut: "none", letterSpacing: 0 },
  },
  box: {
    label: "Box, blue word",
    spec: { font: "Inter", size: 0.04, weight: 800, color: "#ffffff", highlight: "#38bdf8", uppercase: false, shadow: false, background: "#000000b3", animation: "fade", animationOut: "none", letterSpacing: 0 },
  },
  clean: {
    label: "Clean white",
    spec: { font: "Inter", size: 0.04, weight: 700, color: "#ffffff", highlight: null, uppercase: false, shadow: true, background: null, animation: "fade", animationOut: "none", letterSpacing: 0 },
  },
};

export const CAPTION_STYLE_IDS = Object.keys(CAPTION_STYLES) as CaptionStyleId[];

/** Speech-model languages offered (Whisper names). */
export const CAPTION_LANGUAGES: { id: string; label: string }[] = [
  { id: "auto", label: "Detect" },
  { id: "english", label: "English" },
  { id: "hindi", label: "Hindi" },
  { id: "telugu", label: "Telugu" },
  { id: "tamil", label: "Tamil" },
  { id: "kannada", label: "Kannada" },
  { id: "malayalam", label: "Malayalam" },
  { id: "marathi", label: "Marathi" },
  { id: "bengali", label: "Bengali" },
  { id: "urdu", label: "Urdu" },
  { id: "spanish", label: "Spanish" },
  { id: "arabic", label: "Arabic" },
];

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Clean up model words: trim, drop empties and bracketed noises like "[Music]". */
export function cleanWords(words: HeardWord[]): HeardWord[] {
  return words
    .map((w) => ({ ...w, text: w.text.trim() }))
    .filter((w) => w.text && !/^[[(].*[\])]$/.test(w.text) && w.end >= w.start)
    .sort((a, b) => a.start - b.start);
}

/**
 * Short caption lines: a new line after maxWords words or maxChars letters, at a pause longer
 * than `gap`, or after a full stop / question / exclamation. Lines never overlap.
 */
export function groupCaptions(input: HeardWord[], opts: { maxWords?: number; maxChars?: number; gap?: number } = {}): CaptionLine[] {
  const maxWords = opts.maxWords ?? 4;
  const maxChars = opts.maxChars ?? 22;
  const gap = opts.gap ?? 0.6;
  const words = cleanWords(input);
  const groups: HeardWord[][] = [];
  let cur: HeardWord[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
    if (prev && (cur.length >= maxWords || chars > maxChars || w.start - prev.end > gap || /[.?!।]$/.test(prev.text))) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);
  const lines: CaptionLine[] = groups.map((g) => ({
    start: r3(g[0].start),
    end: r3(Math.max(g[g.length - 1].end + 0.15, g[0].start + 0.4)),
    text: g.map((w) => w.text).join(" "),
    words: g.map((w) => ({ s: r3(w.start - g[0].start), e: r3(w.end - g[0].start) })),
  }));
  for (let i = 0; i < lines.length - 1; i++) if (lines[i].end > lines[i + 1].start) lines[i].end = r3(Math.max(lines[i].start + 0.2, lines[i + 1].start));
  return lines;
}

/** Index of the word being said at lt (seconds into the line): the last one that has started. */
export function currentWord(words: { s: number; e: number }[], lt: number): number {
  let k = -1;
  for (let i = 0; i < words.length; i++) if (words[i].s <= lt + 1e-6) k = i;
  return k;
}

/**
 * Words with times from timed chunks without word times (some models only give phrases):
 * each phrase's time is shared by its words in proportion to their length.
 */
export function spreadWords(chunks: { text: string; start: number; end: number }[]): HeardWord[] {
  const out: HeardWord[] = [];
  for (const c of chunks) {
    const ws = c.text.trim().split(/\s+/).filter(Boolean);
    const total = ws.reduce((n, w) => n + w.length + 1, 0);
    let t = c.start;
    for (const w of ws) {
      const d = ((c.end - c.start) * (w.length + 1)) / Math.max(1, total);
      out.push({ text: w, start: r3(t), end: r3(t + d) });
      t += d;
    }
  }
  return out;
}
