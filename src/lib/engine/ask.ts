/**
 * "Ask ChatGPT" reels: a second of the hardest lift → the talk with ChatGPT (voices only) → the
 * workout it gave, as a card → the workout on the song's beats, one video per exercise.
 *
 * The workout is an ordinary generated reel ("Continue video", one piece per video). This file
 * makes the opening, moves the workout and its song to after it, and writes the names over the
 * exercises. Making the reel again leaves an opening that was edited by hand as it is, unless
 * something it is made from changed. Pure.
 */
import type { GenerateOptions, GenerateResult } from "./generator";
import { beatTimes, challengeVideo, counterParts, endingStart, FINISH_SONG, finishOf, lastPieces, newChallenge, planChallenge, realId, resultTime } from "./challenge";
import { frameCrop, shownRatio, validCut, validFrame } from "./cuts";
import { hasHighlights, windowStats } from "./highlights";
import { makeClip, TRACK_IDS } from "./project";
import { chatPieces } from "./talk";
import { splitClip } from "./timeline-ops";
import { BASE_TEXT } from "./text-templates";
import { ASPECT_RATIOS, DEFAULT_COLOR, DEFAULT_TRANSFORM, type AskPart, type AskSetup, type Asset, type Clip, type CropSpec, type LookId, type MediaCut, type MediaItem, type Project, type TalkVideo, type TextSpec } from "./types";

type Core = (project: Project, assets: Record<string, Asset>, opts: GenerateOptions) => GenerateResult;

export const HOOK_SECONDS = 1;
export const END_SECONDS = 2;
const CHALLENGE_HOOK_SECONDS = 1.5;
const CARD_SECONDS = 2.2;
/** A cut the app suggests for a gym clip, and uses for one that wasn't cut (seconds). */
export const EXERCISE_SECONDS = 5;
/** Past this the talk makes a slow start: the app says so. */
export const LONG_CHAT = 12;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const OPENING: (AskPart | undefined)[] = ["hook", "chat", "list"];
const ACCENT = "#facc15";

export function newAsk(day = 1): AskSetup {
  return {
    day,
    showDay: true,
    hook: true,
    chat: null,
    answer: "",
    listTitle: "Today's workout",
    exercises: [],
    listImage: null,
    endText: "What should ChatGPT give me tomorrow?",
  };
}

/** The setup of a "Challenge" reel (see challenge.ts). */
export const newChallengeAsk = (day = 1): AskSetup => ({ ...newAsk(day), endText: "What challenge should ChatGPT give me next?", challenge: newChallenge(), react: null });

/** Where the opening ends and the song starts, on the timeline as it is now (0 without an opening). */
export function openingEnd(clips: Clip[]): number {
  let end = 0;
  for (const c of clips) if (c.trackId === TRACK_IDS.main && OPENING.includes(c.ask)) end = Math.max(end, c.start + c.duration);
  return r3(end);
}

/** How long the list stays: time to read it, a little more per exercise. */
export const listSeconds = (count: number) => r3(clamp(1.3 + count * 0.28, 2, 3.5));

/** A text size (fraction of the frame height) at which `chars` letters fit `room` of the frame's width. */
function fitSize(chars: number, letter: number, room: number, frameRatio: number, max: number): number {
  return r3(Math.min(max, (room * frameRatio) / (letter * Math.max(1, chars))));
}

function textClip(ask: AskPart, start: number, duration: number, x: number, y: number, spec: Partial<TextSpec>): Clip {
  return makeClip({
    trackId: TRACK_IDS.text,
    type: "text",
    start: r3(start),
    duration: r3(duration),
    label: spec.content,
    text: { ...BASE_TEXT, animationOut: "none", ...spec },
    transform: { ...DEFAULT_TRANSFORM, x, y },
    gen: { seed: "ask", slot: -1 },
    ask,
  });
}

/* ------------------------------------------------------------------ */
/* The hook                                                            */
/* ------------------------------------------------------------------ */

/** One possible second for the start of the reel. */
export interface HookMoment {
  /** 0..1: how sharp, well lit and colourful it is. */
  picture: number;
  /** 0..1: how much moves in it, compared with the rest of that video. */
  movement: number;
}

/** How good a moment is as the reel's first second: the highest score opens the reel. */
export function hookScore(m: HookMoment): number {
  return m.picture;
}

