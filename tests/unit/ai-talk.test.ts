import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { encodeLevels, hearVoice, LEVEL_HOP, levelAt, looksTogether, markSpeaker, newTalk, speakerAt, talkSound } from "@/lib/engine/ai-talk";
import { edgeColor, framePicture } from "@/lib/engine/ai-talk-draw";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { projectDuration, renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { generateReel } from "@/lib/engine/generator";
import { createProject, makeClip, TRACK_IDS } from "@/lib/engine/project";
import { splitClip } from "@/lib/engine/timeline-ops";
import type { AiTalkVoice, Asset, Project } from "@/lib/engine/types";
import { projectAssetIds } from "@/lib/local/backup";

const RATE = 16000;
/** A made-up voice: a buzz at `hz` in syllables. Each turn is [pitch, seconds of talk, seconds of pause after it]. */
function voices(turns: [number, number, number][], noise = 0.001): Float32Array {
  const out: number[] = [];
  let ph = 0;
  let r = 1;
  for (const [hz, talk, pause] of turns) {
    for (let i = 0; i < Math.round((talk + pause) * RATE); i++) {
      const t = i / RATE;
      let v = 0;
      if (hz && t < talk) {
        ph += (hz * (1 + 0.04 * Math.sin(t * 7))) / RATE;
        const syl = 0.35 + 0.65 * Math.abs(Math.sin(t * Math.PI * 2.5));
        for (let h = 1; h < 12; h++) v += Math.sin(2 * Math.PI * ph * h) / h;
        v *= 0.25 * syl;
      }
      r = (r * 16807) % 2147483647;
      out.push(v + (r / 2147483647 - 0.5) * noise);
    }
  }
  return Float32Array.from(out);
}
const LOW = 115;
const HIGH = 200;

const surface = (width: number, height: number): Surface => {
  const canvas = createCanvas(width, height) as never;
  return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
};

function reel(list: { who: AiTalkVoice["who"]; samples: Float32Array }[], together = false) {
  const project: Project = createProject("p", "t");
  const assets: Record<string, Asset> = {};
  const asset = (id: string, kind: Asset["kind"], more: Partial<Asset>) => (assets[id] = { id, kind, name: id, status: "ready", files: { original: `assets/${id}/o` }, ...more } as Asset);
  asset("pic", "image", { width: 1080, height: 1920 });
  const talk = { ...newTalk(), picture: "pic", together, title: "Will AI take our jobs?" };
  list.forEach(({ who, samples }, i) => {
    asset(`v${i}`, "audio", { duration: samples.length / RATE });
    const h = hearVoice(samples, RATE);
    talk.voices.push({ assetId: `v${i}`, who, level: h.level, parts: h.parts });
  });
  project.talk = talk;
  return { project, assets };
}
const make = (r: ReturnType<typeof reel>, more = {}) => {
  r.project.clips = generateReel(r.project, r.assets, { seed: "s", styleId: "simple", mode: "full", fresh: true, ...more }).clips;
  return r.project.clips;
};

describe("listening to a recording", () => {
  it("is 0 in the pauses and high where someone talks", () => {
    const h = hearVoice(voices([[LOW, 2, 1.5], [LOW, 2, 1]]), RATE);
    const v = { level: h.level };
    expect(levelAt(v, 1)).toBeGreaterThan(0.6);
    expect(levelAt(v, 3)).toBeLessThan(0.02);
    expect(levelAt(v, 4.5)).toBeGreaterThan(0.6);
    expect(levelAt(v, 99)).toBe(0);
    expect(levelAt(v, -1)).toBe(0);
    expect(h.parts.map((p) => [Math.round(p.s * 2) / 2, Math.round(p.e * 2) / 2])).toEqual([[0, 2], [3.5, 5.5]]);
  });

  it("hears a quiet recording as well as a loud one, and nothing in a silent one", () => {
    const loud = voices([[LOW, 2, 1]]);
    const quiet = hearVoice(loud.map((x) => x * 0.05), RATE);
    expect(levelAt(quiet, 1)).toBeGreaterThan(0.6);
    expect(hearVoice(voices([[0, 3, 0]]), RATE).parts).toEqual([]);
    expect(hearVoice(new Float32Array(0), RATE).parts).toEqual([]);
  });

  it("tells a low and a high voice apart; the first one is AI 1", () => {
    const turns: [number, number, number][] = [[HIGH, 2, 0.5], [LOW, 1.5, 0.5], [HIGH, 1, 0.4], [HIGH, 1.2, 0.5], [LOW, 2, 0.3]];
    const h = hearVoice(voices(turns), RATE);
    expect(h.sure).toBe(true);
    expect(h.parts.map((p) => p.who).join("")).toBe("abaab");
  });

  it("says so when the voices sound alike, instead of guessing", () => {
    const h = hearVoice(voices([[150, 2, 0.5], [156, 2, 0.5], [150, 2, 0.5]]), RATE);
    expect(h.sure).toBe(false);
    expect(new Set(h.parts.map((p) => p.who))).toEqual(new Set(["a"]));
  });

  it("knows two recordings of one talk from two that follow each other", () => {
    const v = (turns: [number, number, number][]): AiTalkVoice => ({ assetId: "x", who: "a", ...hearVoice(voices(turns), RATE) });
    const a = v([[LOW, 2, 3], [LOW, 2, 3]]);
    const b = v([[0, 2.5, 0], [HIGH, 2, 3], [HIGH, 2, 0.5]]);
    expect(looksTogether(a, b)).toBe(true);
    expect(looksTogether(a, a)).toBe(false);
    expect(looksTogether(a, v([[HIGH, 3, 0.2]]))).toBe(false);
  });
});

describe("marking who talks", () => {
  const parts: AiTalkVoice["parts"] = [
    { s: 0, e: 3, who: "a" },
    { s: 3.5, e: 6, who: "a" },
    { s: 6.4, e: 9, who: "a" },
    { s: 9.5, e: 12, who: "b" },
  ];
  it("changes the part that just started and those after it, up to the next change", () => {
    expect(markSpeaker(parts, 3.9, "b").map((p) => p.who).join("")).toBe("abbb");
    expect(markSpeaker(markSpeaker(parts, 3.9, "b"), 6.8, "a").map((p) => p.who).join("")).toBe("abaa");
    // Pressing along with the talk gives every turn its own AI.
    const live = ([[3.8, "b"], [6.7, "a"], [9.8, "b"]] as const).reduce((x, [t, who]) => markSpeaker(x, t, who), parts);
    expect(live.map((p) => p.who).join("")).toBe("abab");
  });
  it("cuts a part when pressed in the middle of it (a little earlier: people press late)", () => {
    const m = markSpeaker(parts, 2, "b");
    expect(m[0]).toEqual({ s: 0, e: 1.7, who: "a" });
    expect(m[1]).toEqual({ s: 1.7, e: 3, who: "b" });
    expect(m.map((p) => p.who).join("")).toBe("abbbb");
  });
  it("in a pause it means the next part; nothing changes when it is right already, or empty", () => {
    expect(markSpeaker(parts, 3.4, "b").map((p) => p.who).join("")).toBe("abbb");
    expect(markSpeaker(parts, 1, "a")).toEqual(parts);
    expect(markSpeaker([], 1, "b")).toEqual([]);
  });
  it("in a pause the last speaker still counts", () => {
    expect(speakerAt({ who: "both", parts }, 9.2)).toBe("a");
    expect(speakerAt({ who: "both", parts }, 9.6)).toBe("b");
    expect(speakerAt({ who: "b", parts }, 1)).toBe("b");
  });
});

describe('"AI Talk" reel', () => {
  const talk = voices([[LOW, 2, 0.6], [HIGH, 2, 0.6], [LOW, 1.5, 0.5]]);

  it("is the whole recording over one picture, with the ball and the title; nothing is cut", () => {
    const r = reel([{ who: "both", samples: talk }]);
    const clips = make(r);
    const long = Math.round((talk.length / RATE) * 1000) / 1000;
    expect(projectDuration({ clips })).toBeCloseTo(long, 2);
    for (const c of clips) expect(c).toMatchObject({ start: 0, duration: long, sourceIn: 0, speed: 1 });
    expect(clips.filter((c) => c.trackId === TRACK_IDS.main)).toHaveLength(1);
    expect(clips.filter((c) => c.type === "audio")).toHaveLength(1);
    expect(clips.filter((c) => c.fx?.kind === "aiTalk")).toHaveLength(1);
    expect(clips.filter((c) => c.type === "text").map((c) => c.text!.content)).toEqual(["AI vs AI", "Will AI take our jobs?"]);
  });

  it("two files: one after the other, or at the same time on two rows", () => {
    const one = voices([[LOW, 2, 0.5]]);
    const after = make(reel([{ who: "a", samples: one }, { who: "b", samples: one }])).filter((c) => c.type === "audio");
    expect(after.map((c) => [c.trackId, c.start])).toEqual([[TRACK_IDS.music, 0], [TRACK_IDS.music, 2.5]]);
    const both = make(reel([{ who: "a", samples: one }, { who: "b", samples: one }], true)).filter((c) => c.type === "audio");
    expect(both.map((c) => [c.trackId, c.start])).toEqual([[TRACK_IDS.music, 0], [TRACK_IDS.audio2, 0]]);
  });

  it("the ball follows the voices as they lie on the timeline: moved, cut and muted clips count", () => {
    const r = reel([{ who: "both", samples: talk }]);
    const clips = make(r);
    const v = r.project.talk!.voices;
    const at = (list: typeof clips, t: number) => talkSound(v, list).at(t);
    expect(at(clips, 1).a).toBeGreaterThan(0.4);
    expect(at(clips, 1).b).toBe(0);
    expect(at(clips, 3.6).b).toBeGreaterThan(0.4);
    expect(at(clips, 2.45).a).toBeLessThan(0.1);
    const audio = clips.find((c) => c.type === "audio")!;
    expect(at([{ ...audio, start: 10 }], 13.6).b).toBeCloseTo(at([audio], 3.6).b, 6);
    expect(at([{ ...audio, volume: 0 }], 1)).toEqual({ a: 0, b: 0 });
    const [first, second] = splitClip(audio, 3)!;
    expect(at([{ ...second, start: 0 }], 0.6).b).toBeCloseTo(at([audio], 3.6).b, 1);
    expect(at([first], 3.6)).toEqual({ a: 0, b: 0 });
    // Between two words the one who talked stays lit.
    expect(talkSound(v, clips).talking(2.2).a).toBeGreaterThan(0.5);
  });

  it("another variation keeps what the user changed; the setup makes it new and keeps added captions", () => {
    const r = reel([{ who: "both", samples: talk }]);
    make(r);
    const caption = makeClip({ trackId: TRACK_IDS.text, type: "text", start: 1, duration: 1, text: { ...r.project.clips.find((c) => c.text)!.text!, content: "mine" } });
    r.project.clips = [...r.project.clips.map((c) => (c.text ? { ...c, text: { ...c.text, content: "changed" } } : c)), caption];
    const ids = r.project.clips.map((c) => c.id);
    const next = make(r, { fresh: false, seed: "other" });
    expect(next.map((c) => c.id)).toEqual(ids);
    expect(next.filter((c) => c.text?.content === "changed")).toHaveLength(2);
    const fresh = make(r);
    expect(fresh.filter((c) => c.text).map((c) => c.text!.content).sort()).toEqual(["AI vs AI", "Will AI take our jobs?", "mine"]);
  });

  it("tells what is missing, and a backup takes every file along", () => {
    const r = reel([]);
    expect(() => make(r)).toThrow(/recording/);
    const q = reel([{ who: "a", samples: talk }]);
    q.project.talk!.sources = ["photo"];
    expect(projectAssetIds(q.project).sort()).toEqual(["photo", "pic", "v0"]);
    q.project.talk!.picture = null;
    expect(() => make(q)).toThrow(/picture/);
  });

  it("keeps long titles on the screen", () => {
    for (const title of ["Hi", "Will AI take our jobs?", "Is social media good for our children, or does it do more harm than we think it does?", "Donaudampfschifffahrtsgesellschaft"]) {
      const r = reel([{ who: "a", samples: talk }]);
      r.project.talk!.title = title;
      const c = make(r).find((x) => x.text?.content === title)!;
      const longest = Math.max(...title.split(" ").map((w) => w.length));
      expect(longest * 0.62 * c.text!.size, title).toBeLessThan(0.9 * (9 / 16));
    }
  });
});

describe("drawing", () => {
  const W = 180;
  const H = 320;
  function frames(change: (p: Project) => void = () => {}) {
    const r = reel([{ who: "both", samples: voices([[LOW, 2, 1.6], [HIGH, 2, 0.5]]) }]);
    r.project.talk!.title = "";
    r.project.talk!.line = "";
    change(r.project);
    make(r);
    const pic = surface(W, H);
    pic.ctx.fillStyle = "#406080";
    pic.ctx.fillRect(0, 0, W, H);
    const env = { pool: new SurfacePool(surface, W, H), factory: surface, assets: r.assets, quality: "export", getFrame: () => ({ image: pic.canvas, width: W, height: H }) } as RenderEnv;
    return (t: number) => {
      const s = surface(W, H);
      renderFrame(s, r.project, t, env);
      const d = s.ctx.getImageData(0, 0, W, H).data;
      /** Mean [r,g,b] of a square around (x, y), in fractions of the frame. */
      return Object.assign(
        (x: number, y: number, r0 = 6) => {
          const sum = [0, 0, 0];
          let n = 0;
          for (let j = -r0; j <= r0; j++) for (let i = -r0; i <= r0; i++, n++) for (let c = 0; c < 3; c++) sum[c] += d[((Math.round(y * H) + j) * W + Math.round(x * W) + i) * 4 + c];
          return sum.map((v) => v / n);
        },
        { data: d },
      );
    };
  }
  const light = (c: number[]) => c[0] + c[1] + c[2];

  it("the ball is bigger and brighter when loud, and the one who talks is lit", () => {
    const f = frames();
    const [quiet, left, right] = [f(3.4), f(1), f(4.6)];
    expect(light(left(0.5, 0.47, 20))).toBeGreaterThan(light(quiet(0.5, 0.47, 20)) * 1.5);
    expect(light(left(0.15, 0.47))).toBeGreaterThan(light(left(0.85, 0.47)) * 1.5);
    expect(light(right(0.85, 0.47))).toBeGreaterThan(light(right(0.15, 0.47)) * 1.5);
    // The captions' place stays calm.
    expect(Math.abs(light(left(0.5, 0.9)) - light(quiet(0.5, 0.9)))).toBeLessThan(6);
  });

  it("is the same picture for the same moment, whatever was drawn before (preview = export)", () => {
    const f = frames();
    const a = f(1.234);
    f(4);
    f(0.2);
    expect(Buffer.from(f(1.234).data).equals(Buffer.from(a.data))).toBe(true);
  });

  it("paints the sides in the user's colours, and leaves the picture's own colours alone", () => {
    const red = frames((p) => Object.assign(p.talk!.look, { colorA: "#ff2020" }))(1)(0.15, 0.47);
    expect(red[0]).toBeGreaterThan(red[2] * 1.5);
    const same = frames()(3.4)(0.15, 0.47);
    expect(same[2]).toBeGreaterThan(same[0]);
    const off = frames((p) => Object.assign(p.talk!.look, { colorA: "#ff2020", recolor: false }))(3.4)(0.15, 0.47);
    expect(off[2]).toBeGreaterThan(off[0]);
  });

  it("fits any picture into any shape", () => {
    const pic = (w: number, h: number) => {
      const s = surface(w, h);
      s.ctx.fillStyle = "#c02020";
      s.ctx.fillRect(0, 0, w, h);
      return { image: s.canvas, width: w, height: h };
    };
    const grey = (s: Surface, x: number, y: number) => s.ctx.getImageData(Math.round(x * s.width), Math.round(y * s.height), 1, 1).data[0];
    expect(edgeColor(pic(100, 50), surface(48, 32))).toBe("#901818");
    for (const [w, h] of [[180, 320], [320, 180], [200, 200], [160, 200]])
      for (const list of [[pic(300, 200)], [pic(90, 160)], [pic(200, 200)], [pic(100, 150), pic(200, 100)]]) {
        const s = surface(w, h);
        const ball = framePicture(s, list, "#000000", surface);
        expect(ball.size).toBeGreaterThan(0.03);
        expect(ball.size).toBeLessThan(0.25);
        expect(ball.y).toBeGreaterThan(0.4);
        expect(ball.y).toBeLessThan(0.6);
        // The two AIs' places show the picture (192 = full; a square one is a little soft there in a wide frame).
        for (const x of list.length > 1 || list[0].width >= list[0].height || w < h ? [0.3, 0.7] : [0.5]) expect(grey(s, x, ball.y), `${w}x${h} ${x}`).toBeGreaterThan(135);
      }
  });

  it("levels are packed without loss that shows", () => {
    const v = [0, 0.1, 0.5, 0.77, 1];
    const level = encodeLevels(v);
    v.forEach((x, i) => expect(levelAt({ level }, i * LEVEL_HOP)).toBeCloseTo(x, 1));
  });
});

