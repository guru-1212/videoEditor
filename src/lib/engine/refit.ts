/**
 * Re-fit the main row after an edit (delete, reorder, trim): the clips sit back to back with no
 * hole, every cut lands on a beat again, and what sits on top of a clip (its text, stickers,
 * voice) moves with it. The song stays where it is, and so do the beat effects and lights on it
 * (they belong to the song's beats, not to a clip). In "Continue video" the end of the reel fills
 * up with the rest of the last video, up to the song's end. When the clips end before the song,
 * the song is shortened to the last clip, with a fade, so the reel never ends on black.
 *
 * Pure: takes and returns clip lists, like timeline-ops.ts.
 */
import { openingEnd } from "./ask";
import { endingStart } from "./challenge";
import { validCut } from "./cuts";
import { firstDrop } from "./generator";
import { sourceTimeAt } from "./keyframes";
import { TRACK_IDS, uid } from "./project";
import { beatPosition } from "./reference";
import { applySpeedEdit } from "./speed";
import { localBeats, normalizeTransitions, refitKeyframes, songPlacements, sortByStart, trimEnd, trimRoom, trimStart } from "./timeline-ops";
import type { Asset, Clip, AnalysisSection, MediaItem } from "./types";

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
  /** The song's drop (or first chorus) on the timeline. */
  drop?: number | null;
  /** A fixed end for a clip starting at `start`, instead of the usual beat snapping. */
  endOf?: (c: Clip, start: number) => number | undefined;
  /** Beat snap is off: every clip keeps exactly the length it has. */
  exact?: boolean;
  /** The clip whose edge the user is dragging: it lands on the beat nearest to the finger, not on a stronger one further away. */
  nearestFor?: string;
  /**
   * Media order "Continue video": a clip that played on from the piece of the same video before
   * it still does after the edit (it starts in the video where that piece now ends).
   */
  continueVideo?: boolean;
  /** Where the part the user picked in the Cut step ends, by asset: filling up the reel stops there. */
  cutEnds?: Map<string, number>;
  /** "Ask ChatGPT" reels: the opening before the song ends here (0 = no opening). */
  opening?: number;
  /** "Challenge" reels: ChatGPT's reaction after the song starts here (null = none). */
  ending?: number | null;
}

/** Everything the re-fit needs from a project: beats with their strength, and the song's sections. */
export function refitContext(
  project: {
    beats: { time: number; strength: number; downbeat: boolean }[];
    clips: Clip[];
    audioAssetId: string | null;
    generation: { songStart: number } | null;
    analysis: { sections: (Pick<AnalysisSection, "start"> & Partial<AnalysisSection>)[] } | null;
    style?: { orderMode?: string };
    media?: MediaItem[];
    ask?: unknown;
  },
  assets: Record<string, Asset>,
): RefitOptions {
  const places = songPlacements(project);
  const offset = places[0].offset;
  const strong = onTimeline(places, project.beats.map((b) => ({ time: b.time, v: { strength: b.strength, downbeat: b.downbeat } }))).map(({ t, v }) => ({ t, ...v }));
  const anchors = onTimeline(places, (project.analysis?.sections ?? []).map((x) => ({ time: x.start, v: 0 })))
    .map((x) => x.t)
    .filter((t) => t > 0.5);
  const drop = firstDrop({ sections: (project.analysis?.sections ?? []) as AnalysisSection[] });
  const cutEnds = new Map<string, number>();
  for (const m of project.media ?? []) {
    const cut = validCut(m.cut, assets[m.assetId]);
    if (cut) cutEnds.set(m.assetId, cut.out);
  }
  return {
    beats: strong.map((b) => b.t),
    assets,
    strong,
    anchors,
    drop: drop == null ? null : r3(drop + offset),
    continueVideo: project.style?.orderMode === "continue",
    cutEnds,
    opening: project.ask ? openingEnd(project.clips) : 0,
    ending: project.ask ? endingStart(project.clips) : null,
  };
}

