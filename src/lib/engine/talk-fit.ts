/**
 * "AI Talk" reels follow their sound: cut a part out of the talk (by trimming, cropping or deleting,
 * on the sound or on the picture) and that time goes from the whole reel, so the picture, the ball
 * and the words stay matched to the voices and no silent hole is left.
 *
 * Also here: which parts of each recording are used (`keep`), so making the reel again from the
 * setup keeps what was cut on the timeline. Pure.
 */
import { TRACK_IDS } from "./project";
import { MIN_CLIP, normalizeTransitions, refitKeyframes, splitClip, trimRoom } from "./timeline-ops";
import type { AiTalkSetup, AiTalkVoice, Asset, Clip, Project } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const end = (c: Clip) => c.start + c.duration;
const srcEnd = (c: Clip) => c.sourceIn + c.duration * c.speed;
/** Closer than this counts as the same moment. */
const NEAR = 0.06;
const EPS = 0.02;

export type Range = [number, number];

/** The union of some ranges, in order. */
export function union(list: Range[], join = EPS): Range[] {
  const out: Range[] = [];
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + join) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** What is left of `list` without `gone` (both as union gives them). */
export function without(list: Range[], gone: Range[]): Range[] {
  let out = list;
  for (const [a, b] of gone) out = out.flatMap(([x, y]): Range[] => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]]));
  return out.filter(([a, b]) => b - a > EPS);
}

/* ------------------------------------------------------------------ */
/* The sound of the talk                                               */
/* ------------------------------------------------------------------ */

type TalkProject = Pick<Project, "clips"> & { talk?: AiTalkSetup | null };

/** The files whose sound the ball follows: those of the setup, and those of the ball on the timeline. */
export function talkIds(p: TalkProject): Set<string> {
  return new Set([p.talk?.voices, ...p.clips.map((c) => c.fx?.talk?.voices)].flatMap((l) => (l ?? []).map((v) => v.assetId)));
}

const isSound = (c: Clip, ids: Set<string>) => c.type === "audio" && !!c.assetId && ids.has(c.assetId);
/** The recordings on the timeline, in playing order. */
export const talkClips = (clips: Clip[], ids: Set<string>): Clip[] => clips.filter((c) => isSound(c, ids)).sort((a, b) => a.start - b.start);
const heard = (clips: Clip[], ids: Set<string>): Range[] => union(talkClips(clips, ids).map((c) => [c.start, end(c)]));
const soundEnd = (clips: Clip[], ids: Set<string>) => heard(clips, ids).pop()?.[1] ?? 0;

/** The picture, the ball and the title: made by the template, as long as the talk. */
const frame = (c: Clip) => c.type !== "audio" && (c.fx?.kind === "aiTalk" || !!c.gen?.seed.startsWith("aitalk"));
const picture = (c: Clip) => c.type === "media" && c.trackId === TRACK_IDS.main;

/* ------------------------------------------------------------------ */
/* Taking time out, putting time in                                    */
/* ------------------------------------------------------------------ */

const resized = (c: Clip, start: number, duration: number): Clip => {
  const next = { ...c, start: r3(start), duration: r3(duration) };
  if (Math.abs(duration - c.duration) > 1e-4) next.keyframes = refitKeyframes(next, c.duration);
  return next;
};

/** A caption that lost some of its time loses the words said then. */
function fewerWords(c: Clip, start: number, at: (t: number) => number): Clip {
  const words = c.text?.words;
  if (!c.text || !words) return c;
  const spoken = words.map((w) => ({ s: r3(at(c.start + w.s) - start), e: r3(at(c.start + w.e) - start), was: w.e - w.s }));
  const stays = spoken.map((w) => w.e - w.s > w.was * 0.4);
  const content = c.text.content.split(/\s+/).filter(Boolean);
  // Words and text that don't belong together one by one: only the times are kept right.
  if (content.length !== words.length || !stays.some(Boolean)) return { ...c, text: { ...c.text, words: spoken.map(({ s, e }) => ({ s, e })) } };
  return { ...c, text: { ...c.text, content: content.filter((_, i) => stays[i]).join(" "), words: spoken.filter((_, i) => stays[i]).map(({ s, e }) => ({ s, e })) } };
}