/** The second of the workout that opens the reel (from the starred video when there is one). */
export function pickHook(media: MediaItem[], pool: Asset[]): { asset: Asset; at: number } | null {
  const videos = pool.filter((a) => a.kind === "video");
  const starred = videos.filter((a) => media.some((m) => m.assetId === a.id && m.star));
  let best: { asset: Asset; at: number } | null = null;
  let top = -Infinity;
  for (const asset of starred.length ? starred : videos) {
    const from = validCut(media.find((m) => m.assetId === asset.id)?.cut, asset) ?? { in: 0, out: asset.duration ?? 0 };
    const last = Math.max(from.in, from.out - HOOK_SECONDS);
    if (!hasHighlights(asset.highlights)) {
      if (!best) best = { asset, at: r3((from.in + last) / 2) };
      continue;
    }
    for (let t = from.in; t <= last + 1e-6; t += 0.25) {
      const s = windowStats(asset.highlights, t, t + HOOK_SECONDS);
      const score = hookScore({ picture: s.score, movement: s.motion });
      if (score > top) {
        top = score;
        best = { asset, at: r3(t) };
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* The opening                                                         */
/* ------------------------------------------------------------------ */

function frameOf(a: Asset, frame: MediaItem["frame"], frameRatio: number): CropSpec | null {
  const f = validFrame(frame, shownRatio(a), frameRatio);
  return f ? frameCrop(f) : null;
}

/** The clips before the song: hook, talk and list. */
function buildOpening(project: Project, ask: AskSetup, assets: Record<string, Asset>, pool: Asset[], look: LookId): Clip[] {
  const dims = ASPECT_RATIOS[project.settings.aspectRatio];
  const ratio = dims.w / dims.h;
  const out: Clip[] = [];
  let t = 0;
  const main = (ask: AskPart, a: Asset, duration: number, extra: Partial<Clip>) => {
    out.push(makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: a.id, start: r3(t), duration: r3(duration), label: a.name, gen: { seed: "ask", slot: -1 }, ask, volume: 0, ...extra }));
    t = r3(t + duration);
  };

  const ch = ask.challenge;
  const found = ch && challengeVideo(project.media, assets);
  let hook: ReturnType<typeof pickHook> = null;
  if (ask.hook && ch && found) {
    // The hardest moment is in the last reps. What happens after them isn't given away.
    const end = finishOf(ch, found.cut);
    hook = pickHook([{ ...found.m, cut: { in: end.from, out: end.result } }], [found.asset]);
  } else if (ask.hook) hook = pickHook(project.media, pool);
  const hookSeconds = ch?.hookText ? CHALLENGE_HOOK_SECONDS : HOOK_SECONDS;
  if (hook) {
    const frame = project.media.find((m) => m.assetId === hook.asset.id)?.frame;
    // The clip's own sound: the weights and the breath, before any music.
    main("hook", hook.asset, Math.min(hookSeconds, (hook.asset.duration ?? Infinity) - hook.at), { sourceIn: hook.at, volume: hook.asset.hasAudio === false ? 0 : 1, look, crop: frameOf(hook.asset, frame, ratio) });
  }

  const talk = talkClips("chat", ask.chat, assets, ratio, t);
  out.push(...talk);
  if (talk.length) t = r3(talk[talk.length - 1].start + talk[talk.length - 1].duration);

  if (ch) {
    out.push(...challengeHook(ask, ratio, Math.max(hookSeconds, 1.2), t));
    if (ch.title.trim()) {
      const back = found?.asset;
      if (back) main("list", back, CARD_SECONDS, { sourceIn: found.cut.in, color: { ...DEFAULT_COLOR, brightness: -0.5 }, transform: { ...DEFAULT_TRANSFORM, scaleX: 1.15, scaleY: 1.15, blur: 26 } });
      else t = r3(t + CARD_SECONDS);
      out.push(...cardText(ask, r3(t - CARD_SECONDS), CARD_SECONDS, ratio));
    }
    return out;
  }

  if (ask.showDay && ask.day > 0) {
    out.push(textClip("hook", 0, Math.max(HOOK_SECONDS, Math.min(1.5, t || HOOK_SECONDS)), 0, -0.24, { content: `Day ${ask.day}`, font: "Anton", weight: 400, size: 0.1, uppercase: true, letterSpacing: 0.02, animation: "pop" }));
  }

  const picture = ask.listImage ? assets[ask.listImage] : undefined;
  if (picture?.status === "ready") {
    main("list", picture, 3, { fit: "blur" });
  } else if (ask.exercises.length) {
    const start = t;
    const long = listSeconds(ask.exercises.length);
    const back = pool[0];
    if (back) {
      const cut = validCut(project.media.find((m) => m.assetId === back.id)?.cut, back);
      main("list", back, long, { sourceIn: cut?.in ?? 0, color: { ...DEFAULT_COLOR, brightness: -0.45 }, transform: { ...DEFAULT_TRANSFORM, scaleX: 1.15, scaleY: 1.15, blur: 26 } });
    } else t = r3(t + long);
    out.push(...listText(ask, start, long, ratio));
  }
  return out;
}

/** The talking parts of a video, back to back from `at`, with the voices heard. */
function talkClips(part: "chat" | "react", video: TalkVideo | null | undefined, assets: Record<string, Asset>, ratio: number, at: number): Clip[] {
  const a = video && assets[video.assetId];
  if (!video || a?.status !== "ready" || a.kind !== "video") return [];
  const frame = frameOf(a, video.frame, ratio);
  let t = at;
  return chatPieces(video, a).map(([from, to], i) => {
    // Every other piece a little closer, so a cut-out pause looks meant instead of like a jump.
    const z = i % 2 ? 1.08 : 1;
    const crop: CropSpec | null = frame ? { ...frame, zoom: r3(frame.zoom * z) } : z > 1 ? { id: "frame", zoom: z, x: 0, y: 0 } : null;
    const c = makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: a.id, start: r3(t), duration: r3(to - from), label: a.name, gen: { seed: "ask", slot: -1 }, ask: part, sourceIn: from, volume: 1, crop, fadeIn: 0, ...(video.clean && a.files.voice ? { voice: true } : {}) });
    t = r3(t + c.duration);
    return c;
  });
}

