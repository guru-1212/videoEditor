import { describe, expect, it } from "vitest";
import { chooseSongWindow, generateReel } from "@/lib/engine/generator";
import { templateKey, templateValues } from "@/lib/engine/text-templates";
import { TRACK_IDS } from "@/lib/engine/project";
import { applyStyleChoice, STYLE_IDS, STYLES, styleCandidates, TEMPLATE_IDS } from "@/lib/engine/styles";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import type { Clip, Project, StyleId } from "@/lib/engine/types";
import { fakeAssets, fakeProject } from "../fixtures";

const main = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
const shape = (clips: Clip[]) =>
  main(clips).map((c) => [c.start, c.duration, c.assetId, c.transitionIn?.type ?? "cut", c.motion?.preset ?? "none"]);

function gen(project: Project, assets: Parameters<typeof generateReel>[1], seed = "nova-1234", styleId: Parameters<typeof generateReel>[2]["styleId"] = "dynamic") {
  return generateReel(project, assets, { seed, styleId, mode: "full" });
}

describe("song window (smart trim)", () => {
  it("chooses a window of the requested length starting on a downbeat, preferring the build into the drop", () => {
    const { project } = fakeProject({ duration: 60, reelLength: 15 });
    project.style.songPart = "best";
    const w = chooseSongWindow(project);
    expect(w.end - w.start).toBeGreaterThan(14);
    expect(w.end - w.start).toBeLessThanOrEqual(15.01);
    expect(project.analysis!.downbeats.some((d) => Math.abs(d - w.start) < 1e-3)).toBe(true);
    // High-energy region starts at 20s: window should overlap it heavily.
    expect(w.end).toBeGreaterThan(20);
  });
  it("by default plays the song as is, from its start (only the end is cut, on a beat)", () => {
    const { project } = fakeProject({ duration: 60, reelLength: 15 });
    const w = chooseSongWindow(project);
    expect(w.start).toBe(0);
    expect(w.end).toBeGreaterThan(14);
    expect(w.end).toBeLessThanOrEqual(15.01);
  });
  it("uses the full song when reel length is full", () => {
    const { project } = fakeProject({ duration: 40, reelLength: "full" });
    expect(chooseSongWindow(project)).toEqual({ start: 0, end: 40 });
  });
});

