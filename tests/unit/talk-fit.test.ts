/** "AI Talk" reels follow their sound: trimmed, cropped, cut or exchanged, the AIs, the ball, the picture and the words stay matched. */
import { createCanvas } from "@napi-rs/canvas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { carrySpeakers, encodeLevels, hearVoice, LEVEL_HOP, newTalk, talkSound } from "@/lib/engine/ai-talk";
import { ballPlace } from "@/lib/engine/ai-talk-draw";
import { generateReel } from "@/lib/engine/generator";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import { cropKept, cropSound, cutTime, followTalk, keptParts, syncTalk, talkClips, talkIds, tightenTalk, union, without } from "@/lib/engine/talk-fit";
import { DEFAULT_TRANSFORM, type AiTalkVoice, type Asset, type Clip, type Project } from "@/lib/engine/types";

vi.mock("@/lib/client/api", () => ({ api: { saveProject: async () => ({ updatedAt: "" }), jobs: async () => [] }, ApiError: class extends Error {}, fileUrl: (k: string) => k, uploadFile: () => {} }));
import { cmd } from "@/lib/editor/commands";
import { useEditor } from "@/lib/editor/store";

void createCanvas;
/** A recording of `n` turns of 5 s (4.6 s talk), AI 1 first; every turn has its own syllables. */
function turns(id: string, n: number, who: AiTalkVoice["who"] = "both", seed = 1): AiTalkVoice {
  const level: number[] = [];
  let r = seed;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    let v = 0.6;
    for (let k = 0; k < 125; k++) {
      if (k % 4 === 0) v = 0.35 + 0.65 * rand();
      level.push(k < 115 ? v : 0);
    }
  }
  return { assetId: id, who, level: encodeLevels(level), parts: Array.from({ length: n }, (_, i) => ({ s: i * 5, e: i * 5 + 4.6, who: i % 2 ? "b" as const : "a" as const })), marked: false };
}

function reel(voices: AiTalkVoice[], together = false): { project: Project; assets: Record<string, Asset> } {
  const project = createProject("p", "t");
  const assets: Record<string, Asset> = { pic: { id: "pic", kind: "image", name: "pic", status: "ready", files: { original: "x" }, width: 1080, height: 1920 } as Asset };
  for (const v of voices) assets[v.assetId] = { id: v.assetId, kind: "audio", name: v.assetId, status: "ready", files: { original: v.assetId }, duration: v.level.length * LEVEL_HOP } as Asset;
  project.talk = { ...newTalk(), picture: "pic", voices, together };
  project.clips = make(project, assets);
  return { project: syncTalk(project), assets };
}
const make = (p: Project, assets: Record<string, Asset>) => generateReel(p, assets, { seed: "s", styleId: "simple", mode: "full", fresh: true }).clips;

/** Who is heard in each second: "1", "2", "3" (both) or "·". */
const who = (p: Pick<Project, "clips">) => {
  const ball = p.clips.find((c) => c.fx?.talk)!;
  const s = talkSound(ball.fx!.talk!.voices, p.clips);
  const long = Math.max(...p.clips.map((c) => c.start + c.duration));
  return Array.from({ length: Math.round(long) }, (_, i) => ((x) => (x.a > 0.2 ? (x.b > 0.2 ? "3" : "1") : x.b > 0.2 ? "2" : "·"))(s.at(i + 0.5))).join("");
};
const spans = (clips: Clip[], f: (c: Clip) => boolean) => clips.filter(f).map((c) => [c.start, Math.round((c.start + c.duration) * 1000) / 1000]);
/** The picture, the ball and both lines of text are all exactly this long. */
const whole = (clips: Clip[], long: number) => {
  const l = spans(clips, (c) => c.type !== "audio" && !c.caption);
  expect(l).toHaveLength(4);
  for (const x of l) expect(x).toEqual([0, long]);
};
const sound = (clips: Clip[]) => clips.filter((c) => c.type === "audio").sort((a, b) => a.start - b.start);

const S = () => useEditor.getState();
const open = (r: ReturnType<typeof reel>) => useEditor.setState({ project: r.project, assets: r.assets, past: [], future: [], txBase: null, selection: [], time: 0, snapping: false, rippleDelete: false });
const now = () => S().project!;
const audio = () => sound(now().clips);
const pic = () => now().clips.find((c) => c.type === "media")!;

