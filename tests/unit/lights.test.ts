import { describe, expect, it } from "vitest";
import { withoutLooks } from "@/lib/engine/compositor";
import { FEELS, lightsOn, speedOn } from "@/lib/engine/feel";
import { generateReel } from "@/lib/engine/generator";
import { sourceSpan, transformAt } from "@/lib/engine/keyframes";
import { addLightLayer, addLookLayer, lightSpan, reelEnd } from "@/lib/engine/light-ops";
import { planLights } from "@/lib/engine/light-plan";
import { ATMOS_PRESETS, LIGHT_KIND_IDS, LIGHT_KINDS, LIGHT_PRESETS, LOOK_PRESETS, lightEnvelope, makeLight, placeLight, subjectPoint } from "@/lib/engine/lights";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { makeClip, migrateProject, TRACK_IDS } from "@/lib/engine/project";
import { applySpeedEdit, SPEED_EDIT_IDS, speedEditOf, speedKeyframes } from "@/lib/engine/speed";
import type { Clip, Feel } from "@/lib/engine/types";
import { detectBassHits, markBassBeats } from "@/lib/local/analyzer/bass";
import type { Features } from "@/lib/local/analyzer/features";
import { fakeAssets, fakeProject } from "../fixtures";

const lightsOf = (clips: Clip[]) => clips.filter((c) => c.trackId === TRACK_IDS.light && c.fx?.kind === "light").sort((a, b) => a.start - b.start);

function generated(feel: Feel | undefined, seed = "s1", videos = 0) {
  const { project, assets } = fakeProject({ assets: fakeAssets(8, videos) });
  if (feel) project.style.feel = feel;
  const res = generateReel(project, assets, { seed, styleId: "auto", mode: "full" });
  return { project: { ...project, clips: res.clips }, assets, clips: res.clips };
}

describe("light catalogue", () => {
  it("every kind has a label and defaults; presets use known kinds", () => {
    for (const k of LIGHT_KIND_IDS) {
      expect(LIGHT_KINDS[k].label.length).toBeGreaterThan(2);
      expect(LIGHT_KINDS[k].defaults.size).toBeGreaterThan(0);
    }
    for (const p of [...LIGHT_PRESETS, ...ATMOS_PRESETS]) expect(LIGHT_KIND_IDS).toContain(p.light.kind);
    expect(LIGHT_PRESETS.length).toBeGreaterThanOrEqual(20);
    expect(ATMOS_PRESETS.map((p) => p.light.atmos?.kind)).toEqual(["smoke", "fog", "haze", "dust", "particles"]);
    expect(LOOK_PRESETS.map((l) => l.id)).toEqual(["windowSun", "darkRim", "goldenSmoke", "textEnding"]);
  });

  it("fades in and out over the clip's fade times", () => {
    const c = { duration: 4, fadeIn: 1, fadeOut: 1 };
    expect(lightEnvelope(c, 0)).toBe(0);
    expect(lightEnvelope(c, 0.5)).toBeCloseTo(0.5, 2);
    expect(lightEnvelope(c, 2)).toBe(1);
    expect(lightEnvelope(c, 4)).toBe(0);
    expect(lightEnvelope({ duration: 2, fadeIn: 0, fadeOut: 0 }, 0)).toBe(1);
  });

  it("finds the subject and places backlight behind it, rim light on the far side", () => {
    const { project, assets } = generated(undefined);
    const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    const at = main[0].start + main[0].duration / 2;
    const pt = subjectPoint(project, assets, at)!;
    expect(pt.x).toBeGreaterThan(0.05);
    expect(pt.x).toBeLessThan(0.95);
    const back = placeLight(makeLight("back"), pt);
    expect(back.x).toBeCloseTo(pt.x, 2);
    expect(back.y).toBeLessThan(pt.y);
    const rim = placeLight(makeLight("rim"), { x: 0.3, y: 0.5 });
    expect(rim.x).toBeGreaterThan(0.5);
    expect(subjectPoint(project, assets, 9999)).toBeNull();
  });
});

