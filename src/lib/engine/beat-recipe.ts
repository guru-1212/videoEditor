/**
 * Beat recipes (the Beat FX step): the user groups the song's beats by how loud they are (in dB)
 * or by instrument, gives each group an effect or a random mix, and says how busy it may get.
 * `planBeatHits` turns that into hits: the step's live preview and Generate both use it, so what
 * the preview shows is what the reel gets.
 */
import { hitLength } from "./beat-fill";
import { Rng } from "./random";
import type { BeatGroupFx, BeatInstrument, BeatRecipe, BeatRecipeInst, FxKind } from "./types";

/** Effects a group can get (in the order they are offered). */
export const RECIPE_FX: { id: FxKind; label: string; short: string }[] = [
  { id: "zoomPunch", label: "Zoom punch", short: "Zoom" },
  { id: "flash", label: "Flash", short: "Flash" },
  { id: "shake", label: "Shake", short: "Shake" },
  { id: "rgbSplit", label: "RGB glitch", short: "Glitch" },
  { id: "blurPulse", label: "Blur pulse", short: "Blur" },
  { id: "strobe", label: "Strobe", short: "Strobe" },
  { id: "impact", label: "Big combo (flash + zoom + shake)", short: "Combo" },
];

/** How heavy each effect feels: a random mix puts the heavy ones on the louder beats. */
const HEAVY: Partial<Record<FxKind, number>> = { impact: 1, strobe: 0.95, shake: 0.8, flash: 0.65, zoomPunch: 0.6, rgbSplit: 0.4, blurPulse: 0.2 };

/** Default dB limits for 3, 4 or 5 loudness groups. */
export const DEFAULT_LIMITS: Record<number, number[]> = {
  3: [-4, -10],
  4: [-3, -6, -10],
  5: [-2, -4, -7, -11],
};

const GROUP_NAMES: Record<number, string[]> = {
  3: ["Big hits", "Medium", "Soft"],
  4: ["Big hits", "Strong", "Medium", "Soft"],
  5: ["Big hits", "Strong", "Medium", "Light", "Soft"],
};
const GROUP_COLORS = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#14b8a6"];
const INST_COLORS: Record<BeatRecipeInst, string> = { kick: "#38bdf8", snare: "#f472b6", hat: "#e5e7eb", other: "#94a3b8" };
export const RECIPE_INSTS: { id: BeatRecipeInst; label: string }[] = [
  { id: "kick", label: "Kick / bass" },
  { id: "snare", label: "Snare / clap" },
  { id: "hat", label: "Hi-hat" },
  { id: "other", label: "Other beats" },
];

const none = (): BeatGroupFx => ({ fx: "none" });
const one = (fx: FxKind): BeatGroupFx => ({ fx });
const mix = (...kinds: FxKind[]): BeatGroupFx => ({ fx: "mix", mix: kinds });

function base(): BeatRecipe {
  return {
    by: "loudness",
    limits: [...DEFAULT_LIMITS[4]],
    loud: [none(), none(), none(), none()],
    inst: { kick: none(), snare: none(), hat: none(), other: none() },
    busy: 0.7,
    gap: 0.3,
    follow: true,
    drop: false,
    cutBig: false,
    seed: "beats",
    taps: [],
    tapFx: "zoomPunch",
    marks: [],
  };
}