describe("ranges", () => {
  it("joins and takes away", () => {
    expect(union([[5, 7], [0, 2], [2, 3]])).toEqual([[0, 3], [5, 7]]);
    expect(without([[0, 10]], [[0, 1], [4, 5], [9, 12]])).toEqual([[1, 4], [5, 9]]);
  });
});

describe("cutting an AI Talk reel on the timeline", () => {
  beforeEach(() => open(reel([turns("v", 4)])));

  it("starts whole", () => {
    expect(who(now())).toBe("11111222221111122222");
    whole(now().clips, 20);
  });

  it("the start of the sound trimmed by hand: no silent hole, and everything is as long as the talk", () => {
    const from = now().clips;
    const id = audio()[0].id;
    S().begin();
    cmd.trimTo(from, [id], "start", 1);
    cmd.trimTo(from, [id], "start", 3);
    expect(audio()[0].start).toBe(3); // under the finger until it is let go
    cmd.endTrim(from, [id], "start");
    expect(audio()[0]).toMatchObject({ start: 0, sourceIn: 3, duration: 17 });
    whole(now().clips, 17);
    expect(who(now())).toBe("11222221111122222");
    S().undo();
    expect(now().clips).toBe(from);
  });

  it("the end of the sound: the other rows follow while it is dragged, back and forth", () => {
    const from = now().clips;
    const id = audio()[0].id;
    S().begin();
    cmd.trimTo(from, [id], "end", -6);
    whole(now().clips, 14);
    cmd.trimTo(from, [id], "end", -2);
    whole(now().clips, 18);
    cmd.endTrim(from, [id], "end");
    whole(now().clips, 18);
    // And longer again.
    const short = now().clips;
    S().begin();
    cmd.trimTo(short, [id], "end", 5);
    cmd.endTrim(short, [id], "end");
    whole(now().clips, 20);
  });

  it("the picture trimmed: the same moments go from the talk", () => {
    for (const edge of ["start", "end"] as const) {
      open(reel([turns("v", 4)]));
      const from = now().clips;
      S().begin();
      cmd.trimTo(from, [pic().id], edge, edge === "start" ? 3 : -3);
      cmd.endTrim(from, [pic().id], edge);
      whole(now().clips, 17);
      expect(audio()[0]).toMatchObject({ start: 0, sourceIn: edge === "start" ? 3 : 0, duration: 17 });
      expect(who(now())).toBe(edge === "start" ? "11222221111122222" : "11111222221111122");
    }
  });

  it("“Cut before the line” with nothing selected", () => {
    S().setTime(6);
    cmd.trimMainAtPlayhead("start");
    whole(now().clips, 14);
    expect(who(now())).toBe("22221111122222");
  });

  it("a middle piece split and deleted, on the sound or on the picture", () => {
    for (const on of ["audio", "media"]) {
      open(reel([turns("v", 4)]));
      S().setTime(5);
      cmd.splitAtPlayhead();
      S().setTime(10);
      cmd.splitAtPlayhead();
      expect(now().clips.filter((c) => c.type === "text" || c.fx)).toHaveLength(3); // the title and the ball aren't split
      S().select([now().clips.find((c) => c.type === on && c.start === 5)!.id]);
      cmd.deleteSelected();
      expect(who(now())).toBe("111111111122222");
      expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 0, 5], [5, 10, 10]]);
      expect(Math.max(...spans(now().clips, (c) => c.type === "media").map((x) => x[1]))).toBe(15);
      for (const x of spans(now().clips, (c) => c.type === "text" || !!c.fx)) expect(x).toEqual([0, 15]);
    }
  });

  it("“Delete, leave gap” leaves the gap", () => {
    S().setTime(5);
    cmd.splitAtPlayhead();
    S().select([audio()[0].id]);
    cmd.deleteSelected("gap");
    expect(audio()[0].start).toBe(5);
    whole(now().clips.filter((c) => c.type !== "media").concat({ ...pic(), start: 0, duration: 20 }), 20);
  });

  it("deleting the only picture, or all of the sound, takes only that", () => {
    S().select([pic().id]);
    cmd.deleteSelected();
    expect(audio()[0].duration).toBe(20);
    open(reel([turns("v", 4)]));
    S().select([audio()[0].id]);
    cmd.deleteSelected();
    expect(pic().duration).toBe(20);
  });

  it("captions keep to their words", () => {
    const text = { ...now().clips.find((c) => c.text)!.text!, content: "one two three four", words: [{ s: 0, e: 0.5 }, { s: 0.5, e: 1 }, { s: 1, e: 1.5 }, { s: 1.5, e: 2 }] };
    const cap = (start: number) => makeClip({ trackId: TRACK_IDS.text, type: "text", caption: true, start, duration: 2, text });
    S().setClips((clips) => [...clips, cap(2), cap(8), cap(0.5)]);
    cmd.cropSound(audio()[0].id, 3, 20);
    const caps = now().clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
    expect(caps.map((c) => [c.start, c.duration, c.text!.content])).toEqual([[0, 1, "three four"], [5, 2, "one two three four"]]);
    expect(caps[0].text!.words).toEqual([{ s: 0, e: 0.5 }, { s: 0.5, e: 1 }]);
  });

  it("the user's own video over the picture: trimming or deleting it leaves the talk alone", () => {
    S().set({ assets: { ...S().assets, film: { id: "film", kind: "video", name: "film", status: "ready", files: { original: "f" }, duration: 9, width: 10, height: 10 } as Asset } });
    cmd.insertAsset(S().assets.film, 5);
    const film = () => now().clips.find((c) => c.assetId === "film")!;
    const from = now().clips;
    S().begin();
    cmd.trimTo(from, [film().id], "end", -2);
    cmd.endTrim(from, [film().id], "end");
    expect(audio()[0]).toMatchObject({ start: 0, duration: 20 });
    expect(Math.max(...spans(now().clips, (c) => c.type === "media").map((x) => x[1]))).toBe(20);
    S().select([film().id]);
    cmd.deleteSelected();
    expect(audio()[0]).toMatchObject({ start: 0, duration: 20 });
    const row = now().clips.filter((c) => c.type === "media").sort((a, b) => a.start - b.start);
    expect(row[0].start + row[0].duration).toBeCloseTo(row[1].start, 2);
    expect(row[1].start + row[1].duration).toBe(20);
  });

  it("moved later: the reel is as long as the talk; other reels are left alone", () => {
    S().select([audio()[0].id]);
    cmd.nudge(2);
    expect(audio()[0].start).toBe(2);
    whole(now().clips, 22);
    const p = { ...now(), talk: null };
    useEditor.setState({ project: p });
    cmd.nudge(1);
    expect(pic().duration).toBe(22);
  });
});

