/**
 * Build-ups: the "triiiiii" parts of a song — drum rolls (many fast hits close together) and
 * rises (the sound getting louder for a few seconds before a drop or chorus). Found from the
 * analysis the app already has (onsets, energy curve, sections), so songs analysed before this
 * existed get them too. Times are song times, in seconds.
 */
import type { BeatAnalysis } from "./types";

export interface BuildUp {
  start: number;
  end: number;
  kind: "roll" | "rise";
  /** 0..1: how clear it is. */
  strength: number;
}

const MIN_LEN = 0.6;
const MAX_LEN = 8;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Runs of fast hits that are much denser than the song usually is. */
export function findRolls(a: Pick<BeatAnalysis, "onsets" | "bpm" | "duration">): BuildUp[] {
  const t = a.onsets.map((o) => o.time).sort((x, y) => x - y);
  if (t.length < 8) return [];
  const beat = a.bpm > 0 ? 60 / a.bpm : 0.5;
  // A roll's hits come at least as fast as 16ths (and never slower than ~6 per second).
  const maxGap = clamp(beat * 0.4, 0.09, 0.16);
  // How busy the song normally is: hits per second in 2 s windows that have any.
  const rates: number[] = [];
  for (let w = 0; w < a.duration; w += 1) {
    let n = 0;
    for (const x of t) if (x >= w && x < w + 2) n++;
    if (n) rates.push(n / 2);
  }
  const usual = median(rates);
  const runs: { start: number; end: number; n: number }[] = [];
  let i = 0;
  while (i < t.length - 1) {
    let j = i;
    while (j + 1 < t.length && t[j + 1] - t[j] <= maxGap) j++;
    const n = j - i + 1;
    if (n >= 6) runs.push({ start: t[i], end: t[j], n });
    i = j + 1;
  }
  // Join pieces of one roll split by a missed hit.
  const merged: typeof runs = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r.start - last.end <= 0.3) {
      last.end = r.end;
      last.n += r.n;
    } else merged.push({ ...r });
  }
  const out: BuildUp[] = [];
  for (const r of merged) {
    const len = r.end - r.start;
    if (len < MIN_LEN - 0.1) continue;
    const rate = r.n / Math.max(0.1, len);
    // Busy hi-hats all through the song are not a roll: it must stand out from the rest.
    if (rate < Math.max(6, usual * 1.7)) continue;
    out.push({ start: r3(r.start), end: r3(Math.min(r.start + MAX_LEN, r.end + Math.min(maxGap, 0.12))), kind: "roll", strength: r3(clamp((rate / Math.max(usual, 1) - 1.2) / 2.5, 0.3, 1)) });
  }
  return out;
}

/** Steady rises in loudness that end where a louder part (drop, chorus) begins. */
export function findRises(a: Pick<BeatAnalysis, "energy" | "sections">): BuildUp[] {
  const { hop, values } = a.energy;
  if (!values.length || hop <= 0) return [];
  // Smooth over ~0.5 s.
  const k = Math.max(1, Math.round(0.25 / hop));
  const sm = values.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(values.length - 1, i + k); j++) {
      s += values[j];
      n++;
    }
    return s / n;
  });
  const at = (time: number) => sm[clamp(Math.round(time / hop), 0, sm.length - 1)];
  const out: BuildUp[] = [];
  for (let s = 1; s < a.sections.length; s++) {
    const sec = a.sections[s];
    const prev = a.sections[s - 1];
    const louder = sec.energy - prev.energy >= 0.08 || ((sec.label === "drop" || sec.label === "chorus") && sec.energy >= 0.55);
    if (!louder) continue;
    const end = sec.start;
    const earliest = Math.max(prev.start, end - 4);
    if (end - earliest < MIN_LEN + 0.4) continue;
    // Where the climb starts: the quietest point in the last 4 s before the change.
    let lowT = end - MIN_LEN;
    for (let x = end - MIN_LEN; x >= earliest; x -= hop) if (at(x) < at(lowT)) lowT = x;
    // Measured before the smoothing reaches the change itself, so a sudden jump is not a rise.
    const rise = at(end - 0.4) - at(lowT);
    if (rise < 0.12 || end - lowT < 1) continue;
    // Mostly going up, not a dip and a bump.
    let up = 0;
    let steps = 0;
    for (let x = lowT; x + 0.3 <= end - 0.1; x += 0.3) {
      steps++;
      if (at(x + 0.3) >= at(x) - 0.01) up++;
    }
    if (steps && up / steps < 0.65) continue;
    out.push({ start: r3(lowT), end: r3(end), kind: "rise", strength: r3(clamp(rise * 2.5, 0.3, 1)) });
  }
  return out;
}

/**
 * All build-ups, merged where a roll and a rise overlap. A roll that stops just before a louder
 * part is stretched to it, so its effect lands on the drop.
 */
export function findBuildUps(a: BeatAnalysis | null | undefined): BuildUp[] {
  if (!a) return [];
  const starts = a.sections.slice(1).map((s) => s.start);
  // New analyses list rolls found from every small hit; older ones only have the main onsets.
  const found: BuildUp[] = a.rolls ? a.rolls.map((r) => ({ ...r, kind: "roll" as const })) : findRolls(a);
  const rolls = found.map((r) => {
    const next = starts.find((s) => s >= r.start + MIN_LEN && s <= r.end + 0.5);
    return next != null ? { ...r, end: r3(next) } : r;
  });
  const all = [...rolls, ...findRises(a)].sort((x, y) => x.start - y.start);
  const out: BuildUp[] = [];
  for (const b of all) {
    const last = out[out.length - 1];
    if (last && b.start < last.end - 0.05) {
      last.end = Math.max(last.end, b.end);
      last.strength = Math.max(last.strength, b.strength);
      if (b.kind === "roll") last.kind = "roll";
    } else out.push({ ...b });
  }
  return out.filter((b) => b.end - b.start >= MIN_LEN - 0.1).map((b) => (b.end - b.start > MAX_LEN ? { ...b, start: r3(b.end - MAX_LEN) } : b));
}