describe("generateReel", () => {
  it("builds a contiguous main track whose cuts land on detected beats", () => {
    const { project, assets } = fakeProject();
    const res = gen(project, assets);
    const m = main(res.clips);
    expect(m.length).toBeGreaterThan(5);
    expect(m[0].start).toBe(0);
    const total = res.generation.songEnd - res.generation.songStart;
    expect(m.at(-1)!.start + m.at(-1)!.duration).toBeCloseTo(total, 2);
    for (let i = 1; i < m.length; i++) expect(m[i].start).toBeCloseTo(m[i - 1].start + m[i - 1].duration, 3);

    const beatTimes = timelineBeats({ ...project, clips: res.clips, generation: res.generation }).map((b) => b.t);
    for (const c of m.slice(1)) {
      const nearest = Math.min(...beatTimes.map((b) => Math.abs(b - c.start)));
      expect(nearest).toBeLessThan(0.002);
    }
  });

  it("is deterministic for the same seed and different for a new seed", () => {
    const { project, assets } = fakeProject();
    const a = gen(project, assets, "amber-1111");
    const b = gen(project, assets, "amber-1111");
    const c = gen(project, assets, "zephyr-9999");
    expect(shape(a.clips)).toEqual(shape(b.clips));
    expect(shape(a.clips)).not.toEqual(shape(c.clips));
  });

  it("respects style pacing: dynamic cuts faster than cinematic", () => {
    const { project, assets } = fakeProject({ reelLength: 30 });
    const avg = (clips: Clip[]) => {
      const m = main(clips);
      return m.reduce((s, c) => s + c.duration, 0) / m.length;
    };
    const dyn = avg(gen(project, assets, "s1", "dynamic").clips);
    const cin = avg(gen(project, assets, "s1", "cinematic").clips);
    expect(dyn).toBeLessThan(cin);
    expect(dyn).toBeLessThan(1.5);
    expect(cin).toBeGreaterThan(2);
  });

  it("cuts faster in the high-energy drop than in the intro", () => {
    const { project, assets } = fakeProject({ reelLength: "full", duration: 60 });
    const m = main(gen(project, assets, "pulse-4242", "trending").clips);
    const mean = (xs: Clip[]) => xs.reduce((s, c) => s + c.duration, 0) / xs.length;
    expect(mean(m.filter((c) => c.start > 22))).toBeLessThan(mean(m.filter((c) => c.start < 18)));
  });

  it("never places the same asset back to back", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(3) });
    const m = main(gen(project, assets).clips);
    for (let i = 1; i < m.length; i++) expect(m[i].assetId).not.toBe(m[i - 1].assetId);
  });

  it("uses only selected media when a subset is selected", () => {
    const { project, assets } = fakeProject();
    project.media = project.media.map((m, i) => ({ ...m, selected: i < 2 }));
    const used = new Set(main(gen(project, assets).clips).map((c) => c.assetId));
    expect([...used].sort()).toEqual(["asset0", "asset1"]);
  });

  it("every style generates a valid edit with transitions that fit their clips", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(6, 2) });
    for (const styleId of [...STYLE_IDS, "auto" as const]) {
      const res = gen(project, assets, `seed-${styleId}`, styleId);
      const m = main(res.clips);
      expect(m.length, styleId).toBeGreaterThan(2);
      m.forEach((c, i) => {
        expect(c.duration, styleId).toBeGreaterThan(0.1);
        if (c.transitionIn && i > 0) {
          expect(c.transitionIn.duration / 2, styleId).toBeLessThanOrEqual(c.duration * 0.45 + 1e-3);
          expect(c.transitionIn.duration / 2, styleId).toBeLessThanOrEqual(m[i - 1].duration + 1e-3);
        }
      });
      // Music clip spans the edit.
      const music = res.clips.find((c) => c.trackId === TRACK_IDS.music);
      expect(music?.duration, styleId).toBeCloseTo(res.generation.songEnd - res.generation.songStart, 2);
    }
  });

  it("varies the visual identity between seeds", () => {
    const { project, assets } = fakeProject();
    const sigs = new Set(
      ["a", "b", "c", "d", "e", "f"].map((s) => JSON.stringify(gen(project, assets, `sig-${s}`, "trending").generation.signature)),
    );
    expect(sigs.size).toBeGreaterThan(3);
  });

  it("keeps locked clips untouched when regenerating everything", () => {
    const { project, assets } = fakeProject();
    const first = gen(project, assets, "lock-1");
    const target = main(first.clips)[3];
    const p2: Project = { ...project, clips: first.clips.map((c) => (c.id === target.id ? { ...c, locked: true } : c)), generation: first.generation };
    const again = gen(p2, assets, "lock-2");
    const kept = again.clips.find((c) => c.id === target.id)!;
    expect(kept).toBeDefined();
    expect(kept.start).toBe(target.start);
    expect(kept.assetId).toBe(target.assetId);
    // No other main clip overlaps the locked one.
    for (const c of main(again.clips)) {
      if (c.id === kept.id) continue;
      expect(c.start + c.duration <= kept.start + 1e-3 || c.start >= kept.start + kept.duration - 1e-3).toBe(true);
    }
  });

  it("regenerates only the selected clips", () => {
    const { project, assets } = fakeProject();
    const first = gen(project, assets, "only-1");
    const m = main(first.clips);
    const pick = [m[2].id, m[5].id];
    const p2: Project = { ...project, clips: first.clips, generation: first.generation };
    const res = generateReel(p2, assets, { seed: "only-2", styleId: "dynamic", mode: "clips", clipIds: pick });
    const m2 = main(res.clips);
    expect(m2.length).toBe(m.length);
    m2.forEach((c, i) => {
      expect(c.start).toBe(m[i].start);
      expect(c.duration).toBe(m[i].duration);
      if (!pick.includes(c.id)) expect(c).toBe(m[i]); // untouched objects
    });
    const changed = m2.filter((c, i) => pick.includes(c.id) && (c.assetId !== m[i].assetId || c.motion?.preset !== m[i].motion?.preset));
    expect(changed.length).toBeGreaterThan(0);
  });

  it("regenerates a section without touching clips outside it", () => {
    const { project, assets } = fakeProject();
    const first = gen(project, assets, "sec-1");
    const p2: Project = { ...project, clips: first.clips, generation: first.generation };
    const res = generateReel(p2, assets, { seed: "sec-2", styleId: "dynamic", mode: "section", range: [8, 14] });
    const before = main(first.clips);
    const after = main(res.clips);
    const outside = (c: Clip) => c.start + c.duration <= 8 - 1e-3 || c.start >= 14 + 1e-3;
    const untouched = before.filter(outside);
    for (const c of untouched) expect(after.find((x) => x.id === c.id)).toBe(c);
    // Still contiguous.
    for (let i = 1; i < after.length; i++) expect(after[i].start).toBeCloseTo(after[i - 1].start + after[i - 1].duration, 3);
  });

  it("works without music using an even grid", () => {
    const { project, assets } = fakeProject();
    project.audioAssetId = null;
    project.analysis = null;
    project.beats = [];
    project.style.reelLength = 12;
    const res = gen(project, assets);
    expect(main(res.clips).at(-1)!.start + main(res.clips).at(-1)!.duration).toBeCloseTo(12, 2);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it("fails clearly with no media", () => {
    const { project, assets } = fakeProject();
    project.media = [];
    expect(() => gen(project, assets)).toThrow(/image or video/);
  });

  it("handles videos: source ranges stay inside the file", () => {
    const { project, assets } = fakeProject({ assets: fakeAssets(1, 3) });
    const m = main(gen(project, assets, "vid", "cinematic").clips);
    for (const c of m.filter((x) => assets[x.assetId!].kind === "video")) {
      expect(c.sourceIn).toBeGreaterThanOrEqual(0);
      expect(c.sourceIn + c.duration * c.speed).toBeLessThanOrEqual(12 + 1e-3);
    }
  });
});

