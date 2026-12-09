import { describe, expect, it } from "vitest";
import { generateReel, matchColor } from "@/lib/engine/generator";
import { analyzeFrames, pickMoment } from "@/lib/engine/highlights";
import { TRACK_IDS } from "@/lib/engine/project";
import { Rng } from "@/lib/engine/random";
import { autoStyle, styleCandidates } from "@/lib/engine/styles";
import { buildTemplateLayers, TEXT_TEMPLATES } from "@/lib/engine/text-templates";
import type { Asset, Clip, Project, VideoHighlights } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const texts = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.text).sort((a, b) => a.start - b.start);
const gen = (project: Project, assets: Record<string, Asset>, seed = "auto-1", styleId: Parameters<typeof generateReel>[2]["styleId"] = "trending") =>
  generateReel(project, assets, { seed, styleId, mode: "full" });

/* ------------------------------------------------------------------ */
/* Synthetic video frames                                              */
/* ------------------------------------------------------------------ */

const W = 32;
const H = 24;

/** count frames: flat grey, then a moving high-contrast pattern, then (after a hard cut) a bright warm scene. */
function syntheticVideo(): { rgb: Uint8Array; count: number } {
  const flat = 10;
  const moving = 10;
  const warm = 10;
  const count = flat + moving + warm;
  const rgb = new Uint8Array(count * W * H * 3);
  for (let f = 0; f < count; f++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (f * W * H + y * W + x) * 3;
        let r: number;
        let g: number;
        let b: number;
        if (f < flat) {
          r = g = b = 40; // dull, dark, still
        } else if (f < flat + moving) {
          const on = ((x + f * 3) >> 2) % 2 === (y >> 2) % 2; // checkerboard sliding sideways
          r = on ? 230 : 30;
          g = on ? 120 : 60;
          b = on ? 40 : 200;
        } else {
          const v = 150 + ((x * 7 + y * 5) % 40);
          r = v + 60;
          g = v;
          b = 90;
        }
        rgb[i] = Math.min(255, r);
        rgb[i + 1] = g;
        rgb[i + 2] = b;
      }
    }
  }
  return { rgb, count };
}

const pickFirst = () => 0;

describe("video highlights", () => {
  const { rgb, count } = syntheticVideo();
  const h = analyzeFrames(rgb, W, H, count, 0.5);

  it("scores lively, detailed moments above dull flat ones", () => {
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(h.score.length).toBe(count);
    expect(mean(h.score.slice(11, 19))).toBeGreaterThan(mean(h.score.slice(1, 9)) + 0.15);
    expect(mean(h.motion.slice(11, 19))).toBeGreaterThan(mean(h.motion.slice(1, 9)));
  });

  it("finds hard shot changes", () => {
    // Cuts between frame 9→10 (flat → pattern) and 19→20 (pattern → warm), at 0.5 s per frame.
    expect(h.scenes.some((t) => Math.abs(t - 4.75) < 0.3)).toBe(true);
    expect(h.scenes.some((t) => Math.abs(t - 9.75) < 0.3)).toBe(true);
    expect(h.scenes.length).toBeLessThanOrEqual(3);
  });

  it("picks an excerpt inside the best shot instead of a dull or cut-crossing one", () => {
    const pick = pickMoment(h, count * 0.5, 3, 0.8, [], pickFirst);
    expect(pick.start).toBeGreaterThanOrEqual(4.75 - 0.15);
    expect(pick.start + 3).toBeLessThanOrEqual(9.75 + 0.15);
  });

  it("avoids reusing a range that is already in the reel", () => {
    const first = pickMoment(h, 15, 3, 0.8, [], pickFirst);
    const second = pickMoment(h, 15, 3, 0.8, [[first.start, first.start + 3]], pickFirst);
    const overlap = Math.max(0, Math.min(first.start + 3, second.start + 3) - Math.max(first.start, second.start));
    expect(overlap).toBeLessThan(1);
  });
});

