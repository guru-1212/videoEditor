/**
 * "Challenge" reels: an "Ask ChatGPT" reel (see ask.ts) where ChatGPT gives one challenge and the
 * reel shows it being done: hook → the dare (voices only) → the challenge as a card → doing it on
 * the beats, with the reps or the time counted → the last reps uncut, the song low → passed or
 * failed, the song back → ChatGPT's answer to it.
 *
 * The challenge is one long video. It is given to the generator as several short ones, taken from
 * all over it in order, with the close-ups in between; the last piece is the end of the challenge
 * in one go. Pure.
 */
import { goalOf } from "./challenge-text";
import { validCut } from "./cuts";
import { sourceTimeAt } from "./keyframes";
import { TRACK_IDS } from "./project";
import type { Asset, BeatMarker, ChallengeSetup, Clip, MediaCut, MediaItem } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Seconds of the challenge before its last reps, one piece of it, and the pieces at most. */
const BODY_SECONDS = 12;
const PIECE = 2;
const MOST = 7;
/** A close-up's suggested cut. */
export const CLOSEUP_SECONDS = 2;
export const FINISH_SECONDS = 6;
const LONGEST_FINISH = 10;
const RESULT_SECONDS = 2.4;
/** The song under the last reps, so the effort is heard. */
export const FINISH_SONG = 0.28;

export function newChallenge(): ChallengeSetup {
  return { workout: "", hookText: "", title: "", target: "", time: "", pass: "", fail: "", result: "pass", count: "reps", taps: [] };
}

/** The video of the whole challenge: the first one. The others are close-ups. */
export function challengeVideo(media: MediaItem[], assets: Record<string, Asset>): { m: MediaItem; asset: Asset; cut: MediaCut } | null {
  for (const m of media) {
    const asset = assets[m.assetId];
    if (asset?.kind !== "video" || asset.status !== "ready" || !(asset.duration ?? 0)) continue;
    return { m, asset, cut: validCut(m.cut, asset) ?? { in: 0, out: asset.duration! } };
  }
  return null;
}

/** The end of the challenge in the video's seconds: played uncut from `from`, decided at `result`, over at `to`. */
export function finishOf(ch: ChallengeSetup, cut: MediaCut): { from: number; result: number; to: number } {
  const long = cut.out - cut.in;
  const taps = ch.count === "reps" ? ch.taps.filter((t) => t > cut.in && t < cut.out) : [];
  const last = taps.length ? Math.max(...taps) : null;
  // Right after the last rep; not counted: two seconds before the end.
  const result = last != null ? Math.min(last + 0.5, cut.out - Math.min(0.8, long * 0.2)) : cut.out - Math.min(2, long * 0.3);
  const from = ch.finish != null ? clamp(ch.finish, cut.in, result - Math.min(1, (result - cut.in) / 2)) : Math.max(cut.in, result - FINISH_SECONDS);
  return { from: r3(Math.max(from, result - LONGEST_FINISH)), result: r3(result), to: r3(Math.min(cut.out, result + RESULT_SECONDS)) };
}

export interface ChallengePlan {
  /** The reel's media as the generator gets it: pieces, each like a video of its own. */
  media: MediaItem[];
  assets: Record<string, Asset>;
  main: Asset;
  cut: MediaCut;
  finish: ReturnType<typeof finishOf>;
}

/** A piece's id is its video's id, "#" and a number. */
export const realId = (id: string) => id.replace(/#\d+$/, "");

/** `room`: seconds of song there are. */
export function planChallenge(ch: ChallengeSetup, media: MediaItem[], assets: Record<string, Asset>, room = Infinity): ChallengePlan | null {
  const found = challengeVideo(media, assets);
  if (!found) return null;
  const { m, asset, cut } = found;
  const finish = finishOf(ch, cut);
  const closeups = media.filter((x) => x !== m && assets[x.assetId]?.status === "ready" && assets[x.assetId].kind !== "audio");
  const longOf = (x: MediaItem) => {
    const c = validCut(x.cut, assets[x.assetId]);
    return assets[x.assetId].kind === "video" ? (c ? c.out - c.in : (assets[x.assetId].duration ?? CLOSEUP_SECONDS)) : CLOSEUP_SECONDS;
  };
  const free = Math.max(0, room - (finish.to - finish.from) - 0.5);
  while (closeups.length && closeups.reduce((s, x) => s + longOf(x), 0) > free * 0.6) closeups.pop();
  const close = closeups.reduce((s, x) => s + longOf(x), 0);

  const body = finish.from - cut.in;
  const want = Math.min(BODY_SECONDS - Math.min(close, BODY_SECONDS / 2), free - close);
  const n = body < 0.8 ? 0 : clamp(Math.round(want / PIECE), want < 1 ? 0 : 1, Math.min(MOST, Math.max(1, Math.floor(body / 1.2))));
  const out: MediaItem[] = [];
  const more: Record<string, Asset> = {};
  const piece = (x: MediaItem, a: number, b: number) => {
    const id = `${x.assetId}#${out.length}`;
    more[id] = { ...assets[x.assetId], id };
    out.push({ ...x, assetId: id, cut: { in: r3(a), out: r3(b) } });
  };
  // The pieces are spread over the whole challenge, so the counter runs on from cut to cut.
  let next = 0;
  for (let i = 0; i < n; i++) {
    const share = body / n;
    const from = cut.in + i * share;
    piece(m, from, from + Math.min(share, PIECE));
    while (next < closeups.length && (next + 1) / (closeups.length + 1) <= (i + 1) / n + 1e-6) out.push(closeups[next++]);
  }
  out.push(...closeups.slice(next));
  piece(m, finish.from, finish.to);
  // "Only the selected media" of a normal reel doesn't count here: every piece belongs.
  return { media: out.map((x) => ({ ...x, selected: false })), assets: { ...assets, ...more }, main: asset, cut, finish };
}

/** Timeline time of a moment of the clip's video (speed edits included). */
export function timeInClip(c: Clip, source: number): number {
  if (!c.keyframes.speed?.length) return c.start + (source - c.sourceIn) / Math.max(0.01, c.speed);
  let lo = 0;
  let hi = c.duration;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (sourceTimeAt(c, mid) < source) lo = mid;
    else hi = mid;
  }
  return c.start + (lo + hi) / 2;
}

