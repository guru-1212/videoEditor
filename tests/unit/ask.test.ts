import { describe, expect, it } from "vitest";
import { listSeconds, newAsk, openingEnd } from "@/lib/engine/ask";
import { generateReel } from "@/lib/engine/generator";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { deleteAndRefit, moveAndRefit, refitContext, trimAndRefit } from "@/lib/engine/refit";
import { chatPieces, talkParts } from "@/lib/engine/talk";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import { parseWorkout } from "@/lib/engine/workout-text";
import type { Clip, Project } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const row = (clips: Clip[], track: string) => clips.filter((c) => c.trackId === track).sort((a, b) => a.start - b.start);
const end = (c: Clip) => c.start + c.duration;

function setup(o: { song?: number } = {}) {
  const assets = fakeAssets(0, 5);
  for (const a of Object.values(assets)) Object.assign(a, { duration: 20, hasAudio: true });
  const { project } = fakeProject({ assets, duration: o.song ?? 60 });
  assets.chat = { ...assets.asset0, id: "chat", name: "chat", duration: 30 };
  project.media = project.media.filter((m) => m.assetId !== "chat");
  project.media.forEach((m, i) => (m.cut = { in: 5 + i, out: 9.6 + i }));
  project.ask = {
    ...newAsk(12),
    chat: { assetId: "chat", tight: true, cut: { in: 2, out: 14 }, talk: [[0, 5], [7, 9], [12, 20]] },
    exercises: parseWorkout("1. Shoulder press 4x10\n2. Lateral raise 3x12\n3. Front raise 3x12\n4. Shrugs 4x15\n5. Plank 45 sec"),
  };
  project.style.presetId = "oneTake";
  return { project, assets };
}
const make = (p: Project, assets: ReturnType<typeof setup>["assets"], seed = "a1") => {
  const res = generateReel(p, assets, { seed, styleId: p.style.presetId, mode: "full" });
  p.clips = res.clips;
  p.generation = res.generation;
  return res;
};
const workoutOf = (clips: Clip[]) => row(clips, TRACK_IDS.main).filter((c) => !c.ask);

/** The rules every "Ask ChatGPT" timeline keeps, also after edits. */
function check(p: Project) {
  const main = row(p.clips, TRACK_IDS.main);
  for (let i = 1; i < main.length; i++) expect(main[i].start).toBeCloseTo(end(main[i - 1]), 2);
  expect(main[0].start).toBe(0);
  const music = row(p.clips, TRACK_IDS.music);
  expect(music).toHaveLength(1);
  const start = openingEnd(p.clips);
  expect(music[0].start).toBeCloseTo(start, 2);
  expect(end(music[0])).toBeCloseTo(end(main[main.length - 1]), 1);
  const beats = timelineBeats(p).map((b) => b.t);
  for (const c of workoutOf(p.clips).slice(1)) expect(beats.some((b) => Math.abs(b - c.start) < 0.03), `cut at ${c.start}`).toBe(true);
}