/**
 * Song times placed on the timeline through each music clip of the song (several when it
 * repeats), sorted. The last one isn't cut off at its end, so the reel can grow past the song.
 */
function onTimeline<T>(places: { offset: number; lo: number; hi: number }[], xs: { time: number; v: T }[]): { t: number; v: T }[] {
  const out: { t: number; v: T }[] = [];
  places.forEach(({ offset, lo, hi }, k) => {
    const last = k === places.length - 1;
    for (const x of xs) {
      const t = r3(x.time + offset);
      if (t < 0 || (places.length > 1 && (t < lo - 1e-3 || (!last && t > hi - 0.03)))) continue;
      out.push({ t, v: x.v });
    }
  });
  return out.sort((a, b) => a.t - b.t);
}

/** Beat times on the timeline (song beats moved by the music clip's offset), not cut off at its end. */
export function refitBeats(project: { beats: { time: number }[]; clips: Clip[]; audioAssetId: string | null; generation: { songStart: number } | null }): number[] {
  return onTimeline(songPlacements(project), project.beats.map((b) => ({ time: b.time, v: 0 }))).map((x) => x.t);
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
  if (o.exact) return r3(raw);
  const period = beatGap(o.beats, raw);
  const info = o.strong?.length ? o.strong : null;
  const ok = (t: number) => t > start + MIN && footageLeft(c, asset, t - start);
  if (o.nearestFor === c.id) {
    const by = (b: number) => Math.abs(b - raw);
    const nearest = o.beats.reduce<number | null>((m, b) => (ok(b) && by(b) <= period && (m == null || by(b) < by(m)) ? b : m), null);
    if (nearest != null) return nearest;
  }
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
export function refitMain(clips: Clip[], before: Clip[], order: Clip[], from: number, o: RefitOptions, unlink: string[] = []): Clip[] {
  const main = TRACK_IDS.main;
  const laid: Clip[] = [];
  const links = continuations(before, o);
  /** A clip left out because the piece before it now shows all its footage → that piece. */
  const standIn = new Map<string, string>();
  let cursor = from;
  for (let c of order) {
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
    let want = c.duration;
    // "Continue video": play on from where the piece before (same video) now stops.
    const link = links.get(c.id);
    const prev = laid[laid.length - 1];
    if (link && prev && !unlink.includes(c.id) && (standIn.get(link) ?? link) === prev.id) {
      const V = o.assets[c.assetId!]?.duration ?? Infinity;
      const at = r3(sourceEnd(prev));
      if (Math.abs(at - c.sourceIn) > 1e-3) {
        if (V - at < 0.3) {
          standIn.set(c.id, prev.id); // the piece before already shows all of it
          continue;
        }
        const plain = !c.keyframes.speed?.length;
        // A piece that showed the video to its end still does; the others keep their length.
        const toEnd = plain && Number.isFinite(V) && sourceEnd(c) >= V - 0.6;
        c = { ...c, sourceIn: at };
        if (toEnd) want = (V - at) / Math.max(0.01, c.speed);
        else if (plain && Number.isFinite(V)) want = Math.min(want, (V - at) / Math.max(0.01, c.speed));
      }
    }
    const e = o.endOf?.(c, cursor) ?? snappedEnd(c, cursor, want, o);
    laid.push(resized(c, cursor, e - cursor, o.beats));
    cursor = e;
  }
  if (o.continueVideo && !o.endOf) fillToSong(laid, clips, o);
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
    // Beat effects and lights are on the song's beats, so they stay with the song. Lyrics follow
    // the song too, and long layers (a colour grade over many shots) stay.
    const onSong = c.trackId === TRACK_IDS.fx || c.trackId === TRACK_IDS.light;
    const follows = host && !onSong && c.gen?.reason !== "lyrics" && c.duration <= host.duration * 1.5 + 0.5;
    if (follows && host) {
      const h = now.get(host.id);
      if (!h) {
        if (c.gen) continue; // an auto layer of the deleted shot
      } else if (Math.abs(h.start - host.start) > 1e-4) {
        moved = { ...c, start: r3(Math.max(0, c.start + h.start - host.start)) };
      }
    }
    if (moved.start >= newEnd - 0.05 && laid.length) continue; // past the reel's new end
    if (end(moved) > newEnd + 1e-3 && laid.length && moved.trackId !== TRACK_IDS.music) moved = { ...moved, duration: r3(newEnd - moved.start) };
    out.push(moved);
  }
  return normalizeTransitions([...out, ...laid]);
}