describe("two recordings", () => {
  it("one after the other: the second moves up", () => {
    open(reel([turns("x", 2, "a"), turns("y", 2, "b", 9)]));
    expect(who(now())).toBe("11111111112222222222");
    cmd.cropSound(audio()[0].id, 0, 6);
    expect(who(now())).toBe("1111112222222222");
    whole(now().clips, 16);
    cmd.cropSound(audio()[1].id, 4, 10);
    whole(now().clips, 12);
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 0, 6], [6, 4, 6]]);
    // Opened up again at its start: the first one stays.
    cmd.cropSound(audio()[1].id, 0, 10);
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 0, 6], [6, 0, 10]]);
    whole(now().clips, 16);
  });

  it("the same talk: both are cropped, so they stay beside each other; trimming one leaves the other", () => {
    open(reel([turns("x", 4, "a"), turns("y", 4, "b", 9)], true));
    cmd.cropSound(audio()[0].id, 3, 15);
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 3, 12], [0, 3, 12]]);
    whole(now().clips, 12);
    cmd.cropSound(audio()[0].id, 0, 20);
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 0, 20], [0, 0, 20]]);
    whole(now().clips, 20);
    const from = now().clips;
    S().begin();
    cmd.trimTo(from, [audio()[0].id], "start", 4);
    cmd.endTrim(from, [audio().find((c) => c.sourceIn === 4)!.id], "start");
    expect(audio().map((c) => [c.start, c.sourceIn]).sort()).toEqual([[0, 0], [4, 4]]);
    whole(now().clips, 20);
    // Made again with a new title: still beside each other.
    S().update((d) => void ((d.talk!.title = "new"), (d.talk!.laid = "")));
    expect(sound(make(now(), S().assets)).map((c) => [c.start, c.sourceIn]).sort()).toEqual([[0, 0], [4, 4]]);
  });
});