/** One-tap starting points. */
export const RECIPE_PRESETS: { id: string; label: string; hint: string; make: () => BeatRecipe }[] = [
  {
    id: "gymHype",
    label: "Gym hype",
    hint: "Flash + zoom on the biggest hits, zoom on strong beats, a combo on the drop",
    make: () => ({ ...base(), loud: [mix("zoomPunch", "flash"), one("zoomPunch"), none(), none()], busy: 0.75, gap: 0.3, drop: true, preset: "gymHype" }),
  },
  {
    id: "clean",
    label: "Clean",
    hint: "A small zoom on the biggest hits only, never busy",
    make: () => ({ ...base(), loud: [one("zoomPunch"), none(), none(), none()], busy: 0.4, gap: 0.8, preset: "clean" }),
  },
  {
    id: "maxEnergy",
    label: "Max energy",
    hint: "Something on almost every beat, heavy effects on the loud ones",
    make: () => ({
      ...base(),
      loud: [mix("flash", "shake", "strobe", "zoomPunch"), mix("zoomPunch", "rgbSplit", "shake"), one("zoomPunch"), none()],
      busy: 1,
      gap: 0.2,
      drop: true,
      preset: "maxEnergy",
    }),
  },
  {
    id: "kickSnare",
    label: "Kick & snare",
    hint: "Zoom on every kick, flash on every snare",
    make: () => ({ ...base(), by: "instrument", inst: { kick: one("zoomPunch"), snare: one("flash"), hat: none(), other: none() }, busy: 0.85, gap: 0.25, preset: "kickSnare" }),
  },
  {
    id: "onlyDrop",
    label: "Only the drop",
    hint: "No beat effects, one big combo hit on the drop",
    make: () => ({ ...base(), drop: true, preset: "onlyDrop" }),
  },
  { id: "none", label: "None", hint: "No beat effects at all", make: () => ({ ...base(), busy: 0, preset: "none" }) },
];

export function recipePreset(id: string): BeatRecipe {
  return (RECIPE_PRESETS.find((p) => p.id === id) ?? RECIPE_PRESETS[0]).make();
}

/** Loudness group names and colours for a number of groups. */
export function loudGroups(n: number): { name: string; color: string }[] {
  const names = GROUP_NAMES[n] ?? Array.from({ length: n }, (_, i) => `Group ${i + 1}`);
  return names.map((name, i) => ({ name, color: GROUP_COLORS[i] ?? "#94a3b8" }));
}

export function instColor(i: BeatRecipeInst): string {
  return INST_COLORS[i];
}

/** Change the number of loudness groups, keeping the effects of the loudest ones. */
export function withGroupCount(r: BeatRecipe, n: number): BeatRecipe {
  const loud = Array.from({ length: n }, (_, i) => r.loud[i] ?? none());
  return { ...r, limits: [...(DEFAULT_LIMITS[n] ?? DEFAULT_LIMITS[4])], loud, preset: undefined };
}

export interface RecipeBeat {
  t: number;
  db?: number;
  level?: number;
  inst?: BeatInstrument;
  downbeat: boolean;
  strength: number;
}

/**
 * A beat's loudness in dB (0 = the song's loudest). Songs analysed before 1.0.46 have no dB:
 * it is estimated from their loudness rank, so it is less exact.
 */
export function beatDb(b: Pick<RecipeBeat, "db" | "level" | "downbeat" | "strength">): number {
  if (b.db != null) return b.db;
  if (b.level != null) return Math.round(-(1 - b.level) * 14 * 10) / 10 || 0;
  return Math.round(-(1 - b.strength) * 12 * 10) / 10 - (b.downbeat ? 0 : 1);
}

/** True when the beats carry measured dB (not estimated). */
export function hasRealDb(beats: { db?: number }[]): boolean {
  return beats.some((b) => b.db != null);
}

/** Index of the loudness group of a dB value (0 = loudest). */
export function loudGroupOf(db: number, limits: number[]): number {
  let g = 0;
  for (const l of limits) if (db < l) g++;
  return g;
}

/** The group a beat is in: a loudness group index, or an instrument. */
export function groupOf(b: RecipeBeat, r: BeatRecipe): number | BeatRecipeInst {
  return r.by === "loudness" ? loudGroupOf(beatDb(b), r.limits) : (b.inst ?? "other");
}

function groupFx(b: RecipeBeat, r: BeatRecipe): BeatGroupFx {
  const g = groupOf(b, r);
  return typeof g === "number" ? (r.loud[g] ?? { fx: "none" }) : r.inst[g];
}