/** Take these moments out of the whole reel; everything after them moves up. */
export function cutTime(clips: Clip[], gone: Range[], ids: Set<string>): Clip[] {
  const cuts = union(gone, 0).filter(([a, b]) => b - a > 1e-3);
  if (!cuts.length) return clips;
  const at = (t: number) => t - cuts.reduce((s, [a, b]) => s + Math.max(0, Math.min(t, b) - a), 0);
  const out: Clip[] = [];
  for (const c of clips) {
    if (!cuts.some(([a, b]) => a < end(c) - 1e-3 && b > c.start + 1e-3)) {
      out.push(cuts[0][0] < end(c) ? { ...c, start: r3(at(c.start)) } : c);
      continue;
    }
    // What plays (the talk, videos) is really cut, so it goes on with what comes after the hole.
    if (isSound(c, ids) || (c.type === "media" && !frame(c))) {
      without([[c.start, end(c)]], cuts).forEach(([a, b], i) => {
        if (b - a < MIN_CLIP) return;
        let piece = c;
        if (a > c.start + 1e-3) piece = splitClip(piece, a)[1];
        if (b < end(c) - 1e-3) piece = splitClip(piece, b)[0];
        out.push({ ...piece, id: i ? piece.id : c.id, start: r3(at(a)) });
      });
      continue;
    }
    const start = at(c.start);
    const long = at(end(c)) - start;
    if (long >= MIN_CLIP) out.push(resized(fewerWords(c, start, at), start, long));
  }
  return normalizeTransitions(out);
}

/** Let more of a recording be heard at its start or end; the rest of the reel makes room. */
function grow(clips: Clip[], c: Clip, edge: "start" | "end", by: number, ids: Set<string>, assets: Record<string, Asset | undefined>): Clip[] {
  if (by < 1e-3) return clips;
  const t = edge === "start" ? c.start : end(c);
  return clips.map((x) => {
    if (x.id === c.id) return edge === "start" ? { ...x, sourceIn: r3(x.sourceIn - by * x.speed), duration: r3(x.duration + by) } : { ...x, duration: r3(x.duration + by) };
    // The other AI's recording of the same talk opens up along with it.
    if (isSound(x, ids) && x.trackId !== c.trackId && Math.abs((edge === "start" ? x.start : end(x)) - t) < NEAR) {
      const room = edge === "start" ? x.sourceIn : (assets[x.assetId!]?.duration ?? srcEnd(x)) - srcEnd(x);
      const g = Math.max(0, Math.min(by, room / x.speed));
      return edge === "start" ? { ...x, start: r3(x.start + by - g), sourceIn: r3(x.sourceIn - g * x.speed), duration: r3(x.duration + g) } : { ...x, duration: r3(x.duration + g) };
    }
    const spans = frame(x)
      ? edge === "start" ? x.start <= t + NEAR && end(x) > t + NEAR : x.start < t - NEAR && end(x) >= t - NEAR
      : x.start < t - NEAR && end(x) > t + NEAR;
    if (spans) return x.type === "audio" || (x.type === "media" && !frame(x)) ? x : resized(x, x.start, x.duration + by);
    return x.start >= t - NEAR ? { ...x, start: r3(x.start + by) } : x;
  });
}