/** Words on two lines of about the same length when they are long, so they can be big. */
export function twoLines(words: string, most = 14): string {
  const s = words.trim();
  if (s.length <= most) return s;
  const gaps = [...s.matchAll(/ /g)].map((m) => m.index);
  if (!gaps.length) return s;
  const at = gaps.reduce((a, b) => (Math.abs(b - s.length / 2) < Math.abs(a - s.length / 2) ? b : a));
  return `${s.slice(0, at)}\n${s.slice(at + 1)}`;
}

/** Big words that fill the frame's width. */
function bigText(part: AskPart, start: number, long: number, y: number, words: string, ratio: number, max: number, more: Partial<TextSpec> = {}): Clip {
  const content = twoLines(words);
  return textClip(part, start, long, 0, y, { content, font: "Anton", weight: 400, size: fitSize(Math.max(...content.split("\n").map((l) => l.length)), 0.5, 0.84, ratio, max), uppercase: true, letterSpacing: 0.01, animation: "pop", ...more });
}

function challengeHook(ask: AskSetup, ratio: number, long: number, until: number): Clip[] {
  const words = ask.challenge!.hookText.trim();
  const dur = until > 0 ? Math.min(long, until) : long;
  const out: Clip[] = [];
  if (ask.showDay && ask.day > 0) out.push(bigText("hook", 0, dur, words ? -0.35 : -0.24, `Day ${ask.day}`, ratio, words ? 0.05 : 0.1, { color: words ? ACCENT : "#ffffff" }));
  if (words) out.push(bigText("hook", 0, dur, -0.215, words, ratio, 0.075));
  return out;
}

/** The challenge on a card: whose day it is, what to do, and in how much time. */
function cardText(ask: AskSetup, start: number, long: number, ratio: number): Clip[] {
  const ch = ask.challenge!;
  const over = [ask.showDay && ask.day > 0 ? `Day ${ask.day}` : "", ch.workout.trim()].filter(Boolean).join(" · ") || "The challenge";
  const under = [ch.target.trim(), ch.time.trim()].filter((s) => s && !ch.title.toLowerCase().includes(s.toLowerCase())).join("  ·  ");
  const out = [
    textClip("list", start, long, 0, -0.17, { content: over, size: fitSize(over.length, 0.6, 0.8, ratio, 0.036), color: ACCENT, uppercase: true, letterSpacing: 0.04, animation: "fade" }),
    bigText("list", start + 0.1, long - 0.1, -0.02, ch.title, ratio, 0.1),
  ];
  if (under) out.push(textClip("list", start + 0.35, long - 0.35, 0, 0.13, { content: under, size: fitSize(under.length, 0.6, 0.8, ratio, 0.042), animation: "slideUp" }));
  return out;
}

