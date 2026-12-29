/**
 * Pure timeline editing operations. Each takes the clip list and returns a new one,
 * which keeps undo/redo trivial and makes everything unit-testable.
 */
import { buildMotionKeyframes } from "./motion";
import { kfId, scaleKeyframes, sliceKeyframes, sourceTimeAt, sourceSpan, valueAt, withSpeedOf } from "./keyframes";
import { uid } from "./project";
import { Rng } from "./random";
import { TRANSITIONS } from "./transitions";
import type { AnimProp, Asset, BeatInstrument, Clip, KeyframeMap, TransitionSpec, TransitionType } from "./types";

export const MIN_CLIP = 0.1;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const end = (c: Clip) => c.start + c.duration;

export function sortByStart(list: Clip[]): Clip[] {
  return [...list].sort((a, b) => a.start - b.start);
}

export function trackClips(clips: Clip[], trackId: string): Clip[] {
  return sortByStart(clips.filter((c) => c.trackId === trackId));
}

/* ------------------------------------------------------------------ */
/* Snapping                                                            */
/* ------------------------------------------------------------------ */

export interface SnapOptions {
  beats: number[];
  clips: Clip[];
  playhead?: number;
  excludeIds?: Set<string>;
  useBeats: boolean;
  useClips: boolean;
}

export function snapPoints(o: SnapOptions): number[] {
  const pts: number[] = [0];
  if (o.useBeats) pts.push(...o.beats);
  if (o.useClips) {
    for (const c of o.clips) {
      if (o.excludeIds?.has(c.id)) continue;
      pts.push(c.start, end(c));
    }
  }
  if (o.playhead != null) pts.push(o.playhead);
  return pts.sort((a, b) => a - b);
}

/** Snap t to the closest point within `threshold` seconds. */
export function snap(t: number, points: number[], threshold: number): { t: number; snapped: number | null } {
  let best: number | null = null;
  let bd = threshold;
  for (const p of points) {
    const d = Math.abs(p - t);
    if (d <= bd) {
      bd = d;
      best = p;
    }
  }
  return best == null ? { t, snapped: null } : { t: best, snapped: best };
}

/* ------------------------------------------------------------------ */
/* Motion-aware duration changes                                       */
/* ------------------------------------------------------------------ */

/**
 * After a clip's duration changes, motion presets are rebuilt to span the new length;
 * hand-edited keyframes are scaled proportionally instead.
 */
export function refitKeyframes(clip: Clip, oldDuration: number, beatsLocal: number[] = []): KeyframeMap {
  if (clip.motion && clip.motion.preset !== "none") {
    const built = buildMotionKeyframes(clip.motion, { duration: clip.duration, beats: beatsLocal, seed: clip.id });
    return withSpeedOf(built, clip.keyframes, oldDuration > 0 ? clip.duration / oldDuration : 1);
  }
  if (oldDuration > 0 && Math.abs(oldDuration - clip.duration) > 1e-4) return scaleKeyframes(clip.keyframes, clip.duration / oldDuration);
  return clip.keyframes;
}

/* ------------------------------------------------------------------ */
/* Overwrite helper                                                    */
/* ------------------------------------------------------------------ */

