import { describe, expect, it } from "vitest";
import { chooseSongWindow, generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { STYLE_IDS } from "@/lib/engine/styles";
import { timelineBeats } from "@/lib/engine/timeline-ops";
import type { Clip, Project } from "@/lib/engine/types";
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