/**
 * "Continue video": when the clips now end before the song does (a part was deleted or cut
 * away), the last video plays on into the end of the reel, cut on the beats, until the song or
 * the video ends. The new pieces are like the last clip, about as long as its clips.
 */
function fillToSong(laid: Clip[], clips: Clip[], o: RefitOptions): void {
  const songEnd = Math.max(0, ...clips.filter((c) => c.trackId === TRACK_IDS.music && c.type === "audio").map(end));
  let last = laid[laid.length - 1];
  if (!last || last.locked || !last.assetId) return;
  const asset = o.assets[last.assetId];
  const V = asset?.kind === "video" ? (o.cutEnds?.get(last.assetId) ?? asset.duration ?? 0) : 0;
  const same = laid.filter((c) => c.assetId === last.assetId && !c.keyframes.speed?.length).map((c) => c.duration).sort((a, b) => a - b);
  const typical = same.length ? same[Math.floor(same.length / 2)] : last.duration;
  for (let guard = 0; guard < 400; guard++) {
    const cursor = end(last);
    const at = r3(sourceEnd(last));
    if (songEnd - cursor < 0.3 || V - at < 0.3) return;
    const speed = Math.max(0.01, last.speed);
    const { speed: _drop, ...keyframes } = last.keyframes;
    void _drop;
    const c: Clip = { ...last, id: uid("clip"), sourceIn: at, keyframes, transitionIn: undefined, speedEdit: undefined, stretched: undefined, locked: false };
    const room = Math.min(songEnd - cursor, (V - at) / speed);
    let e = snappedEnd(c, cursor, Math.min(typical, room), o);
    // Don't leave a sliver of song or video for one more tiny piece.
    if (songEnd - e < MIN * 2 || cursor + room - e < MIN * 2) e = cursor + room;
    e = Math.min(e, cursor + room);
    if (e - cursor < MIN) return;
    last = resized(c, cursor, e - cursor, o.beats);
    laid.push(last);
  }
}

/** Where a clip's footage stops in its video. */
const sourceEnd = (c: Clip) => sourceTimeAt(c, c.duration);

/**
 * "Continue video": each main-row clip that starts in its video where the clip just before it
 * (the same video) stopped → that clip's id. Empty in the other media orders.
 */
