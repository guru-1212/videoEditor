/**
 * Fill a reference reel's shots with the user's footage that looks like them. Each slot of the
 * edit already has its time (cut on the beats) and the reference shot it copies; this picks, for
 * every slot, which photo or video goes there and which part of the video: the stretch whose
 * framing, person position and movement fit the reference shot best, still sharp and well lit.
 * The strongest slots (the drop, section starts) choose first.
 */
import { hasHighlights, windowStats } from "./highlights";
import { FRAMING_LABEL, hasSubjects, lookOf, lookScore, type ShotLook } from "./shot-look";
import type { Asset } from "./types";

export interface MatchSlot {
  /** Reel seconds the slot lasts. */
  dur: number;
  /** Video speed it will play at (source seconds per reel second). */
  speed: number;
  /** How much it matters (the drop and section starts most): stronger slots choose first. */
  weight: number;
  /** What the reference shot shows (null: nothing to match, quality alone decides). */
  look: ShotLook | null;
}

export interface MatchPick {
  asset: Asset;
  sourceIn: number;
  speed: number;
  /** How well it fits the reference shot, 0..1 (null: nothing to match against). */
  fit: number | null;
  /** E.g. "close-up → close-up". */
  note?: string;
}

export interface MatchOptions {
  /** Keep this media per slot (the user's own order) and only choose the part of each video. */
  order?: Asset[];
  /** Starred items go on the strongest slots. */
  stars?: Set<string>;
  /** Parts of videos already used in the reel (also updated here). */
  used?: Map<string, [number, number][]>;
}

/** How much the fit counts against picture quality. */
const LOOK_WEIGHT = 0.65;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

interface Option {
  sourceIn: number;
  len: number;
  look: ShotLook | null;
  quality: number;
}

/** The parts of an item worth trying for a slot `len` source-seconds long. */
function optionsFor(asset: Asset, len: number): Option[] {
  const subjects = hasSubjects(asset.subjects) ? asset.subjects.samples : null;
  if (asset.kind !== "video") {
    return [{ sourceIn: 0, len: 0, look: subjects ? lookOf(subjects, 0, 0) : null, quality: asset.score?.overall ?? 0.5 }];
  }
  const V = asset.duration ?? 0;
  const span = Math.min(len, V);
  const last = Math.max(0, V - span);
  const step = Math.max(0.25, Math.min(1, span / 3));
  const out: Option[] = [];
  for (let s = 0; s <= last + 1e-6; s += step) {
    let quality = asset.score?.overall ?? 0.5;
    if (hasHighlights(asset.highlights)) {
      const st = windowStats(asset.highlights, s, s + span);
      const cuts = asset.highlights.scenes.filter((t) => t > s + 0.12 && t < s + span - 0.12).length;
      // The first moments of a clip are often the phone being pointed: a little less likely.
      quality = st.score - 0.25 * cuts - (s < 0.2 ? 0.05 : 0);
    }
    out.push({ sourceIn: r3(s), len: span, look: subjects ? lookOf(subjects, s, s + span) : null, quality });
  }
  return out;
}

function overlapShare(used: [number, number][] | undefined, a: number, b: number): number {
  if (!used?.length || b <= a) return 0;
  let o = 0;
  for (const [u0, u1] of used) o += Math.max(0, Math.min(b, u1) - Math.max(a, u0));
  return Math.min(1, o / (b - a));
}

/**
 * For each slot, the footage to show. `pool` is every usable item (or `order` keeps the user's
 * choice per slot). Deterministic: the same footage and edit always match the same way.
 */
export function matchShots(slots: MatchSlot[], pool: Asset[], opts: MatchOptions = {}): MatchPick[] {
  const picks: (MatchPick | null)[] = slots.map(() => null);
  const used = opts.used ?? new Map<string, [number, number][]>();
  const uses = new Map<string, number>();
  const cache = new Map<string, Option[]>();
  const optionsOf = (a: Asset, len: number) => {
    const key = `${a.id}:${r3(len)}`;
    let o = cache.get(key);
    if (!o) cache.set(key, (o = optionsFor(a, len)));
    return o;
  };
  const heavy = [...slots.map((s, i) => ({ i, w: s.weight }))].sort((x, y) => y.w - x.w || x.i - y.i);
  const topSlots = new Set(heavy.slice(0, Math.max(1, Math.round(slots.length * 0.3))).map((x) => x.i));

  for (const { i } of heavy) {
    const slot = slots[i];
    const choices = opts.order ? [opts.order[i]] : pool;
    let best: { asset: Asset; o: Option; v: number; fit: number | null } | null = null;
    for (const asset of choices) {
      if (!asset) continue;
      const need = slot.dur * slot.speed;
      const n = uses.get(asset.id) ?? 0;
      const next = (k: number) => picks[k]?.asset.id === asset.id;
      // Variety: the same item again costs a little, right next to itself more.
      const penalty = opts.order ? 0 : Math.min(n, 3) * 0.08 + (next(i - 1) || next(i + 1) ? 0.2 : 0);
      const star = opts.stars?.has(asset.id) ? (topSlots.has(i) ? 0.15 : -0.05) : 0;
      for (const o of optionsOf(asset, need)) {
        const fit = slot.look && o.look ? lookScore(slot.look, o.look) : null;
        const reuse = asset.kind === "video" ? overlapShare(used.get(asset.id), o.sourceIn, o.sourceIn + o.len) * 0.6 : 0;
        const v = (fit == null ? 0.5 : fit) * LOOK_WEIGHT + o.quality * (1 - LOOK_WEIGHT) - reuse - penalty + star;
        if (!best || v > best.v + 1e-9) best = { asset, o, v, fit };
      }
    }
    if (!best) continue;
    const { asset, o } = best;
    let speed = slot.speed;
    const V = asset.duration ?? 0;
    // A video shorter than the slot plays a little slower to fill it.
    if (asset.kind === "video" && V > 0 && slot.dur * speed > V) speed = r3(Math.max(0.5, V / slot.dur));
    if (asset.kind === "video") used.set(asset.id, [...(used.get(asset.id) ?? []), [o.sourceIn, o.sourceIn + slot.dur * speed]]);
    uses.set(asset.id, (uses.get(asset.id) ?? 0) + 1);
    picks[i] = {
      asset,
      sourceIn: asset.kind === "video" ? o.sourceIn : 0,
      speed: asset.kind === "video" ? speed : 1,
      fit: best.fit == null ? null : r3(best.fit),
      ...(slot.look && o.look ? { note: `${FRAMING_LABEL[slot.look.framing]} → ${FRAMING_LABEL[o.look.framing]}` } : {}),
    };
  }
  // Every slot gets something (a slot can only stay empty with an empty pool).
  return picks.map((p, i) => p ?? { asset: opts.order?.[i] ?? pool[i % Math.max(1, pool.length)], sourceIn: 0, speed: 1, fit: null });
}