export function groupColor(b: RecipeBeat, r: BeatRecipe): string {
  const g = groupOf(b, r);
  return typeof g === "number" ? loudGroups(r.limits.length + 1)[g].color : INST_COLORS[g];
}

/** How many beats are in each group. */
export function groupCounts(beats: RecipeBeat[], r: BeatRecipe): Map<number | BeatRecipeInst, number> {
  const m = new Map<number | BeatRecipeInst, number>();
  for (const b of beats) {
    const g = groupOf(b, r);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

export interface BeatHit {
  /** Time in the caller's time base. */
  t: number;
  kind: FxKind;
  intensity: number;
  duration: number;
  /** Why it is there. */
  from: "group" | "mark" | "tap" | "drop";
}

export interface PlanOptions {
  /** Only hits in [from, to) (caller's time base). */
  from?: number;
  to?: number;
  /** Added to song time (taps, marks) to get the caller's time base. */
  shift?: number;
  /** The drop's time (caller's time base); missing = the loudest beat. */
  drop?: number | null;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** 0 at -15 dB or softer … 1 at 0 dB. */
const loud01 = (db: number) => clamp(1 + db / 15, 0, 1);

function pickFromMix(kinds: FxKind[], prev: FxKind | null, loud: number, rng: Rng): FxKind {
  const list = kinds.length ? kinds : RECIPE_FX.filter((f) => f.id !== "impact").map((f) => f.id);
  // Never the same effect twice in a row (when there is a choice).
  const pool = list.length > 1 && prev ? list.filter((k) => k !== prev) : list;
  const scores = pool.map((k) => {
    const h = HEAVY[k] ?? 0.5;
    // Heavy effects on loud beats, light ones on softer beats.
    return 0.25 + loud * h + (1 - loud) * (1 - h);
  });
  return pool[rng.weightedIndex(scores)];
}

/** 0, ½, ¼, ¾, ⅛ …: the k-th point of an even, ever finer spread over [0, 1). */
function vanDerCorput(k: number): number {
  let v = 0;
  let f = 0.5;
  for (let n = k; n > 0; n >>= 1, f /= 2) if (n & 1) v += f;
  return v;
}

/** The hits a recipe puts on the beats, in time order, never overlapping. */
export function planBeatHits(beatsIn: RecipeBeat[], r: BeatRecipe, o: PlanOptions = {}): BeatHit[] {
  const from = o.from ?? -Infinity;
  const to = o.to ?? Infinity;
  const shift = o.shift ?? 0;
  const beats = [...beatsIn].sort((a, b) => a.t - b.t);
  const nextT = (i: number) => beats[i + 1]?.t ?? beats[i].t + 0.5;
  const inRange = (t: number) => t >= from && t < to;

  // 1. Beats whose group has an effect, thinned by "How busy": the loudest are kept first.
  const cands = beats
    .map((b, i) => ({ b, i, db: beatDb(b), g: groupFx(b, r) }))
    .filter((c) => c.g.fx !== "none" && inRange(c.b.t));
  const keep = Math.round(cands.length * (r.busy <= 0 ? 0 : 0.12 + 0.88 * clamp(r.busy, 0, 1)));
  // Equally loud beats are taken spread over the whole reel, not all from its start (a repeated
  // song, or a song with no measured dB, has many exact ties).
  const spread = new Map(cands.map((c, k) => [c, vanDerCorput(k)]));
  const byLoud = [...cands].sort((a, b) => b.db - a.db || Number(b.b.downbeat) - Number(a.b.downbeat) || b.b.strength - a.b.strength || spread.get(a)! - spread.get(b)!);
  const chosen: typeof cands = [];
  const gap = Math.max(0.05, r.gap);
  for (const c of byLoud) {
    if (chosen.length >= keep) break;
    if (chosen.some((x) => Math.abs(x.b.t - c.b.t) < gap - 1e-6)) continue;
    chosen.push(c);
  }
  chosen.sort((a, b) => a.b.t - b.b.t);

  const rng = new Rng(`recipe-${r.seed}`);
  const strength = (db: number, k: FxKind) => {
    const s = r.follow ? 0.45 + 0.75 * loud01(db) : 0.9;
    return r3(clamp(k === "impact" ? s * 1.15 : s, 0.3, 1.3));
  };
  type Raw = { t: number; kind: FxKind; intensity: number; period: number; from: BeatHit["from"] };
  let prev: FxKind | null = null;
  let hits: Raw[] = chosen.map((c) => {
    const kind = c.g.fx === "mix" ? pickFromMix(c.g.mix ?? [], prev, loud01(c.db), rng) : (c.g.fx as FxKind);
    prev = kind;
    return { t: c.b.t, kind, intensity: strength(c.db, kind), period: nextT(c.i) - c.b.t, from: "group" };
  });

  // 2. Beats changed by hand: their effect, or none.
  const near = (t: number, d = 0.06) => beats.findIndex((b) => Math.abs(b.t - t) <= d);
  for (const m of r.marks) {
    const t = m.t + shift;
    hits = hits.filter((h) => Math.abs(h.t - t) > 0.06);
    if (m.fx === "none" || !inRange(t)) continue;
    const i = near(t);
    const db = i >= 0 ? beatDb(beats[i]) : 0;
    hits.push({ t: i >= 0 ? beats[i].t : t, kind: m.fx, intensity: strength(db, m.fx), period: i >= 0 ? nextT(i) - beats[i].t : 0.5, from: "mark" });
  }

  // 3. Moments tapped along to the song.
  for (const tap of r.taps) {
    const t = r3(tap + shift);
    if (!inRange(t)) continue;
    hits = hits.filter((h) => Math.abs(h.t - t) > 0.08);
    const i = near(t, 0.12);
    hits.push({ t, kind: r.tapFx, intensity: r.follow && i >= 0 ? strength(beatDb(beats[i]), r.tapFx) : 1, period: i >= 0 ? nextT(i) - beats[i].t : 0.5, from: "tap" });
  }

  // 4. The drop gets one big combo hit.
  if (r.drop && beats.length) {
    let dt = o.drop ?? null;
    if (dt != null) {
      const i = near(dt, 0.35);
      if (i >= 0) dt = beats[i].t;
    } else {
      const inside = beats.filter((b) => inRange(b.t) && b.t >= 0.3);
      const loudest = inside.reduce<RecipeBeat | null>((best, b) => (!best || beatDb(b) > beatDb(best) + 0.05 ? b : best), null);
      dt = loudest?.t ?? null;
    }
    if (dt != null && inRange(dt)) {
      hits = hits.filter((h) => h.t < dt! - 0.05 || h.t > dt! + 0.6);
      const i = near(dt);
      hits.push({ t: dt, kind: "impact", intensity: 1.2, period: i >= 0 ? nextT(i) - beats[i].t : 0.5, from: "drop" });
    }
  }

  // Lengths: as each effect wants, but never running into the next hit.
  hits.sort((a, b) => a.t - b.t);
  const out: BeatHit[] = [];
  hits.forEach((h, i) => {
    const next = hits[i + 1]?.t ?? Infinity;
    const d = r3(Math.min(hitLength(h.kind, Math.max(0.15, h.period)), next - h.t - 0.02, to - h.t));
    if (d >= 0.08) out.push({ t: r3(h.t), kind: h.kind, intensity: h.intensity, duration: d, from: h.from });
  });
  return out;
}

/** Times (caller's time base) of the big hits a cut may land on: the loudest group, spaced out. */
export function bigHitTimes(beats: RecipeBeat[], r: BeatRecipe, minGap: number): number[] {
  const top = r.limits[0] ?? -3;
  const out: number[] = [];
  for (const b of [...beats].sort((a, c) => a.t - c.t)) {
    if (beatDb(b) < top) continue;
    if (out.length && b.t - out[out.length - 1] < minGap) continue;
    out.push(b.t);
  }
  return out;
}
