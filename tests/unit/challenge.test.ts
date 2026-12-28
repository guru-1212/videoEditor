import { describe, expect, it } from "vitest";
import { newChallengeAsk, openingEnd, twoLines } from "@/lib/engine/ask";
import { counterParts, endingStart, finishOf, newChallenge, planChallenge } from "@/lib/engine/challenge";
import { CHALLENGE_PROMPT, goalOf, parseChallenge } from "@/lib/engine/challenge-text";
import { quietParts, songLevel } from "@/lib/engine/duck";
import { generateReel, plannedSongWindow } from "@/lib/engine/generator";
import { sourceTimeAt } from "@/lib/engine/keyframes";
import { TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, moveAndRefit, refitContext, slowAndStretch, trimAndRefit } from "@/lib/engine/refit";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import type { Asset, Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const ANSWER = `DAY: 4
WORKOUT: Leg day
HOOK: Kya main ye kar paunga?
CHALLENGE: 50 squats bina ruke
TARGET: 50 reps
TIME: 2 minutes
PASS: Bola tha na!
FAIL: Kal phir aaunga
QUESTION: Tum kitne kar sakte ho?`;

const row = (clips: Clip[], track: string) => clips.filter((c) => c.trackId === track).sort((a, b) => a.start - b.start);
const end = (c: Clip) => c.start + c.duration;
/** A rep every two seconds from 6 s to 104 s: 50 of them. */
const TAPS = Array.from({ length: 50 }, (_, i) => 6 + i * 2);

function setup(o: { song?: number; react?: boolean; closeups?: number } = {}) {
  const assets = fakeAssets(0, 1 + (o.closeups ?? 2));
  for (const a of Object.values(assets)) Object.assign(a, { duration: 20, hasAudio: true });
  assets.asset0.duration = 120;
  const { project } = fakeProject({ assets, duration: o.song ?? 60 });
  const talk = (id: string): Asset => ({ ...assets.asset0, id, name: id, duration: 20, files: { original: `assets/${id}/original`, voice: `assets/${id}/voice.wav` } });
  assets.chat = talk("chat");
  assets.react = talk("react");
  project.media = project.media.filter((m) => m.assetId.startsWith("asset"));
  project.media[0].cut = { in: 4, out: 108 };
  const t = parseChallenge(ANSWER);
  project.ask = {
    ...newChallengeAsk(t.day),
    chat: { assetId: "chat", tight: true, clean: true, cut: { in: 1, out: 12 }, talk: [[1, 4], [6, 11]] },
    react: o.react === false ? null : { assetId: "react", tight: true, clean: true, talk: [[2, 5.5]] },
    endText: t.question!,
    challenge: { ...newChallenge(), workout: t.workout!, hookText: t.hookText!, title: t.title!, target: t.target!, time: t.time!, pass: t.pass!, fail: t.fail!, taps: TAPS },
  };
  project.style.presetId = "oneTake";
  return { project, assets };
}
const make = (p: Project, assets: Record<string, Asset>, seed = "c1") => {
  const res = generateReel(p, assets, { seed, styleId: p.style.presetId, mode: "full" });
  p.clips = res.clips;
  p.generation = res.generation;
  return res;
};
const words = (p: Project, ask: string) => row(p.clips, TRACK_IDS.text).filter((c) => c.ask === ask).map((c) => c.text!.content);

/** The rules every Challenge timeline keeps, also after edits. */
function check(p: Project) {
  const main = row(p.clips, TRACK_IDS.main);
  expect(main[0].start).toBe(0);
  for (let i = 1; i < main.length; i++) expect(main[i].start, `clip ${i}`).toBeCloseTo(end(main[i - 1]), 2);
  const music = row(p.clips, TRACK_IDS.music);
  expect(music).toHaveLength(1);
  const work = main.filter((c) => !c.ask);
  expect(music[0].start).toBeCloseTo(openingEnd(p.clips), 2);
  expect(music[0].start).toBeCloseTo(work[0].start, 2);
  expect(end(music[0])).toBeCloseTo(end(work[work.length - 1]), 1);
  const beats = timelineBeats(p).map((b) => b.t);
  for (const c of work.slice(1)) expect(beats.some((b) => Math.abs(b - c.start) < 0.04), `cut at ${c.start}`).toBe(true);
  return { main, work };
}

describe("Challenge text from ChatGPT", () => {
  it("reads the lines it asked for", () => {
    expect(parseChallenge(ANSWER)).toEqual({ day: 4, workout: "Leg day", hookText: "Kya main ye kar paunga?", title: "50 squats bina ruke", target: "50 reps", time: "2 minutes", pass: "Bola tha na!", fail: "Kal phir aaunga", question: "Tum kitne kar sakte ho?" });
  });
  it("copes with bold, bullets, small letters, quotes, emojis, one line and talk around it", () => {
    const wild = 'Sure! Here it is:\n\n- **Day:** Day 12\n- **Hook:** "Can I survive this?" 🔥\n* challenge: Plank hold\n1. Target: 60 seconds\nTime: none\n**QUESTION:** Next?\n\nAll the best! Tell me: did you pass?';
    expect(parseChallenge(wild)).toEqual({ day: 12, hookText: "Can I survive this?", title: "Plank hold", target: "60 seconds", time: "", question: "Next?" });
    expect(parseChallenge(ANSWER.replace(/\n/g, " "))).toEqual(parseChallenge(ANSWER));
    expect(parseChallenge("hello")).toEqual({});
  });
  it("the request itself, pasted by mistake, gives no words", () => {
    expect(Object.values(parseChallenge(CHALLENGE_PROMPT)).filter(Boolean)).toEqual([]);
  });
  it("knows what to count", () => {
    expect(goalOf("50 reps")).toEqual({ count: "reps", n: 50 });
    expect(goalOf("30 push-ups")).toEqual({ count: "reps", n: 30 });
    expect(goalOf("100 kg x 5")).toEqual({ count: "reps", n: 5 });
    expect(goalOf("60 seconds")).toEqual({ count: "timer", n: 60 });
    expect(goalOf("2 min")).toEqual({ count: "timer", n: 120 });
    expect(goalOf("1:30")).toEqual({ count: "timer", n: 90 });
    expect(goalOf("100 kg")).toEqual({ count: "none", n: 0 });
    expect(goalOf("40")).toEqual({ count: "reps", n: 40 });
    expect(goalOf("")).toEqual({ count: "none", n: 0 });
  });
});

describe("Challenge reel", () => {
  it("hook, talk, card, the challenge on the beats, its last reps in one go, the result and the reaction", () => {
    const { project, assets } = setup();
    expect(make(project, assets).warnings).toEqual([]);
    const { main, work } = check(project);
    const parts = main.map((c) => c.ask ?? "work");
    expect(parts.slice(0, 4)).toEqual(["hook", "chat", "chat", "list"]);
    expect(parts[parts.length - 1]).toBe("react");
    // Pieces of the challenge run forward through it; every close-up is there.
    const pieces = work.filter((c) => c.assetId === "asset0");
    expect(pieces.length).toBeGreaterThan(4);
    for (let i = 1; i < pieces.length; i++) expect(pieces[i].sourceIn).toBeGreaterThan(pieces[i - 1].sourceIn);
    expect(new Set(work.map((c) => c.assetId))).toEqual(new Set(["asset0", "asset1", "asset2"]));
    // The last reps: uncut, with their own sound and the song low; then straight on into the result.
    const reps = work[work.length - 2];
    const result = work[work.length - 1];
    expect(reps.duck).toBeLessThan(0.5);
    expect(reps.duration).toBeGreaterThan(4.5);
    expect(reps.volume).toBe(1);
    expect(result.duck).toBeUndefined();
    expect(result.sourceIn).toBeCloseTo(sourceTimeAt(reps, reps.duration), 2);
    expect(result.sourceIn).toBeGreaterThan(TAPS[49]);
    expect(result.duration).toBeGreaterThan(0.8);
    expect(work.slice(0, -2).every((c) => c.volume === 0)).toBe(true);
    // Nothing flashes over the last reps.
    const loud = project.clips.filter((c) => (c.trackId === TRACK_IDS.fx || c.trackId === TRACK_IDS.light) && c.start > reps.start + 0.06 && c.start < end(reps) - 0.02);
    expect(loud).toEqual([]);
    const total = Math.max(...main.map(end));
    expect(total).toBeGreaterThan(24);
    expect(total).toBeLessThan(40);
  });

  it("voices are the cleaned ones, and the song never plays with them", () => {
    const { project, assets } = setup();
    make(project, assets);
    const talk = project.clips.filter((c) => c.ask === "chat" || c.ask === "react");
    expect(talk.every((c) => c.voice && c.volume === 1)).toBe(true);
    const music = row(project.clips, TRACK_IDS.music)[0];
    for (const c of talk) expect(c.start >= end(music) - 0.02 || end(c) <= music.start + 0.02).toBe(true);
    project.ask = { ...project.ask!, chat: { ...project.ask!.chat!, clean: false } };
    make(project, assets);
    expect(project.clips.some((c) => c.ask === "chat" && c.voice)).toBe(false);
  });

  it("words: day and hook, card, counter up to 50/50, passed, question", () => {
    const { project, assets } = setup();
    make(project, assets);
    expect(words(project, "hook")).toEqual(["Day 4", "Kya main ye\nkar paunga?"]);
    expect(words(project, "list")).toEqual(["Day 4 · Leg day", "50 squats\nbina ruke", "50 reps  ·  2 minutes"]);
    const names = words(project, "name");
    const count = names.filter((t) => /^\d+\/50$/.test(t)).map((t) => parseInt(t));
    for (let i = 1; i < count.length; i++) expect(count[i]).toBeGreaterThan(count[i - 1]);
    expect(count[count.length - 1]).toBe(50);
    expect(names).toContain("Passed");
    expect(names).toContain("Bola tha na!");
    expect(words(project, "end")).toEqual(["Tum kitne kar sakte ho?"]);
    const last = Math.max(...row(project.clips, TRACK_IDS.main).map(end));
    for (const c of row(project.clips, TRACK_IDS.text)) expect(end(c), c.label).toBeLessThanOrEqual(last + 0.02);
  });

  it("the counter shows the rep that was just done", () => {
    const { project, assets } = setup();
    make(project, assets);
    const { work } = check(project);
    for (const t of row(project.clips, TRACK_IDS.text).filter((c) => /^\d+\/50$/.test(c.text!.content))) {
      const mid = t.start + 0.02;
      const c = work.find((x) => x.start <= mid && end(x) > mid)!;
      if (c.assetId !== "asset0") continue;
      const src = sourceTimeAt(c, mid - c.start);
      expect(parseInt(t.text!.content), `at ${src}`).toBe(TAPS.filter((x) => x <= src + 0.05).length);
    }
  });

  it("failed: other words, and the picture loses its colour", () => {
    const { project, assets } = setup();
    project.ask!.challenge!.result = "fail";
    make(project, assets);
    const { work } = check(project);
    expect(words(project, "name")).toEqual(expect.arrayContaining(["Failed", "Kal phir\naaunga"].map((s) => (s.includes("aaunga") ? twoLines("Kal phir aaunga") : s))));
    expect(work[work.length - 1].color.saturation).toBeLessThan(-0.5);
    expect(work[work.length - 2].color.saturation).toBeGreaterThan(-0.5);
  });

  it("a clock for a plank; nothing for a weight", () => {
    const { project, assets } = setup();
    Object.assign(project.ask!.challenge!, { count: "timer", target: "90 seconds" });
    make(project, assets);
    const t = words(project, "name").filter((x) => x.includes("/"));
    expect(t[0]).toBe("0:00 / 1:30");
    expect(t[t.length - 1]).toBe("1:30 / 1:30");
    Object.assign(project.ask!.challenge!, { count: "none", target: "100 kg" });
    make(project, assets);
    expect(words(project, "name").some((x) => x.includes("/"))).toBe(false);
  });

  it("works without taps, close-ups, talk, reaction or words, and with a short video or song", () => {
    for (const change of [
      (p: Project) => void (p.ask!.challenge!.taps = []),
      (p: Project) => void ((p.ask!.chat = null), (p.ask!.react = null)),
      (p: Project) => void (p.ask!.challenge = newChallenge()),
      (p: Project) => void (p.media[0].cut = { in: 4, out: 10 }),
      (p: Project) => void (p.media[0].cut = { in: 4, out: 7 }),
      (p: Project) => void (p.media.length = 1),
      (p: Project) => void (p.ask!.challenge!.finish = 100),
    ]) {
      const { project, assets } = setup();
      change(project);
      make(project, assets);
      let work: Clip[] = [];
      expect(() => (work = check(project).work), change.toString()).not.toThrow();
      expect(work.some((c) => c.duck != null)).toBe(true);
    }
    const { project, assets } = setup({ song: 14 });
    make(project, assets);
    expect(check(project).work.some((c) => c.duck != null)).toBe(true);
  });

  it("a challenge of a second and a half has no room for a beat, but the reel is whole", () => {
    const { project, assets } = setup();
    project.media[0].cut = { in: 4, out: 5.5 };
    make(project, assets);
    const main = row(project.clips, TRACK_IDS.main);
    for (let i = 1; i < main.length; i++) expect(main[i].start).toBeCloseTo(end(main[i - 1]), 2);
    expect(main.some((c) => c.duck != null)).toBe(true);
    expect(words(project, "name")).toContain("Passed");
  });

  it("no song: still a whole reel", () => {
    const { project, assets } = setup();
    Object.assign(project, { audioAssetId: null, analysis: null, beats: [], analysisStatus: "none" });
    make(project, assets);
    const main = row(project.clips, TRACK_IDS.main);
    for (let i = 1; i < main.length; i++) expect(main[i].start).toBeCloseTo(end(main[i - 1]), 2);
    expect(main.some((c) => c.duck != null)).toBe(true);
  });

  it("making it again keeps the talk and the reaction as edited, and doesn't pile anything up", () => {
    const { project, assets } = setup();
    make(project, assets);
    const n = project.clips.filter((c) => c.trackId !== TRACK_IDS.fx && c.trackId !== TRACK_IDS.light).length;
    const chat = row(project.clips, TRACK_IDS.main).filter((c) => c.ask === "chat");
    project.clips = trimAndRefit(project.clips, chat[1].id, "end", chat[1].start + 2, refitContext(project, assets));
    check(project);
    const react = project.clips.find((c) => c.ask === "react" && c.type === "media")!;
    project.clips = trimAndRefit(project.clips, react.id, "end", react.start + 2, refitContext(project, assets));
    check(project);
    project.ask = { ...project.ask!, challenge: { ...project.ask!.challenge!, result: "fail" } };
    make(project, assets, "c2");
    const { main } = check(project);
    expect(main.filter((c) => c.ask === "chat")[1].duration).toBeCloseTo(2, 2);
    expect(main.find((c) => c.ask === "react")!.duration).toBeCloseTo(2, 2);
    expect(project.clips.filter((c) => c.trackId !== TRACK_IDS.fx && c.trackId !== TRACK_IDS.light).length).toBeLessThanOrEqual(n + 2);
  });

  it("editing the challenge moves the reaction along, whole", () => {
    const { project, assets } = setup();
    make(project, assets);
    const { work } = check(project);
    const ctx = () => refitContext(project, assets);
    const long = () => project.clips.filter((c) => c.ask === "react" && c.type === "media").map((c) => c.duration);
    const before = long();
    const was = endingStart(project.clips)!;
    project.clips = deleteAndRefit(project.clips, [work[1].id], ctx());
    check(project);
    expect(endingStart(project.clips)!).toBeLessThan(was);
    project.clips = trimAndRefit(project.clips, work[0].id, "end", work[0].start + 1, ctx());
    check(project);
    project.clips = moveAndRefit(project.clips, [work[0].id], 6, ctx());
    check(project);
    const slow = slowAndStretch(project.clips, [work[3].id], "longer", ctx());
    if ("error" in slow) throw new Error(slow.error);
    project.clips = slow.clips;
    check(project);
    expect(long()).toEqual(before);
    // The reaction itself: deleted, and the challenge stays as it is.
    project.clips = deleteAndRefit(project.clips, project.clips.filter((c) => c.ask === "react" && c.type === "media").map((c) => c.id), ctx());
    check(project);
    expect(endingStart(project.clips)).toBeNull();
  });

  it("other makes (look of one clip, text) leave its structure alone", () => {
    const { project, assets } = setup();
    make(project, assets);
    const shape = () => row(project.clips, TRACK_IDS.main).map((c) => [c.ask, c.assetId, c.start, c.duration, c.duck]);
    const before = shape();
    const { work } = check(project);
    let res = generateReel(project, assets, { seed: "x", styleId: "oneTake", mode: "clips", clipIds: [work[1].id], reroll: { media: false, motion: true, transition: true } });
    project.clips = res.clips;
    expect(shape()).toEqual(before);
    project.ask = { ...project.ask!, challenge: { ...project.ask!.challenge!, pass: "Easy tha" } };
    res = generateReel(project, assets, { seed: "x", styleId: "oneTake", mode: "text" });
    project.clips = res.clips;
    expect(shape()).toEqual(before);
    expect(words(project, "name")).toContain("Easy tha");
    expect(words(project, "name").filter((t) => t === "Passed")).toHaveLength(1);
  });

  it("the planned part of the song is the part that is used", () => {
    const { project, assets } = setup({ song: 90 });
    project.style.songPart = "best";
    const w = plannedSongWindow(project, assets, "c1");
    make(project, assets);
    expect(project.generation!.songStart).toBeCloseTo(w.start, 2);
  });
});

describe("The end of a challenge", () => {
  const cut = { in: 4, out: 60 };
  it("is right after the last rep, or two seconds before the end of the cut", () => {
    expect(finishOf({ ...newChallenge(), taps: [10, 40] }, cut)).toEqual({ from: 34.5, result: 40.5, to: 42.9 });
    expect(finishOf(newChallenge(), cut)).toEqual({ from: 52, result: 58, to: 60 });
  });
  it("starts where the user says, at most ten seconds before", () => {
    expect(finishOf({ ...newChallenge(), finish: 55 }, cut).from).toBe(55);
    expect(finishOf({ ...newChallenge(), finish: 20 }, cut).from).toBe(48);
    expect(finishOf({ ...newChallenge(), finish: 59.9 }, cut).from).toBe(57);
  });
  it("no video, no plan", () => {
    expect(planChallenge(newChallenge(), [], {})).toBeNull();
    expect(counterParts({ ...newChallenge(), taps: [1] }, [], "x", cut)).toEqual([]);
  });
});

describe("The song under a clip that lowers it", () => {
  it("goes down and comes back fast", () => {
    const { project, assets } = setup();
    make(project, assets);
    const parts = quietParts(project.clips);
    expect(parts).toHaveLength(1);
    const { from, to, level } = parts[0];
    expect(songLevel(parts, from - 0.1)).toBe(1);
    expect(songLevel(parts, (from + to) / 2)).toBe(level);
    expect(songLevel(parts, to + 0.01)).toBe(1);
  });
});