describe("adding lights", () => {
  it("goes over the photo at the playhead, switches on a second tap, and adds smoke to it", () => {
    const { project, assets } = generated(undefined);
    const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    const span = lightSpan(project, main[1].start + 0.1, []);
    expect(span).toEqual({ start: main[1].start, end: main[1].start + main[1].duration });
    const neon = LIGHT_PRESETS.find((p) => p.id === "neonBlue")!;
    const a = addLightLayer(project, assets, neon, span);
    expect(lightsOf(a.clips)).toHaveLength(1);
    const red = LIGHT_PRESETS.find((p) => p.id === "neonRed")!;
    const b = addLightLayer({ ...project, clips: a.clips }, assets, red, span);
    const after = lightsOf(b.clips);
    expect(after).toHaveLength(1);
    expect(after[0].fx!.light!.color).toBe(red.light.color);
    const smoke = ATMOS_PRESETS[0];
    const c = addLightLayer({ ...project, clips: b.clips }, assets, smoke, span);
    const layer = lightsOf(c.clips)[0];
    expect(layer.fx!.light!.kind).toBe("neon");
    expect(layer.fx!.light!.atmos?.kind).toBe("smoke");
    expect(layer.label).toBe("Red neon + Smoke");
  });

  it("covers the selected photos", () => {
    const { project } = generated(undefined);
    const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    const span = lightSpan(project, 0, [main[2].id, main[4].id]);
    expect(span.start).toBe(main[2].start);
    expect(span.end).toBeCloseTo(main[4].start + main[4].duration, 3);
  });

  it("text ending: black card + text over the last 2 s, only one", () => {
    const { project, assets } = generated(undefined);
    const look = LOOK_PRESETS.find((l) => l.ending)!;
    const end = reelEnd(project.clips);
    const a = addLookLayer(project, assets, look, { start: 0, end: 1 });
    const b = addLookLayer({ ...project, clips: a.clips }, assets, look, { start: 0, end: 1 });
    const cards = b.clips.filter((c) => c.label === "Ending");
    expect(cards).toHaveLength(2);
    const card = cards.find((c) => c.type === "fx")!;
    const text = cards.find((c) => c.type === "text")!;
    expect(card.start + card.duration).toBeCloseTo(end, 3);
    expect(card.duration).toBeCloseTo(2, 3);
    expect(card.fx!.light!.kind).toBe("solid");
    expect(text.text!.content).toBe("Comment Light");
    expect(text.trackId).toBe(TRACK_IDS.text);
  });

  it("old projects get the Light row; Hold to compare leaves out lights, looks and effects", () => {
    const { project } = generated("cinematic");
    const old = { ...project, tracks: project.tracks.filter((t) => t.id !== TRACK_IDS.light) };
    const migrated = migrateProject(old);
    expect(migrated.tracks.map((t) => t.id)).toEqual(["text", "fx", "light", "grade", "v2", "v1", "a1", "a2"]);
    const withLook = { ...project, clips: project.clips.map((c) => (c.type === "media" ? { ...c, look: "noir" as const, effects: [{ id: "e", type: "glow" as const, enabled: true, amount: 1 }] } : c)) };
    const plain = withoutLooks(withLook);
    expect(plain.clips.some((c) => c.type === "fx")).toBe(false);
    expect(plain.clips.filter((c) => c.type === "media").every((c) => c.look === "none" && c.effects.length === 0)).toBe(true);
    expect(plain.clips.filter((c) => c.type === "media").length).toBe(withLook.clips.filter((c) => c.type === "media").length);
    expect(withoutLooks(withLook)).toBe(plain); // cached
  });
});

