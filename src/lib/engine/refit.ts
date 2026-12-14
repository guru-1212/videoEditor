/**
 * Re-fit the main row after an edit (delete, reorder, trim): the clips sit back to back with no
 * hole, every cut lands on a beat again, and what sits on top of a clip (its text, stickers,
 * effects, voice) moves with it. The song stays where it is (the beats come from it); at the end
 * it is shortened to the last clip, with a fade, so the reel never ends on black.
 *
 * Pure: takes and returns clip lists, like timeline-ops.ts.
 */
import { sourceTimeAt } from "./keyframes";
import { TRACK_IDS } from "./project";
import { localBeats, normalizeTransitions, refitKeyframes, sortByStart, trimEnd, trimStart } from "./timeline-ops";
import type { Asset, Clip } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const end = (c: Clip) => c.start + c.duration;
const MIN = 0.15;

export interface RefitOptions {
  /** Beat times on the timeline. */
  beats: number[];
  assets: Record<string, Asset>;
  /** How strong each beat is (same beat times), so cuts prefer the strong ones like Generate does. */
  strong?: { t: number; strength: number; downbeat: boolean }[];
  /** Song section starts (the drop, the chorus…) on the timeline: a cut near one lands on it. */
  anchors?: number[];
}

/** Everything the re-fit needs from a project: beats with their strength, and the song's sections. */
export function refitContext(
  project: {
    beats: { time: number; strength: number; downbeat: boolean }[];
    clips: Clip[];
    audioAssetId: string | null;
    generation: { songStart: number } | null;
    analysis: { sections: { start: number }[] } | null;
  },
  assets: Record<string, Asset>,
): RefitOptions {
  const music = project.clips.find((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  const offset = music ? music.start - music.sourceIn : -(project.generation?.songStart ?? 0);
  const strong = project.beats
    .map((b) => ({ t: r3(b.time + offset), strength: b.strength, downbeat: b.downbeat }))
    .filter((b) => b.t >= 0)
    .sort((a, b) => a.t - b.t);
  const anchors = (project.analysis?.sections ?? []).map((x) => r3(x.start + offset)).filter((t) => t > 0.5);
  return { beats: strong.map((b) => b.t), assets, strong, anchors };
}

/** Beat times on the timeline (song beats moved by the music clip's offset), not cut off at its end. */
export function refitBeats(project: { beats: { time: number }[]; clips: Clip[]; audioAssetId: string | null; generation: { songStart: number } | null }): number[] {
  const music = project.clips.find((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  const offset = music ? music.start - music.sourceIn : -(project.generation?.songStart ?? 0);
  return project.beats.map((b) => r3(b.time + offset)).filter((t) => t >= 0).sort((a, b) => a - b);
}

/** How long a clip may last before its video runs out (Infinity for photos and unknown lengths). */
function footageLeft(c: Clip, asset: Asset | undefined, dur: number): boolean {
  if (asset?.kind !== "video" || !asset.duration) return true;
  return sourceTimeAt({ ...c, duration: dur }, dur) <= asset.duration + 0.02;
}

/**
 * End for a clip starting at `start` that wants `want` seconds. It lands on a beat close to
 * `start + want`: the nearest one, or, when the beats' strength is known, a clearly stronger
 * one a beat away, and on a song section's start (the drop) when one is in reach, as Generate does.
 */
function snappedEnd(c: Clip, start: number, want: number, o: RefitOptions): number {
  const asset = c.assetId ? o.assets[c.assetId] : undefined;
  const raw = start + Math.max(MIN, want);
  const period = beatGap(o.beats, raw);
  const info = o.strong?.length ? o.strong : null;
  const ok = (t: number) => t > start + MIN && footageLeft(c, asset, t - start);
  const reach = info ? Math.min(period * 1.1, Math.max(0.12, want * 0.5)) : Math.min(period * 0.55, Math.max(0.12, want * 0.45));
  if (info) {
    const lands = (o.anchors ?? []).filter((a) => ok(a) && Math.abs(a - raw) <= Math.max(reach, period * 2) && a - start >= want * 0.5);
    const cands = [...(info.filter((b) => Math.abs(b.t - raw) <= reach && ok(b.t)) as { t: number; strength: number; downbeat: boolean }[])];
    for (const a of lands) if (!cands.some((b) => Math.abs(b.t - a) < 0.03)) cands.push({ t: a, strength: 1, downbeat: true });
    let best: number | null = null;
    let bestScore = 0;
    for (const b of cands) {
      const near = Math.exp(-(((b.t - raw) / Math.max(0.1, period)) ** 2));
      const onAnchor = lands.some((a) => Math.abs(a - b.t) < 0.06);
      const score = near * (1 + 1.2 * b.strength + (b.downbeat ? 0.8 : 0) + (onAnchor ? 3 : 0));
      if (score > bestScore) {
        bestScore = score;
        best = b.t;
      }
    }
    if (best != null) return best;
  }
  const near = o.beats.filter((b) => ok(b) && Math.abs(b - raw) <= reach).sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw));
  if (near.length) return near[0];
  // No beat close by that the footage reaches: the last beat it does reach, else as it is.
  if (!footageLeft(c, asset, raw - start)) {
    const before = o.beats.filter((b) => b > start + MIN && b <= raw && footageLeft(c, asset, b - start));
    if (before.length) return before[before.length - 1];
  }
  return raw;
}

function beatGap(beats: number[], t: number): number {
  const i = beats.findIndex((b) => b >= t);
  if (i > 0) return beats[i] - beats[i - 1];
  if (i === 0 && beats.length > 1) return beats[1] - beats[0];
  if (beats.length > 1) return beats[beats.length - 1] - beats[beats.length - 2];
  return 0.5;
}

/**
 * Lay out the main row in `order` (its media clips, as they should now play), from the first
 * position that changed. `before` is the main row as it was, for moving what sits on top.
 * Clips before `from` keep their place; a locked clip keeps its place and the clip before it
 * stretches or shrinks to meet it.
 */
export function refitMain(clips: Clip[], before: Clip[], order: Clip[], from: number, o: RefitOptions): Clip[] {
  const main = TRACK_IDS.main;
  const laid: Clip[] = [];
  let cursor = from;
  for (const c of order) {
    if (c.start < from - 1e-3 && end(c) <= from + 1e-3 && before.some((b) => b.id === c.id && Math.abs(b.start - c.start) < 1e-3)) {
      laid.push(c); // untouched, before the edit
      continue;
    }
    if (c.locked) {
      const prev = laid[laid.length - 1];
      if (prev && !prev.locked && prev.start < c.start - MIN && Math.abs(end(prev) - c.start) > 1e-3) laid[laid.length - 1] = resized(prev, prev.start, c.start - prev.start);
      laid.push(c);
      cursor = end(c);
      continue;
    }
    const e = snappedEnd(c, cursor, c.duration, o);
    laid.push(resized(c, cursor, e - cursor, o.beats));
    cursor = e;
  }
  const newEnd = laid.length ? end(laid[laid.length - 1]) : from;

  // What sat on a clip moves with it; a deleted clip's own effects go with it.
  const was = sortByStart(before);
  const now = new Map(laid.map((c) => [c.id, c]));
  const out: Clip[] = [];
  for (const c of clips) {
    if (c.trackId === main && c.type === "media") continue;
    if (c.trackId === TRACK_IDS.music) {
      out.push(fitMusic(c, newEnd, o.assets));
      continue;
    }
    const host = was.find((m) => c.start >= m.start - 0.02 && c.start < end(m) - 0.02);
    let moved = c;
    // Lyrics follow the song, and long layers (a colour grade, lights over many shots) stay.
    const follows = host && c.gen?.reason !== "lyrics" && c.duration <= host.duration * 1.5 + 0.5;
    if (follows && host) {
      const h = now.get(host.id);
      if (!h) {
        if (c.gen) continue; // an auto effect of the deleted shot
      } else if (Math.abs(h.start - host.start) > 1e-4) {
        moved = { ...c, start: r3(Math.max(0, c.start + h.start - host.start)) };
        // Beat effects stay on their beat (the beats aren't perfectly even, so a plain shift can miss it).
        if (c.gen && (c.trackId === TRACK_IDS.fx || c.trackId === TRACK_IDS.light)) {
          const b = o.beats.filter((t) => Math.abs(t - moved.start) <= 0.15).sort((x, y) => Math.abs(x - moved.start) - Math.abs(y - moved.start))[0];
          if (b != null) moved = { ...moved, start: b };
        }
      }
    }
    if (moved.start >= newEnd - 0.05 && laid.length) continue; // past the reel's new end
    if (end(moved) > newEnd + 1e-3 && laid.length && moved.trackId !== TRACK_IDS.music) moved = { ...moved, duration: r3(newEnd - moved.start) };
    out.push(moved);
  }
  return normalizeTransitions([...out, ...laid]);
}

function resized(c: Clip, start: number, dur: number, beats: number[] = []): Clip {
  const next: Clip = { ...c, start: r3(start), duration: r3(Math.max(MIN, dur)) };
  if (Math.abs(next.duration - c.duration) > 1e-4) next.keyframes = refitKeyframes(next, c.duration, localBeats(beats, next));
  return next;
}

/** The song ends with the last clip (with a short fade), or runs further when the reel grew. */
function fitMusic(m: Clip, newEnd: number, assets: Record<string, Asset>): Clip {
  if (m.type !== "audio") return m;
  const want = newEnd - m.start;
  if (want <= MIN) return m;
  const asset = m.assetId ? assets[m.assetId] : undefined;
  const most = asset?.duration ? (asset.duration - m.sourceIn) / Math.max(0.01, m.speed) : Infinity;
  const dur = r3(Math.min(want, most));
  if (Math.abs(dur - m.duration) < 1e-3) return m;
  const shorter = dur < m.duration;
  return { ...m, duration: dur, fadeOut: shorter ? r3(Math.min(1.2, dur * 0.1)) : m.fadeOut };
}

/* ------------------------------------------------------------------ */
/* The edits                                                           */
/* ------------------------------------------------------------------ */

const mainRow = (clips: Clip[]) => sortByStart(clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media"));

/** Delete main-row clips; the later ones move up onto the beats. Other clips are deleted as they are. */
export function deleteAndRefit(clips: Clip[], ids: string[], o: RefitOptions): Clip[] {
  const before = mainRow(clips);
  const gone = new Set(ids);
  const first = before.find((c) => gone.has(c.id));
  const rest = clips.filter((c) => !(gone.has(c.id) && !(c.trackId === TRACK_IDS.main && c.type === "media")));
  if (!first) return rest;
  return refitMain(rest, before, before.filter((c) => !gone.has(c.id)), first.start, o);
}

/** Move main-row clips (kept together, in their order) so they play at `index` among the others. */
export function moveAndRefit(clips: Clip[], ids: string[], index: number, o: RefitOptions): Clip[] {
  const before = mainRow(clips);
  const moving = before.filter((c) => ids.includes(c.id) && !c.locked);
  if (!moving.length) return clips;
  const others = before.filter((c) => !moving.includes(c));
  const at = Math.max(0, Math.min(others.length, index));
  const order = [...others.slice(0, at), ...moving, ...others.slice(at)];
  if (order.every((c, i) => c === before[i])) return clips;
  const firstChanged = order.findIndex((c, i) => c !== before[i]);
  return refitMain(clips, before, order, before[firstChanged].start, o);
}

/**
 * Move a main-row clip's start or end edge to `t` (`t` inside the clip cuts that part away; past
 * the edge shows more of the video). The clip keeps its place and everything after it moves up
 * (or along) onto the beats.
 */
export function trimAndRefit(clips: Clip[], id: string, edge: "start" | "end", t: number, o: RefitOptions): Clip[] {
  const before = mainRow(clips);
  const c = before.find((x) => x.id === id);
  if (!c || c.locked) return clips;
  if (edge === "start" ? t >= end(c) - MIN : t <= c.start + MIN) return clips;
  const asset = c.assetId ? o.assets[c.assetId] : undefined;
  const cut = edge === "start" ? { ...trimStart(c, t, asset), start: c.start } : trimEnd(c, t, asset);
  return refitMain(clips, before, before.map((x) => (x.id === id ? cut : x)), c.start, o);
}