describe("Ask ChatGPT reel", () => {
  it("hook, talk, list, then the song with one piece per exercise in list order", () => {
    const { project, assets } = setup();
    make(project, assets);
    check(project);
    const main = row(project.clips, TRACK_IDS.main);
    expect(main.map((c) => c.ask ?? "workout")).toEqual(["hook", "chat", "chat", "chat", "list", ...Array(5).fill("workout")]);
    // The talk: the picked part, without its gaps, with its own sound.
    const chat = main.filter((c) => c.ask === "chat");
    expect(chat.map((c) => [c.sourceIn, c.duration])).toEqual([[2, 3], [7, 2], [12, 2]]);
    expect(chat.every((c) => c.volume === 1)).toBe(true);
    expect(main.filter((c) => c.ask === "list" || !c.ask).every((c) => c.volume === 0)).toBe(true);
    // The exercises: in order, from where they were cut, nearly all of the cut.
    const w = workoutOf(project.clips);
    expect(w.map((c) => c.assetId)).toEqual(project.media.map((m) => m.assetId));
    w.forEach((c, i) => {
      expect(c.sourceIn).toBeCloseTo(5 + i, 2);
      expect(c.duration).toBeGreaterThan(3.9);
      expect(c.duration).toBeLessThan(4.7);
    });
  });

  it("nothing of the music or its effects is on the opening, and a flash starts the workout", () => {
    const { project, assets } = setup();
    make(project, assets);
    const at = openingEnd(project.clips);
    for (const c of project.clips) if (!c.ask) expect(c.start, c.label).toBeGreaterThanOrEqual(at - 0.01);
    expect(row(project.clips, TRACK_IDS.fx)[0]).toMatchObject({ start: at, fx: { kind: "flash" } });
  });

  it("words: day, list, a name on every exercise and the question at the end", () => {
    const { project, assets } = setup();
    make(project, assets);
    const text = (ask: string) => row(project.clips, TRACK_IDS.text).filter((c) => c.ask === ask).map((c) => c.text!.content);
    expect(text("hook")).toEqual(["Day 12"]);
    expect(text("list")).toEqual(["Today's workout", "1.  Shoulder press  4×10", "2.  Lateral raise  3×12", "3.  Front raise  3×12", "4.  Shrugs  4×15", "5.  Plank  45 sec"]);
    expect(text("name")).toContain("2/5  ·  3×12");
    expect(text("name").filter((t) => !t.includes("/"))).toEqual(project.ask!.exercises.map((e) => e.name));
    expect(text("end")).toEqual([project.ask!.endText]);
    const last = Math.max(...row(project.clips, TRACK_IDS.main).map(end));
    for (const c of row(project.clips, TRACK_IDS.text)) expect(end(c)).toBeLessThanOrEqual(last + 0.01);
  });

  it("making it again keeps an opening edited by hand, until what it is made from changes", () => {
    const { project, assets } = setup();
    make(project, assets);
    const chat = row(project.clips, TRACK_IDS.main).filter((c) => c.ask === "chat");
    project.clips = deleteAndRefit(project.clips, [chat[1].id], refitContext(project, assets));
    check(project);
    make(project, assets, "a2");
    check(project);
    expect(row(project.clips, TRACK_IDS.main).filter((c) => c.ask === "chat")).toHaveLength(2);
    project.ask = { ...project.ask!, chat: { ...project.ask!.chat!, cut: { in: 2, out: 10 } } };
    make(project, assets, "a2");
    check(project);
    expect(row(project.clips, TRACK_IDS.main).filter((c) => c.ask === "chat").map((c) => c.duration)).toEqual([3, 2]);
  });

  it("the user's own text stays on the opening and on the workout", () => {
    const { project, assets } = setup();
    make(project, assets);
    const at = openingEnd(project.clips);
    const mine = (start: number) => makeClip({ trackId: TRACK_IDS.text, type: "text", start, duration: 1, label: "mine" });
    project.clips = [...project.clips, mine(2), mine(at + 3)];
    make(project, assets, "a3");
    expect(row(project.clips, TRACK_IDS.text).filter((c) => c.label === "mine").map((c) => c.start)).toEqual([2, expect.closeTo(at + 3, 2)]);
  });

  it("trimming, deleting and reordering in the talk moves the song and the workout along", () => {
    const { project, assets } = setup();
    make(project, assets);
    const before = openingEnd(project.clips);
    const w = workoutOf(project.clips).map((c) => c.duration);
    const chat = row(project.clips, TRACK_IDS.main).filter((c) => c.ask === "chat");
    project.clips = trimAndRefit(project.clips, chat[0].id, "end", chat[0].start + 2, refitContext(project, assets));
    expect(openingEnd(project.clips)).toBeCloseTo(before - 1, 2);
    check(project);
    project.clips = moveAndRefit(project.clips, [chat[2].id], 1, refitContext(project, assets));
    expect(row(project.clips, TRACK_IDS.main)[1].id).toBe(chat[2].id);
    check(project);
    project.clips = deleteAndRefit(project.clips, chat.map((c) => c.id), refitContext(project, assets));
    check(project);
    expect(workoutOf(project.clips).map((c) => c.duration)).toEqual(w);
    // The list's words are still on the list.
    const list = row(project.clips, TRACK_IDS.main).find((c) => c.ask === "list")!;
    for (const t of row(project.clips, TRACK_IDS.text).filter((c) => c.ask === "list")) {
      expect(t.start).toBeGreaterThanOrEqual(list.start - 0.01);
      expect(end(t)).toBeLessThanOrEqual(end(list) + 0.01);
    }
  });

  it("deleting some talk and an exercise together keeps the workout on the beats", () => {
    const { project, assets } = setup();
    make(project, assets);
    const main = row(project.clips, TRACK_IDS.main);
    project.clips = deleteAndRefit(project.clips, [main[1].id, main[6].id], refitContext(project, assets));
    check(project);
    expect(workoutOf(project.clips)).toHaveLength(4);
  });

  it("regenerating clips or a section never swaps an exercise", () => {
    const { project, assets } = setup();
    make(project, assets);
    const w = workoutOf(project.clips);
    for (const opts of [{ mode: "clips" as const, clipIds: [w[1].id], reroll: { media: true, motion: true, transition: true } }, { mode: "section" as const, range: [w[1].start, w[3].start] as [number, number] }]) {
      const res = generateReel(project, assets, { seed: "z", styleId: "oneTake", ...opts });
      expect(workoutOf(res.clips).map((c) => [c.assetId, c.start, c.sourceIn])).toEqual(w.map((c) => [c.assetId, c.start, c.sourceIn]));
      expect(res.clips.filter((c) => c.ask)).toHaveLength(project.clips.filter((c) => c.ask).length);
    }
  });

  it("works with only the gym clips, without a song, and says so when the song is too short", () => {
    const bare = setup();
    bare.project.ask = { ...newAsk(1), hook: false, showDay: false };
    make(bare.project, bare.assets);
    check(bare.project);
    expect(openingEnd(bare.project.clips)).toBe(0);

    const silent = setup();
    Object.assign(silent.project, { audioAssetId: null, analysis: null, beats: [] });
    make(silent.project, silent.assets);
    expect(workoutOf(silent.project.clips)).toHaveLength(5);

    const short = setup({ song: 12 });
    expect(make(short.project, short.assets).warnings.join()).toMatch(/song is shorter/);
  });

  it("clips nobody cut get about five seconds each", () => {
    const { project, assets } = setup();
    project.media.forEach((m) => delete m.cut);
    make(project, assets);
    for (const c of workoutOf(project.clips)) expect(c.duration).toBeLessThan(5.2);
    check(project);
  });

  it("an own picture replaces the card", () => {
    const { project, assets } = setup();
    assets.pic = { ...assets.asset0, id: "pic", kind: "image", duration: undefined };
    project.ask!.listImage = "pic";
    make(project, assets);
    expect(row(project.clips, TRACK_IDS.main).find((c) => c.ask === "list")!.assetId).toBe("pic");
    expect(project.clips.some((c) => c.ask === "list" && c.type === "text")).toBe(false);
  });

  it("gives time to read the list", () => {
    expect(listSeconds(1)).toBe(2);
    expect(listSeconds(5)).toBeCloseTo(2.7, 1);
    expect(listSeconds(8)).toBe(3.5);
  });
});