describe("feel and auto lights", () => {
  it("'As styled' adds no lights and keeps edits as before", () => {
    const a = generated(undefined);
    const b = generated("auto");
    expect(lightsOf(a.clips)).toHaveLength(0);
    expect(b.clips.map((c) => [c.start, c.duration, c.assetId, c.motion?.preset])).toEqual(a.clips.map((c) => [c.start, c.duration, c.assetId, c.motion?.preset]));
    expect(lightsOn({})).toBe(false);
    expect(lightsOn({ feel: "cinematic" })).toBe(true);
    expect(lightsOn({ feel: "cinematic", autoLights: false })).toBe(false);
    expect(speedOn({ feel: "high" })).toBe(true);
    expect(speedOn({ feel: "subtle" })).toBe(false);
  });

  for (const feel of ["dynamic", "cinematic", "high"] as Feel[]) {
    it(`${feel}: lights follow the music, never overlap, never repeat back to back`, () => {
      const { clips } = generated(feel);
      const lights = lightsOf(clips);
      expect(lights.length).toBeGreaterThan(0);
      const end = reelEnd(clips);
      for (let i = 0; i < lights.length; i++) {
        const c = lights[i];
        expect(c.gen?.reason).toBeTruthy();
        expect(c.start).toBeGreaterThanOrEqual(0);
        expect(c.start + c.duration).toBeLessThanOrEqual(end + 1e-3);
        if (i > 0) {
          expect(c.start).toBeGreaterThanOrEqual(lights[i - 1].start + lights[i - 1].duration - 0.021);
          if (c.fx!.light!.kind !== "solid") expect(c.fx!.light!.kind === lights[i - 1].fx!.light!.kind && c.gen?.reason === lights[i - 1].gen?.reason).toBe(false);
        }
      }
      // The drop (20 s in the test song) gets a light right on the hit.
      const drop = lights.find((c) => c.gen?.reason === "drop");
      expect(drop).toBeTruthy();
      expect(Math.abs(drop!.start - 20)).toBeLessThan(0.4);
      expect(drop!.fadeIn).toBe(0);
    });
  }

  it("cinematic ends with a fade to black; high energy pulses at the song's tempo", () => {
    const cin = lightsOf(generated("cinematic").clips);
    const last = cin[cin.length - 1];
    expect(last.fx!.light!.kind).toBe("solid");
    expect(last.gen?.reason).toBe("ending");
    const high = lightsOf(generated("high").clips);
    const pulse = high.find((c) => c.fx!.light!.kind === "pulse");
    if (pulse) expect(pulse.fx!.light!.speed).toBeCloseTo(1, 2); // 120 BPM
  });

  it("different seeds give different light plans", () => {
    const sig = (seed: string) => lightsOf(generated("cinematic", seed).clips).map((c) => `${c.fx!.light!.kind}@${c.start}`).join(",");
    const plans = new Set(["a", "b", "c", "d", "e"].map(sig));
    expect(plans.size).toBeGreaterThan(1);
  });

  it("keeps lights the user placed and plans around them", () => {
    const { project, assets } = fakeProject();
    project.style.feel = "cinematic";
    const mine = makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 19, duration: 3, fx: { kind: "light", intensity: 1, light: makeLight("neon") } });
    project.clips = [mine];
    const res = generateReel(project, assets, { seed: "s1", styleId: "auto", mode: "full" });
    const lights = lightsOf(res.clips);
    expect(lights.some((c) => c.id === mine.id)).toBe(true);
    for (const c of lights) if (c.id !== mine.id) expect(c.start >= 22 - 0.02 || c.start + c.duration <= 19 + 0.02).toBe(true);
  });

  it("the plan is empty without a feel that uses lights", () => {
    const { project, assets } = generated(undefined);
    const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main);
    expect(planLights({ seed: "x", feel: "subtle", duration: 30, bpm: 120, look: "none", sections: [{ start: 0, end: 30, label: "drop", energy: 0.9 }], buildUps: [], main, assets, keep: [] })).toEqual([]);
  });

  it("a song that is one medium part still gets a mood light, after the user's own light", () => {
    const { project, assets } = generated(undefined);
    const main = project.clips.filter((c) => c.trackId === TRACK_IDS.main).sort((a, b) => a.start - b.start);
    const end = reelEnd(main);
    const mineAtStart = makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: 2, fx: { kind: "light", intensity: 1, light: makeLight("rim") } });
    const mineAtEnd = makeClip({ trackId: TRACK_IDS.light, type: "fx", start: end - 2, duration: 2, fx: { kind: "light", intensity: 1, light: makeLight("solid") } });
    for (const feel of ["cinematic", "dynamic", "high"] as Feel[]) {
      const plan = planLights({ seed: "m", feel, duration: end, bpm: 120, look: "none", sections: [{ start: 0, end, label: "verse", energy: 0.55 }], buildUps: [], main, assets, keep: [mineAtStart, mineAtEnd] });
      expect(plan.length, feel).toBeGreaterThan(0);
      for (const c of plan) {
        expect(c.start).toBeGreaterThanOrEqual(2 - 0.02);
        expect(c.start + c.duration).toBeLessThanOrEqual(end - 2 + 0.02);
      }
    }
  });

  it("feels change the strength of the edit", () => {
    expect(FEELS.subtle.intensity).toBeLessThan(FEELS.balanced.intensity);
    expect(FEELS.high.intensity).toBeGreaterThan(FEELS.dynamic.intensity);
  });
});

describe("squeeze and stretch", () => {
  it("never shrink the picture below the frame", () => {
    for (const preset of ["squeeze", "stretch"] as const) {
      const kfs = buildMotionKeyframes({ preset, intensity: 1.6 }, { duration: 2, beats: [0.5, 1, 1.5] });
      const clip = makeClip({ trackId: "v1", type: "media", start: 0, duration: 2, keyframes: kfs });
      for (let t = 0; t <= 2; t += 0.01) {
        const tr = transformAt(clip, t);
        expect(Math.min(tr.scaleX, tr.scaleY)).toBeGreaterThanOrEqual(1.02);
      }
    }
    const sq = buildMotionKeyframes({ preset: "squeeze", intensity: 1 }, { duration: 2, beats: [0.5, 1, 1.5] });
    const clip = makeClip({ trackId: "v1", type: "media", start: 0, duration: 2, keyframes: sq });
    const hit = transformAt(clip, 0.5);
    expect(hit.scaleX).toBeGreaterThan(hit.scaleY);
  });
});