/** Make room for [a, b) on a track by trimming / splitting / removing other clips (NLE overwrite). */
export function clearRange(clips: Clip[], trackId: string, a: number, b: number, keepId?: string): Clip[] {
  const out: Clip[] = [];
  for (const c of clips) {
    if (c.trackId !== trackId || c.id === keepId || end(c) <= a + 1e-6 || c.start >= b - 1e-6) {
      out.push(c);
      continue;
    }
    if (c.start >= a - 1e-6 && end(c) <= b + 1e-6) continue; // fully covered → removed
    if (c.start < a && end(c) > b) {
      // Split around the range.
      const [left, rest] = splitClip(c, a);
      const [, right] = splitClip(rest, b);
      out.push(left, right);
    } else if (c.start < a) {
      out.push(trimEnd(c, a));
    } else {
      out.push(trimStart(c, b));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Basic operations                                                    */
/* ------------------------------------------------------------------ */

export function moveClip(clips: Clip[], id: string, newStart: number, newTrackId?: string): Clip[] {
  const c = clips.find((x) => x.id === id);
  if (!c) return clips;
  const moved: Clip = { ...c, start: r3(Math.max(0, newStart)), trackId: newTrackId ?? c.trackId };
  const cleared = clearRange(
    clips.filter((x) => x.id !== id),
    moved.trackId,
    moved.start,
    end(moved),
  );
  return normalizeTransitions([...cleared, moved]);
}

/** Trim the start edge to `t` (content stays anchored in time). */
export function trimStart(c: Clip, t: number, asset?: Asset): Clip {
  let newStart = Math.min(t, end(c) - MIN_CLIP);
  let delta = newStart - c.start;
  // How fast the footage runs at the clip's start (a speed edit has its own curve).
  const rate = c.keyframes.speed?.length ? Math.max(0.05, valueAt(c, "speed", 0)) : c.speed;
  if (c.type === "media" || c.type === "audio") {
    // Cannot reveal source before 0.
    const minDelta = -c.sourceIn / Math.max(0.01, rate);
    if (delta < minDelta && (asset?.kind === "video" || c.type === "audio")) {
      delta = minDelta;
      newStart = c.start + delta;
    }
  }
  newStart = Math.max(0, newStart);
  delta = newStart - c.start;
  const shifted: KeyframeMap = {};
  for (const [p, list] of Object.entries(c.keyframes) as [AnimProp, NonNullable<KeyframeMap[AnimProp]>][]) {
    shifted[p] = list.map((k) => ({ ...k, t: r3(k.t - delta) }));
  }
  const next: Clip = {
    ...c,
    start: r3(newStart),
    duration: r3(c.duration - delta),
    // The picture now at the new start was already playing there, whatever the speed curve.
    sourceIn: r3(Math.max(0, delta > 0 ? sourceTimeAt(c, delta) : c.sourceIn + delta * rate)),
    keyframes: shifted,
  };
  // A motion preset spans the new length; the speed curve stays where it was in the footage.
  if (c.motion) next.keyframes = withSpeedOf(refitKeyframes(next, next.duration), shifted);
  return next;
}

/** Trim the end edge to `t`. */
export function trimEnd(c: Clip, t: number, asset?: Asset): Clip {
  let dur = Math.max(MIN_CLIP, t - c.start);
  if (asset?.kind === "video" && asset.duration) {
    // A speed edit (slow motion…) uses the video at its own rate, not the clip's plain speed.
    const rate = c.keyframes.speed?.length ? sourceSpan(c) / c.duration : c.speed;
    const maxDur = (asset.duration - c.sourceIn) / Math.max(0.01, rate);
    dur = Math.min(dur, Math.max(MIN_CLIP, maxDur));
  }
  if (c.type === "audio" && asset?.duration) dur = Math.min(dur, (asset.duration - c.sourceIn) / Math.max(0.01, c.speed));
  const next = { ...c, duration: r3(dur) };
  if (c.motion) next.keyframes = refitKeyframes(next, c.duration);
  return next;
}

/**
 * How far a photo, video or sound may be stretched on its row before it would lie over the clip
 * next to it. Clips that already overlap it don't count.
 */
export function trimRoom(clips: Clip[], c: Clip): { from: number; to: number } {
  let from = 0;
  let to = Infinity;
  if (c.type !== "media" && c.type !== "audio") return { from, to };
  for (const x of clips) {
    if (x.id === c.id || x.trackId !== c.trackId) continue;
    if (end(x) <= c.start + 1e-3) from = Math.max(from, end(x));
    else if (x.start >= end(c) - 1e-3) to = Math.min(to, x.start);
  }
  return { from, to };
}

export function splitClip(c: Clip, t: number): [Clip, Clip] {
  const at = Math.min(Math.max(t, c.start + MIN_CLIP / 2), end(c) - MIN_CLIP / 2);
  const local = at - c.start;
  const left: Clip = {
    ...c,
    duration: r3(local),
    keyframes: sliceKeyframes(c.keyframes, 0, local, c),
    motion: c.motion ? { ...c.motion } : null,
  };
  const right: Clip = {
    ...c,
    id: uid("clip"),
    start: r3(at),
    duration: r3(c.duration - local),
    sourceIn: r3(sourceTimeAt(c, local)),
    keyframes: sliceKeyframes(c.keyframes, local, c.duration, c),
    transitionIn: null,
    motion: c.motion ? { ...c.motion } : null,
    effects: c.effects.map((e) => ({ ...e, id: uid("fx") })),
    fadeIn: 0,
  };
  left.fadeOut = 0;
  // Once split, the halves keep their sliced keyframes (no longer a pure preset).
  left.motion = null;
  right.motion = null;
  return [left, right];
}

export function splitAt(clips: Clip[], ids: string[], t: number): Clip[] {
  const out: Clip[] = [];
  for (const c of clips) {
    if (ids.includes(c.id) && t > c.start + MIN_CLIP / 2 && t < end(c) - MIN_CLIP / 2) out.push(...splitClip(c, t));
    else out.push(c);
  }
  return out;
}

/** Duplicate clips right after themselves, rippling later clips on the same track. */
export function duplicateClips(clips: Clip[], ids: string[]): { clips: Clip[]; newIds: string[] } {
  let out = clips.slice();
  const newIds: string[] = [];
  for (const id of ids) {
    const c = out.find((x) => x.id === id);
    if (!c) continue;
    const copy: Clip = {
      ...structuredClone(c),
      id: uid("clip"),
      start: r3(end(c)),
      transitionIn: null,
      locked: false,
    };
    for (const list of Object.values(copy.keyframes)) for (const k of list ?? []) k.id = kfId();
    out = out.map((x) => (x.trackId === c.trackId && x.start >= end(c) - 1e-6 && x.id !== c.id ? { ...x, start: r3(x.start + c.duration) } : x));
    out.push(copy);
    newIds.push(copy.id);
  }
  return { clips: normalizeTransitions(out), newIds };
}

export type DeleteMode = "gap" | "ripple" | "extend";

/**
 * Delete clips.
 *  - gap: leave empty space
 *  - ripple: pull later clips on the track left
 *  - extend: grow the previous clip to fill the hole (keeps later cuts on their beats)
 */
export function deleteClips(clips: Clip[], ids: string[], mode: DeleteMode = "gap"): Clip[] {
  let out = clips.slice();
  const targets = sortByStart(out.filter((c) => ids.includes(c.id))).reverse();
  for (const c of targets) {
    out = out.filter((x) => x.id !== c.id);
    if (mode === "ripple") {
      out = out.map((x) => (x.trackId === c.trackId && x.start >= end(c) - 1e-6 ? { ...x, start: r3(x.start - c.duration) } : x));
    } else if (mode === "extend") {
      const prev = trackClips(out, c.trackId).filter((x) => end(x) <= c.start + 0.01).pop();
      if (prev && Math.abs(end(prev) - c.start) < 0.05 && !prev.locked) {
        const grown = { ...prev, duration: r3(end(c) - prev.start) };
        grown.keyframes = refitKeyframes(grown, prev.duration);
        out = out.map((x) => (x.id === prev.id ? grown : x));
      } else {
        const next = trackClips(out, c.trackId).find((x) => x.start >= end(c) - 0.01);
        if (next && Math.abs(next.start - end(c)) < 0.05 && !next.locked) {
          const grown = { ...next, start: c.start, duration: r3(end(next) - c.start), transitionIn: c.transitionIn ?? next.transitionIn };
          grown.keyframes = refitKeyframes(grown, next.duration);
          out = out.map((x) => (x.id === next.id ? grown : x));
        }
      }
    }
  }
  return normalizeTransitions(out);
}

/**
 * Swap the content of two clips while keeping their time slots (and therefore beat sync).
 * This is how "rearrange" works on a beat-synced main track.
 */
export function swapContent(clips: Clip[], idA: string, idB: string): Clip[] {
  const a = clips.find((c) => c.id === idA);
  const b = clips.find((c) => c.id === idB);
  if (!a || !b || a.id === b.id) return clips;
  const content = (c: Clip) => ({
    assetId: c.assetId,
    sourceIn: c.sourceIn,
    speed: c.speed,
    fit: c.fit,
    motion: c.motion,
    keyframes: c.keyframes,
    effects: c.effects,
    color: c.color,
    look: c.look,
    label: c.label,
    volume: c.volume,
    transform: c.transform,
  });
  const ca = content(a);
  const cb = content(b);
  const apply = (target: Clip, src: ReturnType<typeof content>, srcDur: number): Clip => {
    const next: Clip = { ...target, ...src };
    next.keyframes = next.motion ? refitKeyframes(next, srcDur) : scaleKeyframes(src.keyframes, target.duration / Math.max(0.01, srcDur));
    return next;
  };
  return clips.map((c) => (c.id === a.id ? apply(a, cb, b.duration) : c.id === b.id ? apply(b, ca, a.duration) : c));
}

/** Replace the media of a clip (drop from library onto a clip). */
export function replaceMedia(clips: Clip[], id: string, asset: Asset): Clip[] {
  return clips.map((c) => {
    if (c.id !== id) return c;
    const next: Clip = { ...c, assetId: asset.id, label: asset.name, sourceIn: 0, crop: null };
    if (asset.kind === "video" && asset.duration) {
      const need = c.duration * c.speed;
      next.sourceIn = need < asset.duration ? r3(Math.min(asset.duration * 0.2, asset.duration - need)) : 0;
    }
    return next;
  });
}

/* ------------------------------------------------------------------ */
/* Transitions                                                         */
/* ------------------------------------------------------------------ */

/** Keep transitions valid after edits: within clip lengths and not overlapping each other. */
export function normalizeTransitions(clips: Clip[]): Clip[] {
  const byTrack = new Map<string, Clip[]>();
  for (const c of clips) {
    if (c.type !== "media") continue;
    if (!byTrack.has(c.trackId)) byTrack.set(c.trackId, []);
    byTrack.get(c.trackId)!.push(c);
  }
  const fixed = new Map<string, Clip>();
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start);
    let prevHalfIn = 0;
    list.forEach((c, i) => {
      const tr = c.transitionIn;
      if (!tr || tr.type === "cut") {
        prevHalfIn = 0;
        if (tr) fixed.set(c.id, { ...c, transitionIn: null });
        return;
      }
      const prev = list[i - 1];
      const adjacent = prev && Math.abs(end(prev) - c.start) < 0.05;
      let maxHalf = c.duration * 0.45;
      if (adjacent) maxHalf = Math.min(maxHalf, prev.duration - prevHalfIn - 0.02);
      const half = Math.min(tr.duration / 2, maxHalf);
      if (half < 0.03) {
        fixed.set(c.id, { ...c, transitionIn: null });
        prevHalfIn = 0;
      } else {
        if (Math.abs(half * 2 - tr.duration) > 1e-3) fixed.set(c.id, { ...c, transitionIn: { ...tr, duration: r3(half * 2) } });
        prevHalfIn = half;
      }
    });
  }
  return fixed.size ? clips.map((c) => fixed.get(c.id) ?? c) : clips;
}

export function setTransition(clips: Clip[], ids: string[], spec: TransitionSpec | null): Clip[] {
  return normalizeTransitions(clips.map((c) => (ids.includes(c.id) && c.type === "media" ? { ...c, transitionIn: spec ? { ...spec } : null } : c)));
}

export function randomizeTransitions(clips: Clip[], ids: string[], seed: string, pool?: TransitionType[]): Clip[] {
  const rng = new Rng(`${seed}::randtr`);
  const choices = pool?.length ? pool : (Object.keys(TRANSITIONS) as TransitionType[]).filter((t) => t !== "cut");
  let prev: TransitionType | null = null;
  const updated = clips.map((c) => {
    if (!ids.includes(c.id) || c.type !== "media") return c;
    const opts = choices.filter((t) => t !== prev);
    const type = rng.pick(opts.length ? opts : choices);
    prev = type;
    const info = TRANSITIONS[type];
    return { ...c, transitionIn: { type, duration: r3(Math.max(0.2, info.beats * 0.5)), easing: info.easing, intensity: 1 } };
  });
  return normalizeTransitions(updated);
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export function timelineEnd(clips: Clip[]): number {
  return clips.reduce((m, c) => Math.max(m, end(c)), 0);
}

/** Beat times (timeline) that fall inside a clip, relative to the clip start. */
export function localBeats(beats: number[], clip: Clip): number[] {
  return beats.filter((b) => b > clip.start && b < end(clip)).map((b) => r3(b - clip.start));
}

export interface TimelineBeat {
  id: string;
  t: number;
  strength: number;
  downbeat: boolean;
  locked: boolean;
  manual: boolean;
  /** On a bass hit. */
  bass?: boolean;
  inst?: BeatInstrument;
  level?: number;
  db?: number;
}

type SongProject = { clips: Clip[]; audioAssetId: string | null; generation: { songStart: number } | null };

/**
 * Where the song sits on the timeline: one entry per music clip of the song, in order (several
 * when it was split or used again). Timeline time = song time + offset, inside [lo, hi].
 */
export function songPlacements(project: SongProject): { offset: number; lo: number; hi: number }[] {
  const music = project.clips.filter((c) => c.type === "audio" && c.assetId === project.audioAssetId).sort((a, b) => a.start - b.start);
  if (!music.length) return [{ offset: -(project.generation?.songStart ?? 0), lo: -Infinity, hi: Infinity }];
  return music.map((m) => ({ offset: m.start - m.sourceIn, lo: m.start, hi: m.start + m.duration }));
}

/** The song's own beat for a timeline beat id (a song used again on the music row gives its beats ids like "id@1"). */
export const baseBeatId = (id: string) => id.replace(/@\d+$/, "");

/** The song time playing at timeline time `t` (through the music clip there, else the nearest one before). */
export function songTimeAt(project: SongProject, t: number): number {
  const ps = songPlacements(project);
  const p = ps.find((x) => t >= x.lo - 1e-3 && t <= x.hi + 1e-3) ?? [...ps].reverse().find((x) => x.lo <= t) ?? ps[0];
  return r3(t - p.offset);
}

/** Beat markers mapped from song time onto the timeline (through each music clip of the song). */
export function timelineBeats(project: {
  beats: { id: string; time: number; strength: number; downbeat: boolean; locked: boolean; manual: boolean; bass?: boolean; inst?: BeatInstrument; level?: number; db?: number }[];
  clips: Clip[];
  audioAssetId: string | null;
  generation: { songStart: number } | null;
}): TimelineBeat[] {
  const out: TimelineBeat[] = [];
  songPlacements(project).forEach(({ offset, lo, hi }, k) => {
    for (const b of project.beats) {
      const t = r3(b.time + offset);
      if (t < 0 || t < lo - 1e-3 || t > hi + 1e-3) continue;
      // Where one music clip meets the next, its last beat and the next one's first are one beat.
      if (out.length && Math.abs(out[out.length - 1].t - t) < 0.03) continue;
      out.push({
        // A second music clip of the song gives its beats their own ids ("id@1"); editing one edits the song's own beat.
        id: k ? `${b.id}@${k}` : b.id,
        t,
        strength: b.strength,
        downbeat: b.downbeat,
        locked: b.locked,
        manual: b.manual,
        ...(b.bass ? { bass: true } : {}),
        ...(b.inst ? { inst: b.inst } : {}),
        ...(b.level != null ? { level: b.level } : {}),
        ...(b.db != null ? { db: b.db } : {}),
      });
    }
  });
  return out.sort((a, b) => a.t - b.t);
}