/** Over the challenge: what it is, the counter, and how it ended. */
function challengeText(ask: AskSetup, main: Clip[], assetId: string, cut: MediaCut, ratio: number): Clip[] {
  const ch = ask.challenge!;
  if (!main.length) return [];
  const { result } = lastPieces(main);
  const first = main[0].start;
  const end = main[main.length - 1].start + main[main.length - 1].duration;
  const until = result?.start ?? end;
  const out: Clip[] = [];
  if (ch.title.trim() && until - first > 0.5) {
    out.push(textClip("name", first, until - first, 0, 0.215, { content: ch.title.trim(), font: "Anton", weight: 400, size: fitSize(ch.title.trim().length, 0.5, 0.82, ratio, 0.042), uppercase: true, letterSpacing: 0.01, animation: "fade" }));
  }
  for (const p of counterParts(ch, main, assetId, cut)) {
    const long = p.end - p.start;
    out.push(textClip("name", p.start, long, 0, -0.3, { content: p.text, font: "Anton", weight: 400, size: 0.075, color: ACCENT, letterSpacing: 0.02, animation: long > 0.45 && ch.count === "reps" ? "pop" : "none" }));
  }
  if (result) {
    const won = ch.result === "pass";
    const words = (won ? ch.pass : ch.fail).trim();
    out.push(textClip("name", result.start, result.duration, 0, -0.04, { content: won ? "Passed" : "Failed", font: "Anton", weight: 400, size: 0.12, color: won ? "#22c55e" : "#ef4444", uppercase: true, letterSpacing: 0.02, animation: "pop" }));
    if (words) out.push(bigText("name", result.start + 0.15, result.duration - 0.15, 0.09, words, ratio, 0.05));
  }
  return out;
}

/** The question over the reel's last seconds. */
function endQuestion(ask: AskSetup, from: number, end: number): Clip[] {
  const words = ask.endText.trim();
  return words && end - from > 0.3 ? [textClip("end", from, end - from, 0, -0.2, { content: words, size: 0.038, color: "#111111", background: "#ffffff", shadow: false, animation: "pop" })] : [];
}

function listText(ask: AskSetup, start: number, long: number, ratio: number): Clip[] {
  const n = ask.exercises.length;
  const lines = ask.exercises.map((e, i) => `${i + 1}.  ${e.name}${e.detail ? `  ${e.detail}` : ""}`);
  const size = fitSize(Math.max(...lines.map((l) => l.length)), 0.58, 0.8, ratio, 0.032);
  const gap = Math.min(0.075, 0.46 / n);
  const top = -((n - 1) * gap) / 2 + 0.03;
  const title = ask.listTitle.trim();
  const out = title ? [textClip("list", start, long, 0, r3(top - gap - 0.035), { content: title, font: "Anton", weight: 400, size: fitSize(title.length, 0.5, 0.84, ratio, 0.056), color: ACCENT, uppercase: true, letterSpacing: 0.02, animation: "pop" })] : [];
  lines.forEach((content, i) => {
    const at = 0.15 + i * Math.min(0.2, 1 / n);
    out.push(textClip("list", start + at, long - at, -0.4, r3(top + i * gap), { content, size, align: "left", animation: "slideUp" }));
  });
  return out;
}