/** Where the last piece turns into the result: on a beat at or right after the last rep. */
export function resultTime(last: Clip, result: number, beats: number[]): number {
  const end = last.start + last.duration;
  const latest = end - Math.min(0.9, last.duration * 0.3);
  const earliest = last.start + Math.min(0.5, last.duration * 0.3);
  const want = timeInClip(last, result);
  const at = clamp(want, earliest, latest);
  const after = beats.find((t) => t >= at - 0.08 && t <= Math.min(latest, at + 0.6));
  // No room for it after the last rep: it comes a little early as it is, so then on the beat before.
  const before = want > latest ? beats.filter((t) => t >= earliest && t < at && t > at - 0.6).pop() : undefined;
  return r3(after ?? before ?? at);
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** What the counter says and from when to when: the reps tapped so far, or the time since the start. */
export function counterParts(ch: ChallengeSetup, main: Clip[], assetId: string, cut: MediaCut): { start: number; end: number; text: string }[] {
  if (ch.count === "none") return [];
  const goal = goalOf(ch.target);
  const total = goal.count === ch.count && goal.n > 0 ? goal.n : 0;
  const taps = ch.taps.filter((t) => t >= cut.in - 0.01 && t <= cut.out + 0.01).sort((a, b) => a - b);
  if (ch.count === "reps" && !taps.length) return [];
  const label = (k: number) => (ch.count === "reps" ? (total ? `${k}/${total}` : `${k}`) : total ? `${clock(Math.min(k, total))} / ${clock(total)}` : clock(k));
  const steps: { t: number; k: number }[] = [];
  for (const c of main) {
    if (c.assetId !== assetId) continue; // a close-up: the number stays
    const a = c.sourceIn;
    const b = sourceTimeAt(c, c.duration);
    if (ch.count === "reps") {
      steps.push({ t: c.start, k: taps.filter((t) => t <= a + 0.05).length });
      taps.forEach((t, i) => t > a + 0.05 && t < b && steps.push({ t: timeInClip(c, t), k: i + 1 }));
    } else {
      steps.push({ t: c.start, k: Math.floor(a - cut.in + 0.01) });
      for (let s = Math.floor(a - cut.in + 0.01) + 1; s + cut.in < b; s++) steps.push({ t: timeInClip(c, s + cut.in), k: s });
    }
  }
  if (!steps.length) return [];
  const end = Math.max(...main.map((c) => c.start + c.duration));
  const out: { start: number; end: number; text: string }[] = [];
  steps.forEach(({ t, k }, i) => {
    const to = steps[i + 1]?.t ?? end;
    const last = out[out.length - 1];
    if (last?.text === label(k)) last.end = r3(to);
    else if (to - t > 0.02) out.push({ start: r3(t), end: r3(to), text: label(k) });
  });
  return out;
}

/** The two last pieces of the challenge on the timeline: the reps in one go, and the moment after. */
export function lastPieces(main: Clip[]): { finish: Clip | null; result: Clip | null } {
  const i = main.findIndex((c) => c.duck != null);
  return { finish: main[i] ?? null, result: i >= 0 ? (main[i + 1] ?? null) : null };
}

/** Timeline beats of a workout whose song starts at `songStart` (workout time). */
export const beatTimes = (beats: BeatMarker[], songStart: number) => beats.map((b) => r3(b.time - songStart)).filter((t) => t >= 0);

/** Where ChatGPT's reaction starts on the timeline: there is no song from here on. Null without one. */
export function endingStart(clips: Clip[]): number | null {
  const at = clips.filter((c) => c.trackId === TRACK_IDS.main && c.ask === "react").map((c) => c.start);
  return at.length ? r3(Math.min(...at)) : null;
}