function continuations(before: Clip[], o: RefitOptions): Map<string, string> {
  const links = new Map<string, string>();
  if (!o.continueVideo) return links;
  for (let i = 1; i < before.length; i++) {
    const p = before[i - 1];
    const c = before[i];
    if (!c.assetId || c.assetId !== p.assetId || c.locked || o.assets[c.assetId]?.kind !== "video") continue;
    if (Math.abs(c.sourceIn - sourceEnd(p)) <= 0.1) links.set(c.id, p.id);
  }
  return links;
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

/**
 * The opening of an "Ask ChatGPT" reel has no beats: its clips sit back to back as long as they
 * are, and everything after the edited clip (the rest of the opening, the song, the workout and
 * its effects) moves by the same time, so the workout stays on the beats.
 */
function relayOpening(clips: Clip[], order: Clip[], opening: number, from = 0): Clip[] {
  const before = mainRow(clips).filter((c) => c.start < opening - 0.02);
  const laid = new Map<string, Clip>();
  let t = from;
  for (const c of order) {
    laid.set(c.id, { ...c, start: r3(t) });
    t = r3(t + c.duration);
  }
  const by = r3(t - opening);
  const out: Clip[] = [];
  for (const c of clips) {
    if (before.includes(c)) {
      const l = laid.get(c.id);
      if (l) out.push(l);
      continue;
    }
    if (c.start >= opening - 0.02) {
      out.push(by ? { ...c, start: r3(c.start + by) } : c);
      continue;
    }
    // Text on the opening goes with the clip under it, and leaves with it.
    const host = before.find((m) => c.start >= m.start - 0.02 && c.start < end(m) - 0.02);
    const now = host && laid.get(host.id);
    if (host && !now) continue;
    out.push(host && now ? { ...c, start: r3(Math.max(0, c.start + now.start - host.start)) } : c);
  }
  return normalizeTransitions(out);
}

/** The opening's main-row clips when `c` is one of them, else null. */
function openingOf(clips: Clip[], c: Clip | undefined, o: RefitOptions): Clip[] | null {
  if (!o.opening || !c || c.start >= o.opening - 0.02) return null;
  return mainRow(clips).filter((x) => x.start < o.opening! - 0.02);
}

/**
 * The reaction at the end of a "Challenge" reel has no beats either: the song and the clips before
 * it are edited as if it weren't there (`edit`), the reaction by itself (`own`), and then it is
 * put back right after them.
 */
function aroundEnding(clips: Clip[], ids: string[], o: RefitOptions, edit: (body: Clip[], ids: string[], o: RefitOptions) => Clip[], own: (tail: Clip[], row: Clip[], ids: string[]) => Clip[] | null): Clip[] | null {
  const from = o.ending;
  if (from == null) return null;
  const inTail = (c: Clip) => c.start >= from - 0.02;
  let body = clips.filter((c) => !inTail(c));
  let tail = clips.filter(inTail);
  const mine = ids.filter((id) => tail.some((c) => c.id === id));
  const theirs = ids.filter((id) => !mine.includes(id));
  if (mine.length) {
    const row = mainRow(tail);
    const order = own(tail, row, mine);
    if (order) tail = relayOpening(tail.filter((c) => !(mine.includes(c.id) && !row.includes(c)) || order.some((x) => x.id === c.id)), order, Infinity, from);
  }
  if (theirs.length) body = edit(body, theirs, { ...o, ending: null });
  const by = r3(mainRow(body).reduce((t, c) => Math.max(t, end(c)), 0) - from);
  return [...body, ...(by ? tail.map((c) => ({ ...c, start: r3(c.start + by) })) : tail)];
}

/** Delete main-row clips; the later ones move up onto the beats. Other clips are deleted as they are. */
export function deleteAndRefit(clips: Clip[], ids: string[], o: RefitOptions): Clip[] {
  const split = aroundEnding(clips, ids, o, deleteAndRefit, (_, row, gone) => row.filter((c) => !gone.includes(c.id)));
  if (split) return split;
  const before = mainRow(clips);
  const gone = new Set(ids);
  const first = before.find((c) => gone.has(c.id));
  const rest = clips.filter((c) => !(gone.has(c.id) && !(c.trackId === TRACK_IDS.main && c.type === "media")));
  if (!first) return rest;
  const opening = openingOf(rest, first, o);
  if (opening) {
    const left = relayOpening(rest, opening.filter((c) => !gone.has(c.id)), o.opening!);
    const later = ids.filter((id) => before.some((c) => c.id === id && !opening.includes(c)));
    if (!later.length) return left;
    // Clips of the workout deleted together with some of the opening: those go in a second step, on the beats.
    const by = openingEnd(left) - o.opening!;
    const at = (t: number) => r3(t + by);
    return deleteAndRefit(left, later, { ...o, opening: 0, beats: o.beats.map(at), strong: o.strong?.map((b) => ({ ...b, t: at(b.t) })), anchors: o.anchors?.map(at), drop: o.drop == null ? o.drop : at(o.drop) });
  }
  return refitMain(rest, before, before.filter((c) => !gone.has(c.id)), first.start, o);
}

/** Move main-row clips (kept together, in their order) so they play at `index` among the others. */
export function moveAndRefit(clips: Clip[], ids: string[], index: number, o: RefitOptions): Clip[] {
  if (o.ending != null) {
    const body = mainRow(clips).filter((c) => c.start < o.ending! - 0.02);
    const mixed = new Set(ids.map((id) => body.some((c) => c.id === id))).size > 1;
    if (mixed) return clips; // the reaction and the challenge don't mix
    return (
      aroundEnding(clips, ids, o, (b, m, opts) => moveAndRefit(b, m, Math.min(index, body.length - m.length), opts), (_, row, m) => {
        const rest = row.filter((c) => !m.includes(c.id));
        const at = Math.max(0, Math.min(rest.length, index - body.length));
        return [...rest.slice(0, at), ...row.filter((c) => m.includes(c.id)), ...rest.slice(at)];
      }) ?? clips
    );
  }
  const before = mainRow(clips);
  const moving = before.filter((c) => ids.includes(c.id) && !c.locked);
  if (!moving.length) return clips;
  const opening = openingOf(clips, moving[0], o);
  if (opening) {
    // Inside the opening the order can change; the opening and the workout don't mix.
    const rest = opening.filter((c) => !moving.includes(c));
    if (moving.some((c) => !opening.includes(c)) || index > rest.length) return clips;
    return relayOpening(clips, [...rest.slice(0, index), ...moving, ...rest.slice(index)], o.opening!);
  }
  if (o.opening) index = Math.max(index, before.filter((c) => c.start < o.opening! - 0.02).length);
  const others = before.filter((c) => !moving.includes(c));
  const at = Math.max(0, Math.min(others.length, index));
  const order = [...others.slice(0, at), ...moving, ...others.slice(at)];
  if (order.every((c, i) => c === before[i])) return clips;
  const firstChanged = order.findIndex((c, i) => c !== before[i]);
  return refitMain(clips, before, order, before[firstChanged].start, o);
}

/**
 * A main-row clip with its start edge moved to `t`, back at its own place. The first clip of the
 * reel can show more of its video too, though there is no time before it on the timeline.
 */
function cutStart(c: Clip, t: number, asset: Asset | undefined): Clip {
  const away = 1000;
  return { ...trimStart({ ...c, start: c.start + away }, t + away, asset), start: c.start };
}

/**
 * Move a main-row clip's start or end edge to `t` (`t` inside the clip cuts that part away; past
 * the edge shows more of the video). The clip keeps its place and everything after it moves up
 * (or along) onto the beats. In "Continue video" the next pieces of the same video play on from
 * the clip's new end, so a shorter end moves the cut rather than losing footage.
 */
export function trimAndRefit(clips: Clip[], id: string, edge: "start" | "end", t: number, o: RefitOptions): Clip[] {
  const split = aroundEnding(clips, [id], o, (b, _, opts) => trimAndRefit(b, id, edge, t, opts), (_, row) => {
    const c = row.find((x) => x.id === id);
    if (!c || c.locked || (edge === "start" ? t >= end(c) - MIN : t <= c.start + MIN)) return null;
    const asset = c.assetId ? o.assets[c.assetId] : undefined;
    return row.map((x) => (x.id !== id ? x : edge === "start" ? cutStart(c, t, asset) : trimEnd(c, t, asset)));
  });
  if (split) return split;
  const before = mainRow(clips);
  const c = before.find((x) => x.id === id);
  if (!c || c.locked) return clips;
  if (edge === "start" ? t >= end(c) - MIN : t <= c.start + MIN) return clips;
  const asset = c.assetId ? o.assets[c.assetId] : undefined;
  const cut = edge === "start" ? cutStart(c, t, asset) : trimEnd(c, t, asset);
  const opening = openingOf(clips, c, o);
  if (opening) return relayOpening(clips, opening.map((x) => (x.id === id ? cut : x)), o.opening!);
  // A trimmed start is footage cut away on purpose: that clip doesn't go back to where the one before it stopped.
  return refitMain(clips, before, before.map((x) => (x.id === id ? cut : x)), c.start, o, edge === "start" ? [id] : []);
}

/** Drag the start or end edge of a clip that is not on the main row: it stops at the clip next to it. */
function trimFree(clips: Clip[], c: Clip, edge: "start" | "end", t: number, asset: Asset | undefined): Clip[] {
  const room = trimRoom(clips, c);
  const cut = edge === "start" ? trimStart(c, Math.max(room.from, t), asset) : trimEnd(c, Math.min(room.to, t), asset);
  return normalizeTransitions(clips.map((x) => (x.id === c.id ? cut : x)));
}

const onMainRow = (c: Clip) => c.trackId === TRACK_IDS.main && c.type === "media";

/**
 * Move the start or end edge of these clips by `by` seconds each. Main-row clips are re-fitted
 * (see trimAndRefit), the others stop at their neighbours. `context` gives the beats for a clip
 * list: each clip is trimmed in the reel the ones before it left behind.
 */
export function trimClips(clips: Clip[], ids: string[], edge: "start" | "end", by: number, context: (clips: Clip[]) => RefitOptions): Clip[] {
  let out = clips;
  for (const { id } of sortByStart(clips.filter((c) => ids.includes(c.id) && !c.locked))) {
    const c = out.find((x) => x.id === id);
    if (!c) continue;
    const o = context(out);
    const t = (edge === "start" ? c.start : end(c)) + by;
    if (!onMainRow(c)) out = trimFree(out, c, edge, t, c.assetId ? o.assets[c.assetId] : undefined);
    // Past the shortest length the edge stops, instead of jumping back.
    else out = trimAndRefit(out, id, edge, edge === "start" ? Math.min(t, end(c) - MIN - 0.01) : Math.max(t, c.start + MIN + 0.01), { ...o, nearestFor: id });
  }
  return out;
}

/** Give each of these clips this length. Main-row clips are re-fitted; the others stop at their neighbours. */
export function setLengths(clips: Clip[], ids: string[], seconds: number, context: (clips: Clip[]) => RefitOptions): Clip[] {
  let out = clips;
  for (const { id } of sortByStart(clips.filter((c) => ids.includes(c.id) && !c.locked))) {
    const c = out.find((x) => x.id === id);
    if (!c) continue;
    if (onMainRow(c)) {
      out = trimClips(out, [id], "end", c.start + seconds - end(c), context);
      continue;
    }
    const asset = c.assetId ? context(out).assets[c.assetId] : undefined;
    const next = { ...c, duration: trimEnd(c, Math.min(trimRoom(out, c).to, c.start + seconds), asset).duration };
    next.keyframes = refitKeyframes(next, c.duration);
    out = out.map((x) => (x.id === id ? next : x));
  }
  return normalizeTransitions(out);
}

/* ------------------------------------------------------------------ */
/* Slow motion that makes the clip longer                              */
/* ------------------------------------------------------------------ */

/** "longer": later clips move along. "keepDrop": the clips before the drop give up the time. */
export type SlowLength = "longer" | "keepDrop";

/** The time at a (fractional) beat position: the reverse of beatPosition. */
function timeAt(beats: number[], pos: number): number {
  const n = beats.length;
  const i = Math.min(n - 2, Math.max(0, Math.floor(pos)));
  return beats[i] + (pos - i) * (beats[i + 1] - beats[i]);
}

/**
 * Half speed for these main-row clips, each made twice as long (counted in beats, so the cuts
 * stay on the beats), which shows the same piece of video as before, slower. The other clips keep
 * their number of beats. With "keepDrop" the clips between them and the drop get shorter (never
 * under a beat) so everything from the drop on stays where it was.
 */
export function slowAndStretch(clips: Clip[], ids: string[], mode: SlowLength, o: RefitOptions): { clips: Clip[]; stretched: string[] } | { error: string } {
  if (o.ending != null) {
    if (clips.some((c) => ids.includes(c.id) && c.start >= o.ending! - 0.02)) return { error: "Slow motion that makes a clip longer works on the challenge, not on the reaction" };
    let r: ReturnType<typeof slowAndStretch> = { error: "" };
    const out = aroundEnding(clips, ids, o, (b, i, opts) => {
      r = slowAndStretch(b, i, mode, opts);
      return "error" in r ? b : r.clips;
    }, () => null);
    const done = r as ReturnType<typeof slowAndStretch>;
    return "error" in done ? done : { clips: out!, stretched: done.stretched };
  }
  const before = mainRow(clips);
  const targets = before.filter((c) => ids.includes(c.id) && !c.locked && !c.stretched);
  if (!targets.length) return { error: before.some((c) => ids.includes(c.id) && c.stretched) ? "This clip is already longer" : "Select an unlocked video clip on the main row" };
  if (openingOf(clips, targets[0], o)) return { error: "Slow motion that makes a clip longer works on the workout, not on the opening" };
  const from = targets[0].start;
  const first = before.indexOf(targets[0]);
  const onBeats = o.beats.length > 1;
  const pos = (t: number) => (onBeats ? Math.round(beatPosition(o.beats, t) * 2) / 2 : t);
  const at = (p: number) => (onBeats ? timeAt(o.beats, p) : p);

  // Each clip's length in beats (seconds when the song has none).
  const length = new Map(before.map((c) => [c.id, pos(end(c)) - pos(c.start)]));
  let extra = 0;
  for (const c of targets) {
    const n = length.get(c.id)!;
    // A first clip that starts before the first beat gets whole beats more, so its cut stays on one.
    const add = onBeats && pos(c.start) < 0 ? Math.max(0.5, Math.round(n)) : n;
    length.set(c.id, n + add);
    extra += add;
  }

  if (mode === "keepDrop") {
    const k = o.drop == null ? -1 : before.findIndex((c) => c.start >= o.drop! - 0.25);
    if (k < 0 || targets.some((c) => before.indexOf(c) >= k)) return { error: "There is no drop after this clip: use Make it longer" };
    const give = before.slice(first, k).filter((c) => !targets.includes(c));
    if (give.some((c) => c.locked)) return { error: "A locked clip is in the way: unlock it first" };
    const least = onBeats ? 1 : 0.5;
    while (extra > 1e-6) {
      const longest = give.filter((c) => length.get(c.id)! > least).sort((a, b) => length.get(b.id)! - length.get(a.id)!)[0];
      if (!longest) return { error: "The clips before the drop are too short to give that time: use Make it longer" };
      const cut = Math.min(1, extra, length.get(longest.id)! - least);
      length.set(longest.id, length.get(longest.id)! - cut);
      extra -= cut;
    }
  } else if (before.slice(first).some((c) => c.locked)) {
    return { error: "A locked clip is in the way: unlock it first" };
  }

  const endOf = (c: Clip, start: number) => r3(at(pos(start) + length.get(c.id)!));
  // The stretched clips show the same footage (slower), so the next clips start where they did.
  let out = refitMain(clips, before, before, from, { ...o, endOf, continueVideo: false });
  const stretched = targets.map((c) => c.id);
  const oldEnd = end(before[before.length - 1]);
  const newEnd = Math.max(...mainRow(out).map(end));
  out = out.map((c) => {
    if (stretched.includes(c.id)) {
      const asset = c.assetId ? o.assets[c.assetId] : undefined;
      return { ...applySpeedEdit(c, "slowmo", asset?.duration), stretched: true };
    }
    // A layer over the whole reel (a colour grade, lights) grows with it.
    const whole = c.trackId !== TRACK_IDS.main && c.trackId !== TRACK_IDS.music && Math.abs(end(c) - oldEnd) < 0.05 && c.duration >= oldEnd * 0.8;
    return whole && newEnd > oldEnd ? { ...c, duration: r3(newEnd - c.start) } : c;
  });
  return { clips: out, stretched };
}