/** Names over the exercises, and the question at the end. `main` = the workout's clips, on the timeline. */
function workoutText(ask: AskSetup, main: Clip[], pool: Asset[], ratio: number): Clip[] {
  const out: Clip[] = [];
  const total = Math.max(pool.length, ask.exercises.length);
  for (const c of main) {
    const i = pool.findIndex((a) => a.id === c.assetId);
    const e = ask.exercises[i];
    if (!e?.name || c.duration < 0.6) continue;
    const long = c.duration;
    out.push(textClip("name", c.start, long, 0, 0.165, { content: `${i + 1}/${total}${e.detail ? `  ·  ${e.detail}` : ""}`, size: 0.026, color: ACCENT, animation: "fade" }));
    out.push(textClip("name", c.start, long, 0, 0.215, { content: e.name, font: "Anton", weight: 400, size: fitSize(e.name.length, 0.5, 0.82, ratio, 0.05), uppercase: true, letterSpacing: 0.01, animation: "pop" }));
  }
  const last = main[main.length - 1];
  if (last) {
    const end = last.start + last.duration;
    out.push(...endQuestion(ask, Math.max(main[0].start, end - END_SECONDS), end));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The whole reel                                                      */
/* ------------------------------------------------------------------ */

/** Gym videos nobody cut yet get the suggested part, so an uncut minute can't take over the reel. */
export function withSuggestedCuts(media: MediaItem[], assets: Record<string, Asset>, suggest: (a: Asset) => MediaCut): MediaItem[] {
  return media.map((m) => {
    const a = assets[m.assetId];
    return m.cut || a?.kind !== "video" || !a.duration ? m : { ...m, cut: suggest(a) };
  });
}

export function generateAsk(project: Project, assets: Record<string, Asset>, opts: GenerateOptions, pool: Asset[], core: Core): GenerateResult {
  const ask = project.ask!;
  const dims = ASPECT_RATIOS[project.settings.aspectRatio];
  const ratio = dims.w / dims.h;
  const main = (c: Clip) => c.trackId === TRACK_IDS.main;
  const was = openingEnd(project.clips);
  const mine = project.clips.filter((c) => c.ask);
  const others = project.clips.filter((c) => !c.ask);
  // The user's own text and stickers on the opening stay where they are; the rest belongs to the workout.
  const aside = others.filter((c) => !main(c) && c.trackId !== TRACK_IDS.music && c.start < was - 0.02);
  const shift = (clips: Clip[], by: number) => (by ? clips.map((c) => ({ ...c, start: r3(c.start + by) })) : clips);
  const inside = shift(others.filter((c) => !aside.includes(c)), -was);

  // Another exercise in a clip's place would break the list's order: only its look is made again.
  const reroll = { media: false, motion: true, transition: true };
  let run: GenerateOptions = opts;
  if (opts.mode === "clips") run = { ...opts, reroll: { ...reroll, ...opts.reroll, media: false } };
  if (opts.mode === "section") {
    const [a, b] = (opts.range ?? [was, Infinity]).map((t) => t - was);
    run = { ...opts, mode: "clips", reroll, clipIds: inside.filter((c) => main(c) && !c.locked && c.start < b && c.start + c.duration > a).map((c) => c.id) };
  }
  const ch = ask.challenge;
  const plan = ch && run.mode === "full" ? challengePlan(project, assets) : null;
  const res = core(
    { ...project, ...(plan ? { media: plan.media } : {}), ask: null, clips: inside, style: { ...project.style, orderMode: "continue", onePiece: true, textTemplate: "none", title: "" } },
    plan?.assets ?? assets,
    run,
  );
  if (plan) res.clips = finishChallenge(res.clips.map((c) => (c.assetId ? { ...c, assetId: realId(c.assetId) } : c)), ask, plan, beatTimes(project.beats, res.generation.songStart), opts.seed, !!ask.react);
  if (run.mode === "clips") return { ...res, clips: [...aside, ...mine, ...shift(res.clips, was)] };

  const look = res.generation.signature.look;
  // The outcome and the reps only show on the workout, which is made anew anyway.
  const words = { ...ask, answer: "", endText: "", ...(ch ? { challenge: { ...ch, pass: "", fail: "", result: "", taps: [] } } : {}) };
  const key = JSON.stringify([words, project.media.map((m) => [m.assetId, m.cut, m.frame, m.star, m.selected]), project.settings.aspectRatio]);
  const opening = mine.filter((c) => OPENING.includes(c.ask));
  const keep = opening.length > 0 && (opts.mode === "text" || project.generation?.askKey === key);
  // A kept opening only takes over the reel's new filter (on the hook, which shows the workout).
  const oldLook = project.generation?.signature.look;
  const intro = keep ? opening.map((c) => (c.ask === "hook" && c.type === "media" && c.look === oldLook ? { ...c, look } : c)) : buildOpening(project, ask, assets, pool, look);
  const start = openingEnd(intro);
  const oldEnding = mine.filter((c) => c.ask === "react");

  let clips = shift(res.clips, start);
  const workout = clips.filter((c) => main(c) && c.type === "media").sort((a, b) => a.start - b.start);
  if (start > 0 && workout.length) {
    // The song and the workout come in together, on a flash, not faded in over the list.
    clips = clips.map((c) => (c.id === workout[0].id ? { ...c, transitionIn: null } : c));
    if (opts.mode === "full") {
      clips.push(makeClip({ trackId: TRACK_IDS.fx, type: "fx", start, duration: 0.35, fx: { kind: "flash", intensity: 1.1, color: "#ffffff" }, label: "flash", gen: { seed: opts.seed, slot: -1, energy: 1 } }));
    }
  }
  const warnings = [...res.warnings];
  if (ch) {
    const found = challengeVideo(project.media, assets);
    const end = r3(workout.reduce((e, c) => Math.max(e, c.start + c.duration), start));
    const ending = keep ? shift(oldEnding, r3(end - (endingStart(oldEnding) ?? end))) : talkClips("react", ask.react, assets, ratio, end);
    const over = ending.reduce((e, c) => Math.max(e, c.start + c.duration), end);
    if (plan && !workout.some((c) => c.duck != null)) warnings.push("The song is too short for the last reps. Pick a longer song, or start it earlier.");
    return {
      clips: [...aside, ...intro, ...clips, ...(found ? challengeText(ask, workout, found.asset.id, found.cut, ratio) : []), ...ending, ...endQuestion(ask, Math.max(ending.length ? end : (lastPieces(workout).finish?.start ?? end), over - 2.5), ending.length ? over : (lastPieces(workout).result?.start ?? over))],
      generation: { ...res.generation, askKey: keep && opts.mode === "text" ? project.generation?.askKey : key },
      warnings,
    };
  }
  const left = pool.length - new Set(workout.map((c) => c.assetId)).size;
  if (left > 0) warnings.push(`The song is shorter than your clips: the last ${left === 1 ? "exercise doesn't" : `${left} exercises don't`} fit. Cut the clips shorter or pick a longer song.`);
  return {
    clips: [...aside, ...intro, ...clips, ...workoutText(ask, workout, pool, ratio)],
    generation: { ...res.generation, askKey: keep && opts.mode === "text" ? project.generation?.askKey : key },
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Challenge                                                           */
/* ------------------------------------------------------------------ */

/** The challenge as the generator gets it: short pieces and the end in one go (null = no video of it). */
export function challengePlan(project: Project, assets: Record<string, Asset>) {
  const ch = project.ask?.challenge;
  if (!ch) return null;
  const song = project.audioAssetId && project.analysis ? project.analysis.duration - (project.style.songStart ?? 0) : Infinity;
  return planChallenge(ch, project.media, assets, song);
}

/** The last piece becomes the last reps (their own sound, the song low) and the result (the song back, a flash). */
function finishChallenge(clips: Clip[], ask: AskSetup, plan: NonNullable<ReturnType<typeof challengePlan>>, beats: number[], seed: string, reaction: boolean): Clip[] {
  const main = clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media").sort((a, b) => a.start - b.start);
  const last = main[main.length - 1];
  if (!last || last.assetId !== plan.main.id || Math.abs(last.sourceIn - plan.finish.from) > 0.6) return clips;
  const at = resultTime(last, plan.finish.result, beats);
  const [reps, after] = splitClip(last, at);
  const volume = plan.main.hasAudio === false ? 0 : 1;
  const finish: Clip = { ...reps, volume, duck: FINISH_SONG };
  const result: Clip = { ...after, volume: volume * 0.8, ...(ask.challenge!.result === "fail" ? { color: { ...after.color, saturation: -0.85 } } : {}) };
  const out = clips
    // Nothing flashes or shakes over the last reps: they are the real thing.
    .filter((c) => c.id !== last.id && !((c.trackId === TRACK_IDS.fx || c.trackId === TRACK_IDS.light) && c.gen && !c.locked && c.start > finish.start + 0.05 && c.start < at - 0.01))
    .map((c) => (reaction && c.trackId === TRACK_IDS.music && c.gen ? { ...c, fadeOut: 0.5 } : c));
  return [...out, finish, result, makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: at, duration: 0.35, fx: { kind: "flash", intensity: 1, color: "#ffffff" }, label: "flash", gen: { seed, slot: -1, energy: 1 } })];
}