describe("transitions and effects on the big beats", () => {
  it("cuts cleanly on small beats; transitions and beat effects only land on bar starts / strong beats", () => {
    let transitions = 0;
    for (const styleId of ["dynamic", "trending", "fashion", "cinematic"] as const) {
      for (const seed of ["s1", "s2", "s3"]) {
        const { project, assets } = fakeProject({ duration: 60, reelLength: 30 });
        const res = gen(project, assets, seed, styleId);
        const off = res.generation.songStart;
        // fixture: bar starts 0.95, beat 3 0.6, beats 2 and 4 are the small ones (0.35)
        const small = project.beats.filter((b) => b.strength < 0.5).map((b) => b.time - off);
        const drop = 20 - off;
        for (const c of main(res.clips).slice(1)) {
          if (!c.transitionIn) continue;
          transitions++;
          if (Math.abs(c.start - drop) < 0.6) continue; // the song changes here: always allowed
          expect(small.some((t) => Math.abs(t - c.start) < 0.05), `${styleId}/${seed} transition at ${c.start}`).toBe(false);
        }
        for (const f of res.clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust")) {
          expect(small.some((t) => Math.abs(t - f.start) < 0.05), `${styleId}/${seed} effect at ${f.start}`).toBe(false);
        }
      }
    }
    expect(transitions).toBeGreaterThan(5);
  });
});

