/**
 * The words of a Challenge reel, as ChatGPT writes them: one "KEY: value" line each. The app gives
 * the user the request to paste into ChatGPT, and reads the answer back. Pure.
 */

export const CHALLENGE_PROMPT = `Give me the reel text for this challenge. Use exactly these lines, nothing else.
Hinglish in English letters, no emojis.
DAY: number
WORKOUT: max 3 words
HOOK: max 6 words
CHALLENGE: max 5 words
TARGET: number + reps, seconds or kg
TIME: time limit, or none
PASS: max 5 words
FAIL: max 5 words
QUESTION: max 8 words, for comments`;

export interface ChallengeText {
  day?: number;
  workout?: string;
  hookText?: string;
  title?: string;
  target?: string;
  time?: string;
  pass?: string;
  fail?: string;
  question?: string;
}

const KEYS: Record<string, keyof ChallengeText> = {
  DAY: "day",
  WORKOUT: "workout",
  HOOK: "hookText",
  CHALLENGE: "title",
  TARGET: "target",
  TIME: "time",
  "TIME LIMIT": "time",
  PASS: "pass",
  PASSED: "pass",
  FAIL: "fail",
  FAILED: "fail",
  QUESTION: "question",
};
const NAMES = Object.keys(KEYS).sort((a, b) => b.length - a.length).join("|");
/** A key at the start of a line in any case, or in capitals anywhere (an answer pasted as one line). */
const KEY = new RegExp(`(?:^|\\n)[ \\t>*_#•\\-\\d.)]*(${NAMES})[ \\t*_]*[:：=][ \\t*_]*`, "gi");
const INLINE = new RegExp(`\\s(${NAMES})[*_]*[:：][ \\t*_]*`, "g");
const NOTHING = /^(none|no|nil|n\/?a|nahi|no limit|-+|–|—)$/i;

function clean(s: string): string {
  const v = s
    .replace(/\*\*|__|`/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”‘’*]+|["'“”‘’*]+$/g, "")
    .trim();
  // The request itself pasted back, instead of the answer.
  if (/^(max \d+ words\b.*|number( \+ reps.*)?|time limit, or none)$/i.test(v)) return "";
  return NOTHING.test(v) ? "" : v;
}

/** What it finds; a key that isn't in the text is missing in the result. */
export function parseChallenge(answer: string): ChallengeText {
  const text = answer.replace(/\r/g, "");
  const marks: { key: keyof ChallengeText; from: number; to: number }[] = [];
  for (const re of [KEY, INLINE]) {
    for (const m of text.matchAll(re)) {
      const to = m.index + m[0].length;
      if (!marks.some((x) => m.index < x.to && to > x.from)) marks.push({ key: KEYS[m[1].toUpperCase()], from: m.index, to });
    }
  }
  marks.sort((a, b) => a.from - b.from);
  const out: ChallengeText = {};
  marks.forEach((m, i) => {
    // One line each: what ChatGPT adds under the last one isn't part of it.
    const value = clean(text.slice(m.to, marks[i + 1]?.from ?? text.length).trim().split("\n")[0]);
    if (m.key === "day") {
      const n = parseInt(value.replace(/\D+/g, ""), 10);
      if (n > 0 && n < 10000) out.day = n;
    } else if (out[m.key] === undefined) out[m.key] = value;
  });
  return out;
}

export interface Goal {
  count: "reps" | "timer" | "none";
  /** Reps, or seconds. 0 = no number given. */
  n: number;
}

/** "50 reps" → count 50 reps; "2 minutes" → a clock to 2:00; "100 kg" → nothing to count. */
export function goalOf(target: string): Goal {
  const t = target.toLowerCase();
  const reps = t.match(/(\d+)\s*(?:reps?|times|baar|bar\b|push|pull|squat|sit|crunch|jump|burpee|lunge)/) ?? t.match(/(?:x|×)\s*(\d+)/);
  if (reps) return { count: "reps", n: +reps[1] };
  const clock = t.match(/(\d+):(\d\d)\b/);
  if (clock) return { count: "timer", n: +clock[1] * 60 + +clock[2] };
  const time = t.match(/(\d+(?:\.\d+)?)\s*(m|s)(?:in(?:ute)?s?|ec(?:ond)?s?)?\b/);
  if (time) return { count: "timer", n: Math.round(+time[1] * (time[2] === "m" ? 60 : 1)) };
  const bare = t.match(/^\D{0,3}(\d+)\D{0,3}$/);
  return bare && !/kg|lb/.test(t) ? { count: "reps", n: +bare[1] } : { count: "none", n: 0 };
}