describe("cropping a sound", () => {
  beforeEach(() => open(reel([turns("v", 4)])));

  it("to another part, and back to all of it", () => {
    const id = audio()[0].id;
    cmd.cropSound(id, 5, 10);
    expect(who(now())).toBe("22222");
    whole(now().clips, 5);
    cmd.cropSound(id, 12, 18); // nothing in common with the part before
    expect(audio()[0]).toMatchObject({ id, start: 0, sourceIn: 12, duration: 6 });
    whole(now().clips, 6);
    expect(who(now())).toBe("111222");
    cmd.cropSound(id, 0, 99);
    whole(now().clips, 20);
    expect(who(now())).toBe("11111222221111122222");
  });

  it("another reel's sound keeps its place and stops at the next one", () => {
    const a = makeClip({ trackId: TRACK_IDS.audio2, type: "audio", assetId: "v", start: 4, duration: 5 });
    const b = makeClip({ trackId: TRACK_IDS.audio2, type: "audio", assetId: "v", start: 12, duration: 5 });
    const out = cropSound([a, b], a.id, 6, 20, S().assets, new Set());
    expect(out[0]).toMatchObject({ start: 4, sourceIn: 6, duration: 8 });
    expect(out[1]).toBe(b);
    expect(cropSound([{ ...a, locked: true }], a.id, 1, 2, {}, new Set())[0].sourceIn).toBe(0);
  });
});

describe("the setup remembers the cuts", () => {
  beforeEach(() => open(reel([turns("v", 4)])));

  it("making the reel again keeps what was cut; “all of it” in the setup brings it back", () => {
    S().setTime(5);
    cmd.splitAtPlayhead();
    S().setTime(10);
    cmd.splitAtPlayhead();
    S().select([audio()[1].id]);
    cmd.deleteSelected();
    S().update((d) => void (d.clips.find((c) => c.type === "audio")!.volume = 0.5));
    expect(now().talk!.voices[0].keep).toEqual([[0, 5], [10, 20]]);
    S().update((d) => void (d.talk!.title = "Another title"));
    expect(S().generate({ mode: "full", fresh: true, seed: "z" })).toBe(true);
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration, c.volume])).toEqual([[0, 0, 5, 0.5], [5, 10, 10, 1]]);
    whole(now().clips, 15);
    // Changed in the setup: laid out anew.
    S().update((d) => void (d.talk!.voices[0].keep = cropKept(keptParts(d.talk!.voices[0] as AiTalkVoice, 20), 2, 18)));
    S().generate({ mode: "full", fresh: true, seed: "z" });
    expect(audio().map((c) => [c.start, c.sourceIn, c.duration])).toEqual([[0, 2, 3], [3, 10, 8]]);
    whole(now().clips, 11);
    S().update((d) => void delete d.talk!.voices[0].keep);
    S().generate({ mode: "full", fresh: true, seed: "z" });
    whole(now().clips, 20);
  });

  it("keeps parts sensible", () => {
    expect(keptParts({}, 20)).toEqual([[0, 20]]);
    expect(keptParts({ keep: [[-1, 4], [19, 30]] }, 20)).toEqual([[0, 4], [19, 20]]);
    expect(cropKept([[0, 5], [10, 20]], 6, 9)).toEqual([[6, 9]]);
    expect(cropKept([[3, 5], [10, 12]], 0, 20)).toEqual([[0, 5], [10, 20]]);
  });

  it("a reel from an older version is understood, and its holes are closed by “Match again”", () => {
    const p = now();
    const a = audio()[0];
    // As 1.0.61 left it: the sound trimmed at both ends, the rest as long as before.
    const old: Project = { ...p, talk: { ...p.talk!, laid: undefined, voices: p.talk!.voices.map((v) => ({ ...v, keep: undefined })) }, clips: p.clips.map((c) => (c === a ? { ...a, start: 3, sourceIn: 3, duration: 11 } : c.fx?.talk ? { ...c, fx: { ...c.fx, talk: { ...c.fx.talk, picture: undefined } } } : c)) };
    const seen = syncTalk(old);
    expect(seen.talk!.voices[0].keep).toEqual([[3, 14]]);
    expect(seen.clips.find((c) => c.fx?.talk)!.fx!.talk!.picture).toBe("pic");
    expect(syncTalk(seen)).toBe(seen);
    const out = tightenTalk(seen.clips, talkIds(seen));
    whole(out, 11);
    expect(who({ clips: out })).toBe("11222221111");
  });
});