describe("reel templates", () => {
  const avg = (cs: Clip[]) => cs.reduce((s, c) => s + c.duration, 0) / cs.length;
  const withTemplate = (id: StyleId, opts: Parameters<typeof fakeProject>[0] = {}) => {
    const fp = fakeProject(opts);
    applyStyleChoice(fp.project.style, id);
    return fp;
  };
  const fxAt = (clips: Clip[], t: number) => clips.filter((c) => c.trackId === TRACK_IDS.fx && c.fx?.kind !== "adjust" && Math.abs(c.start - t) < 0.01);

  it("every template makes a contiguous edit cut on the beat, with its own text", () => {
    expect(TEMPLATE_IDS.length).toBeGreaterThanOrEqual(8);
    for (const id of TEMPLATE_IDS) {
      for (const seed of ["t1", "t2"]) {
        const { project, assets } = withTemplate(id);
        expect(project.style.textTemplate).toBe(STYLES[id].textTemplate);
        const res = gen(project, assets, seed, id);
        const m = main(res.clips);
        const total = res.generation.songEnd - res.generation.songStart;
        expect(m[0].start, id).toBe(0);
        expect(m.at(-1)!.start + m.at(-1)!.duration, id).toBeCloseTo(total, 2);
        for (let i = 1; i < m.length; i++) expect(m[i].start, id).toBeCloseTo(m[i - 1].start + m[i - 1].duration, 3);
        const beats = project.beats.map((b) => b.time - res.generation.songStart);
        for (const c of m.slice(1)) expect(Math.min(...beats.map((b) => Math.abs(b - c.start))), `${id} cut at ${c.start}`).toBeLessThan(0.002);
        if (STYLES[id].textTemplate !== "none") expect(res.clips.some((c) => c.gen?.reason === `template:${STYLES[id].textTemplate}`), `${id} text`).toBe(true);
      }
    }
  });

  it("counts shots in beats: a photo dump changes every 1–2 beats, a memories slideshow every 4–8", () => {
    for (const seed of ["a", "b", "c"]) {
      const d = withTemplate("photoDump");
      const dump = main(gen(d.project, d.assets, seed, "photoDump").clips);
      expect(avg(dump)).toBeGreaterThanOrEqual(0.45);
      expect(avg(dump)).toBeLessThanOrEqual(1.1);
      const s2 = withTemplate("memories");
      const mem = main(gen(s2.project, s2.assets, seed, "memories").clips);
      for (const c of mem.slice(0, -1)) expect(c.duration).toBeGreaterThanOrEqual(1.6 - 1e-3); // 4 beats at 120 BPM, less a little
      expect(avg(mem)).toBeGreaterThan(2.4);
    }
  });

  it("before → after holds the first item until the reveal, then cuts fast with a flash on it", () => {
    for (const seed of ["x1", "x2", "x3"]) {
      const { project, assets } = withTemplate("beforeAfter");
      const res = gen(project, assets, seed, "beforeAfter");
      const m = main(res.clips);
      // 30 s from the song's start: the drop (20 s) comes too late, so the reveal is a bar start
      // about a third in, capped at 8 s: the bar at 8.25 s (the fixture's bars start at 0.25 s).
      expect(m[0].assetId).toBe(project.media[0].assetId);
      expect(m[0].duration).toBeCloseTo(8.25, 2);
      expect(project.analysis!.downbeats).toContain(8.25);
      expect(avg(m.slice(1, 8))).toBeLessThanOrEqual(1.1);
      // The reveal gets its hit: the flash, or a flash-like transition already on that cut.
      const hit = fxAt(res.clips, 8.25).some((c) => c.fx!.kind === "flash") || ["flash", "glitch", "zoomBlur", "fadeWhite"].includes(m[1].transitionIn?.type ?? "");
      expect(hit, seed).toBe(true);
    }
  });

  it("builds towards the song's drop when it comes soon enough", () => {
    for (const seed of ["d1", "d2", "d3"]) {
      const { project, assets } = withTemplate("buildUp", { reelLength: 15 });
      project.style.songPart = "best";
      const res = gen(project, assets, seed, "buildUp");
      // The fixture's drop (20 s) falls between two beats: the reveal snaps to the nearest one.
      const songDrop = 20 - res.generation.songStart;
      const m = main(res.clips);
      const drop = m.map((c) => c.start).find((t) => Math.abs(t - songDrop) <= 0.3)!;
      expect(drop, `cut on the drop at ${songDrop}`).toBeDefined();
      expect(fxAt(res.clips, drop).map((c) => c.fx!.kind)).toContain("zoomPunch");
      const before = m.filter((c) => c.start < drop - 0.01);
      const after = m.filter((c) => c.start >= drop - 0.01).slice(0, -1);
      expect(avg(before)).toBeLessThanOrEqual(0.65); // ~1 beat while it builds
      expect(avg(after)).toBeGreaterThan(avg(before) * 1.8); // longer, smoother shots after
    }
  });

  it("Auto and the style comparisons never pick a template on their own", () => {
    for (const bpm of [0, 70, 95, 115, 128, 150]) {
      for (const seed of ["q1", "q2", "q3", "q4"]) {
        const ids = styleCandidates(bpm, 0.5, seed);
        expect(ids.some((id) => (TEMPLATE_IDS as string[]).includes(id))).toBe(false);
      }
    }
  });

  it("choosing a template brings its text, keeps text the user picked, and a plain style drops it again", () => {
    const style = { presetId: "auto" as StyleId | "auto", textTemplate: "none" };
    applyStyleChoice(style, "countdownDrop");
    expect(style.textTemplate).toBe("countdown");
    applyStyleChoice(style, "photoDump");
    expect(style.textTemplate).toBe("photoDump");
    applyStyleChoice(style, "dynamic");
    expect(style.textTemplate).toBe("none");
    style.textTemplate = "pov";
    applyStyleChoice(style, "memories");
    expect(style.textTemplate).toBe("pov");
  });
});