/** The picture, the ball and the title ended with the talk: they still do. */
function pinEnds(before: Clip[], after: Clip[], ids: Set<string>): Clip[] {
  const was = soundEnd(before, ids);
  const now = soundEnd(after, ids);
  if (!was || !now || Math.abs(was - now) < 1e-3) return after;
  const old = new Map(before.map((c) => [c.id, c]));
  return after.map((c) => {
    const p = old.get(c.id);
    if (!p || !frame(c) || Math.abs(end(p) - was) > NEAR || now - c.start < MIN_CLIP) return c;
    return Math.abs(end(c) - now) < 1e-3 ? c : resized(c, c.start, now - c.start);
  });
}

/** The picture goes on to the end of the talk. */
function fillPicture(clips: Clip[], ids: Set<string>): Clip[] {
  const last = clips.filter(picture).sort((a, b) => end(b) - end(a))[0];
  const to = soundEnd(clips, ids);
  return !last || !frame(last) || end(last) >= to - 1e-3 ? clips : clips.map((c) => (c === last ? resized(c, c.start, to - c.start) : c));
}

export interface TalkEdit {
  /** "ends": only the lengths follow (a clip is being dragged, moved or copied). "cut": what was cut goes from the whole reel. */
  how: "ends" | "cut";
  /** The clips that were edited, and at which edge (missing: deleted). */
  of?: string[];
  edge?: "start" | "end";
}

/** After an edit of an "AI Talk" reel: everything follows the sound. */
export function followTalk(before: Clip[], after: Clip[], ids: Set<string>, edit: TalkEdit): Clip[] {
  if (edit.how === "ends") return pinEnds(before, after, ids);
  const next = new Map(after.map((c) => [c.id, c]));
  // The picture was cut: the same moments go from the talk.
  const cut = before.filter((c) => picture(c) && edit.of?.includes(c.id));
  const seen = cut.filter(frame).flatMap((c): Range[] => {
    const n = next.get(c.id);
    if (!n) return [[c.start, end(c)]];
    const by = c.duration - n.duration;
    return by > EPS ? [edit.edge === "start" ? [c.start, c.start + by] : [end(c) - by, end(c)]] : [];
  });
  if (seen.length) {
    const rest = before.filter((c) => next.has(c.id) || picture(c));
    // Deleting the only picture doesn't delete the talk.
    if (without(heard(rest, ids), union(seen, 0)).length) return cutTime(rest, seen, ids);
  }
  // The user's own photo or video over the picture: only that row changes, the talk goes on.
  if (cut.length) return fillPicture([...before.filter((c) => !picture(c) && next.has(c.id)), ...after.filter(picture)], ids);
  // The talk was cut (what the other recording still says there stays).
  const left = heard(after, ids);
  if (!left.length) return after;
  return pinEnds(before, cutTime(after, without(heard(before, ids), left), ids), ids);
}

/** Close every silent hole in front of and between the recordings, and end the reel with the talk. */
export function tightenTalk(clips: Clip[], ids: Set<string>): Clip[] {
  const sound = heard(clips, ids);
  if (!sound.length) return clips;
  const seen = Math.max(0, ...clips.filter(picture).map(end));
  const out = cutTime(clips, without([[0, sound[sound.length - 1][1]]], sound), ids);
  const last = soundEnd(out, ids);
  const old = new Map(clips.map((c) => [c.id, c]));
  return out.map((c) => {
    if (!frame(c) || last - c.start < MIN_CLIP) return c;
    const late = end(c) > last + 1e-3 || c.fx?.kind === "aiTalk" || Math.abs(end(old.get(c.id) ?? c) - seen) < NEAR;
    return late && Math.abs(end(c) - last) > 1e-3 ? resized(c, c.start, last - c.start) : c;
  });
}

/**
 * Use the seconds [from, to] of a sound's file. In an "AI Talk" reel (`ids`: its recordings) the
 * rest of the reel follows; elsewhere the clip keeps its place and stops at the next one.
 */
