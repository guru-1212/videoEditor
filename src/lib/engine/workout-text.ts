/**
 * ChatGPT's answer → a list of exercises. It understands numbered and bulleted lists, plain lines
 * and one line with commas, with sets and reps written in the usual ways ("4x10", "3 sets of
 * 8-12 reps", "30 sec", "4 सेट 10 रेप"). What it gets wrong the user fixes in the list. Pure.
 */
import type { AskExercise } from "./types";

export const MAX_EXERCISES = 8;

const SETS = "(?:sets?|सेट्स?|सेट)";
const REPS = "(?:reps?|repetitions?|रेप्स?|रेप|बार|वेळा)";
const TIME = "(?:seconds?|secs?|sec|s|minutes?|mins?|min|सेकंद|सेकेंड|मिनट|मिनिटे)";
const N = "\\d+(?:\\s*(?:-|–|—|to)\\s*\\d+)?";
/** Tried in order: the first that is found is the line's sets/reps. */
const DETAILS: { re: RegExp; text: (m: RegExpMatchArray) => string }[] = [
  { re: new RegExp(`(\\d+)\\s*${SETS}\\s*(?:of|x|×|\\*|,|-|–|for|में)?\\s*(${N})\\s*(${TIME}(?![\\p{L}\\p{M}]))?\\s*(?:${REPS})?`, "iu"), text: (m) => `${m[1]}×${range(m[2])}${unit(m[3])}` },
  { re: new RegExp(`(\\d+)\\s*(?:x|×|\\*)\\s*(${N})\\s*(${TIME}(?![\\p{L}\\p{M}]))?\\s*(?:${REPS})?`, "iu"), text: (m) => `${m[1]}×${range(m[2])}${unit(m[3])}` },
  { re: new RegExp(`(${N})\\s*${SETS}`, "iu"), text: (m) => `${range(m[1])} sets` },
  { re: new RegExp(`(${N})\\s*${REPS}`, "iu"), text: (m) => `${range(m[1])} reps` },
  { re: new RegExp(`(${N})\\s*(${TIME})(?![\\p{L}\\p{M}])`, "iu"), text: (m) => `${range(m[1])}${unit(m[2])}` },
];

const range = (s: string) => s.replace(/\s*(?:-|–|—|to)\s*/i, "-");
const unit = (s: string | undefined) => (!s ? "" : /^(m|मि)/i.test(s) ? " min" : " sec");

const BULLET = /^\s*(?:[-*•●▪◦‣–—✅☑✔]|\d{1,2}\s*[.):\]]|\(\d{1,2}\)|[०-९]{1,2}\s*[.)])\s*/u;
/** Lines that talk around the list instead of being in it. */
const CHATTER = /[?!।]\s*$|:\s*$|\b(warm[- ]?up|cool[- ]?down|rest \d|let me know|here(?:'s| is| are)|remember|tip|enjoy|good luck)\b/i;

function clean(line: string): string {
  return line
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)) // Hindi / Marathi digits
    .replace(/\*\*|__|`|^#+\s*/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .trim();
}

function parseItem(text: string): AskExercise {
  let detail = "";
  let name = text;
  for (const d of DETAILS) {
    const m = text.match(d.re);
    if (!m) continue;
    detail = d.text(m);
    name = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`;
    break;
  }
  // An explanation after the name ("Shoulder press – keep your back straight") is left out.
  name = name.replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();
  const cut = name.search(/\s[-–—|]\s|[:：]\s/);
  if (cut > 2) name = name.slice(0, cut);
  name = name.replace(/^[\s\-–—:,.·|]+|[\s\-–—:,.·|]+$/g, "");
  return { name, detail };
}

export function parseWorkout(answer: string): AskExercise[] {
  let lines = answer
    .replace(/\r/g, "")
    .split("\n")
    .map(clean)
    .filter(Boolean);
  if (lines.length === 1) {
    // "1. Squat 4x10 2. Lunge 3x12", or "Squat 4x10, Lunge 3x12 and Plank 30 sec".
    const numbered = lines[0].split(/(?:^|\s)\d{1,2}[.)]\s+/).filter((s) => s.trim());
    lines = numbered.length > 1 ? numbered : lines[0].replace(/^[^:]{0,60}:\s*/, "").split(/\s*[,;]\s*(?:and\s+)?|\s+and\s+/i);
    lines = lines.map((l) => l.trim().replace(/[.,;]$/, "")).filter(Boolean);
  } else {
    // A real list among other sentences: only its lines count.
    const listed = lines.filter((l) => BULLET.test(l));
    if (listed.length >= 2) lines = listed;
    else {
      const sized = lines.filter((l) => DETAILS.some((d) => d.re.test(l)));
      lines = sized.length >= 2 ? sized : lines.filter((l) => l.length <= 45 && !CHATTER.test(l));
    }
  }
  const out: AskExercise[] = [];
  for (const line of lines) {
    const item = parseItem(line.replace(BULLET, ""));
    if (/^(sets?|reps?|rest)?$/i.test(item.name)) {
      // "- 4 sets of 10" under an exercise belongs to it.
      const last = out[out.length - 1];
      if (last && !last.detail && item.detail) last.detail = item.detail;
      continue;
    }
    out.push({ name: item.name.slice(0, 40), detail: item.detail });
  }
  return out.slice(0, MAX_EXERCISES);
}