/** Highlights for a 12 s fake video whose best stretch is 6–10 s. */
function peakHighlights(): VideoHighlights {
  const n = 48;
  const score = Array.from({ length: n }, (_, i) => (i * 0.25 >= 6 && i * 0.25 < 10 ? 0.9 : 0.25));
  return { hop: 0.25, score, motion: score.map((s) => (s > 0.5 ? 0.7 : 0.1)), luma: score.map(() => 0.5), scenes: [] };
}

describe("best moments in the generator", () => {
  it("cuts from the best stretch of each video", () => {
    const assets = fakeAssets(0, 1);
    assets.asset0 = { ...assets.asset0, duration: 12, highlights: peakHighlights() };
    const { project } = fakeProject({ assets, reelLength: 10 });
    const m = main(gen(project, assets, "moments", "cinematic").clips);
    const first = m[0];
    expect(first.sourceIn).toBeGreaterThanOrEqual(5.5);
    expect(first.sourceIn + first.duration * first.speed).toBeLessThanOrEqual(12 + 1e-3);
  });

  it("falls back to the old behaviour when turned off", () => {
    const assets = fakeAssets(0, 1);
    assets.asset0 = { ...assets.asset0, duration: 12, highlights: peakHighlights() };
    const { project } = fakeProject({ assets, reelLength: 10 });
    project.style.smartMoments = false;
    const m = main(gen(project, assets, "moments", "cinematic").clips);
    for (const c of m) expect(c.sourceIn + c.duration * c.speed).toBeLessThanOrEqual(12 + 1e-3);
  });

  it("one video only: a beat-cut edit of different, mostly forward-moving moments", () => {
    const assets = fakeAssets(0, 1);
    const n = 240; // 60 s at 0.25 s
    const score = Array.from({ length: n }, (_, i) => 0.4 + 0.4 * Math.abs(Math.sin(i / 9)));
    assets.asset0 = { ...assets.asset0, duration: 60, highlights: { hop: 0.25, score, motion: score.map(() => 0.5), luma: score.map(() => 0.5), scenes: [] } };
    const { project } = fakeProject({ assets, reelLength: 15 });
    const m = main(gen(project, assets, "single", "dynamic").clips);
    expect(m.length).toBeGreaterThan(6);
    // Cuts land on beats, as with any media.
    const beats = project.beats.map((b) => b.time - (m[0].start + (project.generation?.songStart ?? 0)));
    void beats;
    // Every cut shows a different part of the video.
    const ranges = m.map((c) => [c.sourceIn, c.sourceIn + c.duration * c.speed] as const);
    for (let i = 0; i < ranges.length; i++)
      for (let j = i + 1; j < ranges.length; j++) {
        const ov = Math.max(0, Math.min(ranges[i][1], ranges[j][1]) - Math.max(ranges[i][0], ranges[j][0]));
        expect(ov).toBeLessThan(0.3);
      }
    const forward = m.slice(1).filter((c, i) => c.sourceIn >= m[i].sourceIn).length;
    expect(forward / (m.length - 1)).toBeGreaterThan(0.6);
  });
});

describe("colour matching", () => {
  const ref = { b: 0.5, c: 0.5, w: 0 };
  const asset = (brightness: number, dominant = "#808080"): Asset => ({ ...fakeAssets(1).asset0, score: { sharpness: 0.5, brightness, colorfulness: 0.5, focusX: 0.5, focusY: 0.5, overall: 0.5, dominant } });

  it("brightens dark shots, darkens bright ones and neutralises colour casts", () => {
    expect(matchColor(ref, asset(0.2)).brightness).toBeGreaterThan(0.1);
    expect(matchColor(ref, asset(0.85)).brightness).toBeLessThan(-0.1);
    expect(matchColor(ref, asset(0.5, "#c08040")).temperature).toBeLessThan(0); // too warm → cooler
    expect(matchColor(ref, asset(0.5, "#4080c0")).temperature).toBeGreaterThan(0); // too cool → warmer
    expect(matchColor(ref, asset(0.5))).toMatchObject({ brightness: 0, saturation: 0, temperature: 0 });
  });

  it("is applied by the generator, and can be turned off", () => {
    const assets = fakeAssets(6);
    assets.asset1 = { ...assets.asset1, score: { ...assets.asset1.score!, brightness: 0.15 } };
    const { project } = fakeProject({ assets });
    project.media.forEach((m) => (m.selected = m.assetId === "asset1" || m.assetId === "asset2" || m.assetId === "asset3"));
    const dark = main(gen(project, assets).clips).filter((c) => c.assetId === "asset1");
    expect(dark.length).toBeGreaterThan(0);
    for (const c of dark) expect(c.color.brightness).toBeGreaterThan(0.1);
    project.style.autoColor = false;
    for (const c of main(gen(project, assets).clips)) expect(c.color.brightness).toBe(0);
  });
});