export function cropSound(clips: Clip[], id: string, from: number, to: number, assets: Record<string, Asset | undefined>, ids: Set<string>): Clip[] {
  const c = clips.find((x) => x.id === id);
  if (!c || c.type !== "audio" || c.locked) return clips;
  const long = (c.assetId && assets[c.assetId]?.duration) || Math.max(to, srcEnd(c));
  const a = Math.max(0, Math.min(from, long - MIN_CLIP));
  const b = Math.min(long, Math.max(to, a + MIN_CLIP));
  if (!isSound(c, ids)) {
    const room = trimRoom(clips, c).to - c.start;
    return clips.map((x) => (x.id === id ? { ...x, sourceIn: r3(a), duration: r3(Math.min((b - a) / c.speed, room)) } : x));
  }
  let out = grow(clips, c, "start", Math.max(0, c.sourceIn - a) / c.speed, ids, assets);
  out = grow(out, out.find((x) => x.id === id)!, "end", Math.max(0, b - srcEnd(c)) / c.speed, ids, assets);
  const wide = out.find((x) => x.id === id)!;
  const cuts: Range[] = [[wide.start, wide.start + (a - wide.sourceIn) / c.speed], [end(wide) - (srcEnd(wide) - b) / c.speed, end(wide)]];
  return pinEnds(out, cutTime(out, cuts, ids), ids);
}

/* ------------------------------------------------------------------ */
/* The setup remembers it                                              */
/* ------------------------------------------------------------------ */

/** The parts of a recording that are used, in its own seconds. */
export function keptParts(v: Pick<AiTalkVoice, "keep">, long: number): Range[] {
  const list = union((v.keep ?? []).map(([a, b]): Range => [Math.max(0, a), Math.min(long, b)])).filter(([a, b]) => b - a >= MIN_CLIP);
  return list.length ? list : [[0, long]];
}

/** The first and last moment used are now `from` and `to`; what was cut out in between stays out. */
export function cropKept(keep: Range[], from: number, to: number): Range[] {
  const first = keep[0][0];
  const last = keep[keep.length - 1][1];
  const list = keep.map(([a, b]): Range => [a === first ? Math.min(a, from) : a, b === last ? Math.max(b, to) : b]);
  const out = list.map(([a, b]): Range => [r3(Math.max(a, from)), r3(Math.min(b, to))]).filter(([a, b]) => b - a >= MIN_CLIP);
  return out.length ? out : [[r3(from), r3(to)]];
}

/** Which recordings are used, in what order and which parts: when this is unchanged, the sound on the timeline is still right. */
export const soundPlan = (t: AiTalkSetup): string => JSON.stringify([t.together, t.voices.map((v) => [v.assetId, v.keep ?? 0])]);

/** After any edit of the timeline: the setup knows which parts of the recordings are used, and the ball knows its picture. */
export function syncTalk(p: Project): Project {
  const talk = p.talk;
  if (!talk || !p.clips.length) return p;
  const sound = talkClips(p.clips, new Set(talk.voices.map((v) => v.assetId)));
  let clips = p.clips;
  if (talk.picture && clips.some((c) => c.fx?.talk && c.fx.talk.picture === undefined))
    clips = clips.map((c) => (c.fx?.talk && c.fx.talk.picture === undefined ? { ...c, fx: { ...c.fx, talk: { ...c.fx.talk, picture: talk.picture! } } } : c));
  if (!sound.length) return clips === p.clips ? p : { ...p, clips };
  const voices = talk.voices.map((v) => {
    const keep = union(sound.filter((c) => c.assetId === v.assetId).map((c): Range => [c.sourceIn, srcEnd(c)]), 0.03).map(([a, b]): Range => [r3(a), r3(b)]);
    return !keep.length || JSON.stringify(keep) === JSON.stringify(v.keep) ? v : { ...v, keep };
  });
  const laid = soundPlan({ ...talk, voices });
  if (laid === talk.laid && clips === p.clips && voices.every((v, i) => v === talk.voices[i])) return p;
  return { ...p, clips, talk: { ...talk, voices, laid } };
}