describe("speed edits", () => {
  it("every edit has increasing keyframes and sensible speeds", () => {
    for (const s of SPEED_EDIT_IDS) {
      const k = speedKeyframes(s, 2, { beats: [0.5, 1, 1.5] });
      if (s === "none") {
        expect(k).toEqual([]);
        continue;
      }
      expect(k.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < k.length; i++) expect(k[i].t).toBeGreaterThan(k[i - 1].t);
      for (const q of k) {
        expect(q.v).toBeGreaterThanOrEqual(0.05);
        expect(q.v).toBeLessThanOrEqual(2.5);
      }
    }
  });

  it("freeze stops on the hit, ramp is slow right after it", () => {
    const clip = makeClip({ trackId: "v1", type: "media", start: 0, duration: 2, sourceIn: 1 });
    const frozen = applySpeedEdit(clip, "freeze", 12, { hit: 0.5 });
    const span = (from: number, to: number) => sourceSpan({ ...frozen, duration: to }) - sourceSpan({ ...frozen, duration: from });
    expect(span(0.55, 0.7)).toBeLessThan(0.02);
    const ramp = applySpeedEdit(clip, "ramp", 12, { hit: 0.5 });
    const rs = (from: number, to: number) => sourceSpan({ ...ramp, duration: to }) - sourceSpan({ ...ramp, duration: from });
    expect(rs(0, 0.3)).toBeGreaterThan(rs(0.55, 0.85) * 3);
    expect(speedEditOf(ramp)).toBe("ramp");
    expect(speedEditOf(applySpeedEdit(ramp, "none", 12))).toBe("none");
  });

  it("always fits inside the video", () => {
    for (const s of SPEED_EDIT_IDS) {
      const clip = makeClip({ trackId: "v1", type: "media", start: 0, duration: 3, sourceIn: 2.5 });
      const done = applySpeedEdit(clip, s, 4, { beats: [0.5, 1, 1.5, 2, 2.5] });
      expect(done.sourceIn).toBeGreaterThanOrEqual(0);
      expect(done.sourceIn + sourceSpan(done)).toBeLessThanOrEqual(4 + 1e-3);
    }
  });

  it("auto-edit puts speed edits on some video clips (Dynamic) and none when off", () => {
    const on = generated("high", "v1", 6).clips.filter((c) => c.speedEdit);
    expect(on.length).toBeGreaterThan(0);
    for (const c of on) expect(c.keyframes.speed?.length).toBeGreaterThan(1);
    const off = generated(undefined, "v1", 6).clips.filter((c) => c.speedEdit || c.keyframes.speed?.length);
    expect(off).toHaveLength(0);
  });
});

describe("bass hits", () => {
  function feat(hitsAt: number[], n = 400): Features {
    const bassEnv = new Float64Array(n);
    const bassDb = new Float64Array(n).fill(-30);
    for (let t = 0; t < n; t++) bassEnv[t] = 0.05 + 0.02 * Math.sin(t * 1.3);
    for (const h of hitsAt) {
      bassEnv[h] = 3;
      bassEnv[h + 1] = 1.2;
      bassDb[h] = -6;
      bassDb[h + 1] = -8;
    }
    return { sr: 22050, hop: 512, n, onsetEnv: bassEnv, bassEnv, bassDb, percEnv: bassEnv, rms: new Float64Array(n), active: new Uint8Array(n).fill(1), chroma: new Float64Array(n * 12) };
  }
  const fps = 22050 / 512;

  it("finds kicks in the low band and nothing in the quiet rumble", () => {
    const at = [40, 83, 126, 169, 212];
    const hits = detectBassHits(feat(at));
    expect(hits.map((h) => Math.round(h.time * fps))).toEqual(at);
    for (const h of hits) expect(h.strength).toBeGreaterThan(0.9);
    expect(detectBassHits(feat([]))).toEqual([]);
  });

  it("marks the beats that land on a bass hit", () => {
    const beats = [{ time: 1 }, { time: 1.5 }, { time: 2 }];
    expect(markBassBeats(beats, [{ time: 1.03 }, { time: 2.2 }]).map((b) => !!b.bass)).toEqual([true, false, false]);
  });
});