describe("reading ChatGPT's answer", () => {
  const list = (s: string) => parseWorkout(s).map((e) => (e.detail ? `${e.name} | ${e.detail}` : e.name));
  it.each([
    ["markdown", "Great! Here's your shoulder workout:\n\n1. **Shoulder Press** – 4 sets of 8-10 reps\n2. **Lateral Raise** – 3 sets × 12 reps\n3. **Plank** – 3 x 45 seconds\n\nLet me know if you want more! 💪", ["Shoulder Press | 4×8-10", "Lateral Raise | 3×12", "Plank | 3×45 sec"]],
    ["nested", "### Back & Biceps\n1. Lat Pulldown\n   - 4 sets of 10\n2. Hammer Curl\n   - 3 sets of 12", ["Lat Pulldown | 4×10", "Hammer Curl | 3×12"]],
    ["one line", "Today do: Squats 4x10, Lunges 3x12 and Calf raises 3x20.", ["Squats | 4×10", "Lunges | 3×12", "Calf raises | 3×20"]],
    ["numbered in one line", "1. Squat 4x10 2. Lunge 3x12", ["Squat | 4×10", "Lunge | 3×12"]],
    ["names only", "Bench press\nIncline press\nCable fly", ["Bench press", "Incline press", "Cable fly"]],
    ["hindi", "आज कंधे करो:\n१. शोल्डर प्रेस ४ सेट १० रेप\n२. लेटरल रेज ३ सेट १२ रेप", ["शोल्डर प्रेस | 4×10", "लेटरल रेज | 3×12"]],
    ["marathi", "1) शोल्डर प्रेस - 4 सेट 10 वेळा\n2) प्लँक - 30 सेकंद", ["शोल्डर प्रेस | 4×10", "प्लँक | 30 sec"]],
    ["explained", "• Deadlift – 4x6 – keep your back straight\n• Pull-ups (wide grip) – 3x8", ["Deadlift | 4×6", "Pull-ups | 3×8"]],
    ["empty", "  \n ", []],
  ])("%s", (_n, text, want) => expect(list(text)).toEqual(want));
});

describe("the talking parts", () => {
  const rate = 16000;
  /** Speech-like bursts over a quiet room. */
  const sound = (secs: number, talk: [number, number][], noise = 0.004, voice = 0.2) =>
    Float32Array.from({ length: secs * rate }, (_, i) => {
      const t = i / rate;
      const on = talk.some(([a, b]) => t >= a && t < b);
      return Math.sin(i * 0.13) * (on ? voice : noise);
    });
  it("finds them, keeps short pauses and gives each a little room", () => {
    const parts = talkParts(sound(10, [[1, 2], [2.3, 3], [6, 8]]), rate);
    expect(parts).toHaveLength(2);
    expect(parts[0][0]).toBeCloseTo(0.86, 1);
    expect(parts[0][1]).toBeCloseTo(3.14, 1);
    expect(parts[1][0]).toBeCloseTo(5.86, 1);
  });
  it("a quiet second voice counts too", () => {
    const s = sound(10, [[1, 4]]);
    const quiet = sound(10, [[6, 8]], 0, 0.05);
    expect(talkParts(s.map((v, i) => v + quiet[i]), rate)).toHaveLength(2);
  });
  it("silence gives nothing; talk (or noise) all the way through is kept whole", () => {
    expect(talkParts(new Float32Array(rate * 3), rate)).toEqual([]);
    expect(talkParts(sound(4, [[0, 4]]), rate)).toEqual([[0, 4]]);
  });
  it("plays the picked part, whole when gaps stay", () => {
    const { project, assets } = setup();
    const chat = project.ask!.chat!;
    expect(chatPieces({ ...chat, tight: false }, assets.chat)).toEqual([[2, 14]]);
    expect(chatPieces({ ...chat, talk: [] }, assets.chat)).toEqual([[2, 14]]);
  });
});