describe("template words", () => {
  const texts = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.text).map((c) => c.text!.content);

  it("each template keeps its own words; old shared words still apply until replaced", () => {
    const all = { text: "old shared", [templateKey("pov", "text")]: "my pov", [templateKey("countdown", "text")]: "" };
    expect(templateValues(all, "pov")).toEqual({ text: "my pov" });
    expect(templateValues(all, "countdown")).toEqual({ text: "" });
    expect(templateValues(all, "smallTextZoom")).toEqual({ text: "old shared" });
    expect(templateValues(undefined, "pov")).toEqual({});
  });

  it("a text-only update swaps the words and keeps every cut, shot and effect", () => {
    const { project, assets } = fakeProject();
    applyStyleChoice(project.style, "dayInLife");
    const res = gen(project, assets, "words-1", "dayInLife");
    project.clips = res.clips;
    project.generation = res.generation;
    expect(texts(project.clips).join(" ")).toContain("you finally booked the trip");

    project.style.templateText = { [templateKey("pov", "text")]: "my own words" };
    const after = generateReel(project, assets, { seed: "words-1", styleId: "dayInLife", mode: "text" });
    expect(texts(after.clips).join(" ")).toContain("my own words");
    expect(texts(after.clips).join(" ")).not.toContain("you finally booked the trip");
    const rest = (cs: Clip[]) => cs.filter((c) => c.trackId !== TRACK_IDS.text);
    expect(rest(after.clips)).toEqual(rest(project.clips));
  });

  it("a text-only update keeps text the user locked and can switch to a title", () => {
    const { project, assets } = fakeProject();
    applyStyleChoice(project.style, "lyricBeat");
    const res = gen(project, assets, "words-2", "lyricBeat");
    project.clips = res.clips.map((c, k) => (c.trackId === TRACK_IDS.text && k === res.clips.findIndex((x) => x.trackId === TRACK_IDS.text) ? { ...c, locked: true } : c));
    project.generation = res.generation;
    const locked = project.clips.find((c) => c.trackId === TRACK_IDS.text && c.locked)!;
    project.style.textTemplate = "none";
    project.style.title = "Hello";
    const after = generateReel(project, assets, { seed: "words-2", styleId: "lyricBeat", mode: "text" });
    expect(after.clips.find((c) => c.id === locked.id)).toEqual(locked);
    // A title never covers locked text, and the template's other words are gone.
    expect(after.clips.filter((c) => c.trackId === TRACK_IDS.text)).toEqual([locked]);
  });
});