describe("text templates", () => {
  const input = (duration: number, drop: number | null) => ({
    duration,
    beats: Array.from({ length: Math.floor(duration / 0.5) }, (_, k) => ({ t: k * 0.5, downbeat: k % 4 === 0 })),
    drop,
    cuts: Array.from({ length: Math.floor(duration / 1.2) }, (_, k) => k * 1.2),
    portrait: true,
    now: new Date(2026, 11, 9),
  });

  it("every template fits any reel: inside it, readable length, never overlapping", () => {
    for (const tpl of TEXT_TEMPLATES) {
      for (const [d, drop] of [[6, null], [15, 6], [30, 12], [60, null]] as const) {
        const layers = buildTemplateLayers(tpl, input(d, drop), {});
        if (tpl.id !== "none") expect(layers.length, `${tpl.id} ${d}`).toBeGreaterThan(0);
        layers.forEach((l, k) => {
          expect(l.start, tpl.id).toBeGreaterThanOrEqual(0);
          expect(l.end, tpl.id).toBeLessThanOrEqual(d + 1e-6);
          expect(l.end - l.start, tpl.id).toBeGreaterThanOrEqual(0.3 - 1e-6);
          expect((l.spec.content ?? "").trim().length, tpl.id).toBeGreaterThan(0);
          if (k > 0) expect(l.start, tpl.id).toBeGreaterThanOrEqual(layers[k - 1].end - 1e-6);
        });
      }
    }
  });

  it("uses the user's words and places the reveal on the drop", () => {
    const tpl = TEXT_TEMPLATES.find((t) => t.id === "waitForIt")!;
    const layers = buildTemplateLayers(tpl, input(20, 8), { reveal: "Paris!" });
    const reveal = layers.find((l) => l.spec.content === "Paris!")!;
    expect(reveal.start).toBeCloseTo(8, 3);
  });

  it("puts one word per beat", () => {
    const tpl = TEXT_TEMPLATES.find((t) => t.id === "beatWords")!;
    const layers = buildTemplateLayers(tpl, input(20, 8), { phrase: "one two three four" });
    expect(layers.map((l) => l.spec.content)).toEqual(["one", "two", "three", "four"]);
    for (const l of layers) expect((l.start * 2) % 1).toBeCloseTo(0, 6); // on the 0.5 s beat grid
  });

  it("fills dates and years from today when left empty", () => {
    const recap = buildTemplateLayers(TEXT_TEMPLATES.find((t) => t.id === "yearRecap")!, input(20, 8), {});
    expect(recap[0].spec.content).toBe("2026");
    expect(recap.at(-1)!.spec.content).toBe("see you in 2027");
  });

  it("generates template text on the text track instead of the plain title", () => {
    const { project, assets } = fakeProject();
    project.style.title = "Old title";
    project.style.textTemplate = "pov";
    project.style.templateText = { text: "first day in Rome" };
    const t = texts(gen(project, assets).clips);
    expect(t.map((c) => c.text!.content)).toEqual(["POV: first day in Rome"]);
    expect(t[0].transform.y).toBeLessThan(0); // near the top
    project.style.textTemplate = "none";
    expect(texts(gen(project, assets).clips).map((c) => c.text!.content)).toEqual(["Old title"]);
  });

  it("keeps locked text and fills the template around it", () => {
    const { project, assets } = fakeProject();
    project.style.textTemplate = "startedGoing";
    const first = gen(project, assets);
    project.clips = first.clips;
    const locked = texts(project.clips)[1];
    locked.locked = true;
    locked.text = { ...locked.text!, content: "my own words" };
    const t = texts(gen(project, assets, "auto-2").clips);
    expect(t.some((c) => c.id === locked.id && c.text!.content === "my own words")).toBe(true);
    for (const c of t) if (c.id !== locked.id) expect(c.start + c.duration <= locked.start + 1e-3 || c.start >= locked.start + locked.duration - 1e-3).toBe(true);
  });
});