describe("a recording that was cut in another app", () => {
  const RATE = 16000;
  /** Two voices that sound alike: the app can't tell them apart, the user marked them. */
  const samples = (() => {
    let r = 7;
    const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const out = new Float32Array(24 * RATE);
    let ph = 0;
    let v = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      if (i % 2400 === 0) v = 0.05 + 0.3 * rand();
      ph += 140 / RATE;
      out[i] = t % 4 < 3.4 ? v * (Math.sin(2 * Math.PI * ph) + 0.5 * Math.sin(4 * Math.PI * ph)) : 0;
    }
    return out;
  })();
  const old = (() => {
    const h = hearVoice(samples, RATE);
    expect(h.sure).toBe(false);
    return { assetId: "old", who: "both" as const, level: h.level, parts: h.parts.map((p) => ({ ...p, who: Math.floor(p.s / 4) % 2 ? ("b" as const) : ("a" as const) })), marked: true };
  })();
  const at = (parts: AiTalkVoice["parts"], t: number) => parts.find((p) => t >= p.s && t < p.e)?.who;

  it("takes over who talks: the start gone, and a piece from the middle", () => {
    // 5.03 s off the start, and 12-16 s (AI 2) taken out.
    const cut = Float32Array.from([...samples.slice(5.03 * RATE, 12 * RATE), ...samples.slice(16 * RATE, 24 * RATE)].map((x) => x * 0.6));
    const got = carrySpeakers([old], hearVoice(cut, RATE))!;
    expect(got.who).toBe("both");
    expect([1, 4, 8, 12].map((t) => at(got.parts, t))).toEqual(["b", "a", "a", "b"]);
  });

  it("isn't fooled by another talk", () => {
    const other = turns("n", 4, "both", 77);
    expect(carrySpeakers([old], other)).toBeNull();
    expect(carrySpeakers([], other)).toBeNull();
  });

  it("one file per AI: the piece belongs to the same AI", () => {
    const got = carrySpeakers([{ ...old, who: "b" }, turns("x", 4, "a")], hearVoice(samples.slice(4 * RATE, 14 * RATE), RATE));
    expect(got!.who).toBe("b");
  });
});

describe("the ball lies on the picture", () => {
  it("a picture that is moved, zoomed or shown in another shape takes it along", () => {
    const r = reel([turns("v", 2)]);
    const ball = r.project.clips.find((c) => c.fx?.talk)!;
    const place = (change: Partial<Clip>, W = 1080, H = 1920) => ballPlace(ball, 1, r.project.clips.map((c) => (c.type === "media" ? { ...c, ...change } : c)), r.assets, W, H);
    const { x, y, size } = ball.fx!.talk!;
    expect(place({}).x).toBeCloseTo(x, 6);
    expect(place({}).y).toBeCloseTo(y, 6);
    expect(place({}).size).toBeCloseTo(size, 6);
    const zoomed = place({ transform: { ...DEFAULT_TRANSFORM, x: 0.1, scaleX: 2, scaleY: 2 } });
    expect(zoomed.x).toBeCloseTo(x + 0.1, 6);
    expect(zoomed.y).toBeCloseTo(0.5 + (y - 0.5) * 2, 6);
    expect(zoomed.size).toBeCloseTo(size * 2, 6);
    // Square: the tall picture's top and bottom are cut off.
    expect(place({}, 1080, 1080).y).toBeCloseTo(0.5 + ((y - 0.5) * 1920) / 1080, 6);
    // Another picture put there, or none: it stays.
    expect(place({ assetId: "v" })).toEqual({ x, y, size });
  });
});

it("cutting time doesn't touch what lies before it", () => {
  const c = makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: 1, duration: 1, fx: { kind: "flash", intensity: 1 } });
  expect(cutTime([c], [[5, 6]], new Set())[0]).toBe(c);
  expect(followTalk([c], [c], new Set(), { how: "cut" })).toEqual([c]);
  expect(talkClips([c], new Set(["v"]))).toEqual([]);
});