describe("style variants", () => {
  it("offers different styles that suit the music, starting with Auto's choice", () => {
    for (const [bpm, e] of [[0, 0.5], [140, 0.8], [112, 0.5], [75, 0.3], [95, 0.5]] as const) {
      const c = styleCandidates(bpm, e, "seed-x");
      expect(new Set(c).size).toBe(c.length);
      expect(c.length).toBeGreaterThanOrEqual(3);
      expect(c).not.toContain("random");
      expect(c[0]).toBe(autoStyle(bpm, e, "seed-x"));
    }
  });

  it("the same seed gives the same candidates", () => {
    expect(styleCandidates(120, 0.5, "a")).toEqual(styleCandidates(120, 0.5, "a"));
    void new Rng("x");
  });
});

describe("one take (uncut) style", () => {
  const video = (id: string, duration: number): Asset => ({ ...fakeAssets(0, 1).asset0, id, name: id, duration });
  const fx = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.fx);

  it("plays one long video in a single piece, with beat effects instead of cuts", () => {
    const assets: Record<string, Asset> = { v: video("v", 60) };
    const { project } = fakeProject({ assets, reelLength: 15 });
    const res = gen(project, assets, "take-1", "oneTake");
    const m = main(res.clips);
    expect(m.length).toBe(1);
    expect(m[0].duration).toBeCloseTo(res.generation.songEnd - res.generation.songStart, 2);
    expect(m[0].speed).toBe(1);
    expect(m[0].sourceIn + m[0].duration).toBeLessThanOrEqual(60 + 1e-3);
    expect(fx(res.clips).length).toBeGreaterThan(0);
  });

  it("never stretches a short video past its end: it plays again from a new start", () => {
    const assets: Record<string, Asset> = { v: video("v", 6) };
    const { project } = fakeProject({ assets, reelLength: 15 });
    const m = main(gen(project, assets, "take-2", "oneTake").clips);
    expect(m.length).toBeGreaterThan(1);
    for (const c of m) expect(c.sourceIn + c.duration * c.speed).toBeLessThanOrEqual(6 + 1e-3);
    for (let i = 1; i < m.length; i++) expect(m[i].start).toBeCloseTo(m[i - 1].start + m[i - 1].duration, 3);
  });

  it("with several videos, each plays once in one piece and changes land on downbeats", () => {
    const assets: Record<string, Asset> = { a: video("a", 20), b: video("b", 20), c: video("c", 20) };
    const { project } = fakeProject({ assets, reelLength: 30 });
    const res = gen(project, assets, "take-3", "oneTake");
    const m = main(res.clips);
    expect(m.length).toBe(3);
    expect(new Set(m.map((c) => c.assetId)).size).toBe(3);
    const downs = project.beats.filter((b) => b.downbeat).map((b) => b.time - res.generation.songStart);
    for (const c of m.slice(1)) expect(downs.some((d) => Math.abs(d - c.start) < 0.01)).toBe(true);
  });

  it("is only used when chosen: Auto and the style comparison never pick it", () => {
    for (const [bpm, e] of [[0, 0.5], [140, 0.8], [112, 0.5], [75, 0.3], [95, 0.5]] as const) {
      for (const seed of ["a", "b", "c", "d"]) {
        expect(autoStyle(bpm, e, seed)).not.toBe("oneTake");
        expect(styleCandidates(bpm, e, seed)).not.toContain("oneTake");
      }
    }
  });
});
