import { describe, expect, it } from "vitest";
import { softer } from "@/lib/client/steps-prefs";
import { createProject, migrateProject } from "@/lib/engine/project";
import { firstSteps, newSteps, sampleClips, sampleSong, STEP_LOOKS, surprise, withPreset } from "@/lib/engine/beat-steps";
import { ART_SETS, artAt, artOf, DRAWN_SETS, newArt } from "@/lib/engine/beat-steps-art";
import { ballAt, cameraAt, TUBE_R, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { lookPhotos, newHidden, newPair, newPlace } from "@/lib/engine/beat-steps-story";
import { autoName, exportName, fileSafe, themeName } from "@/lib/engine/file-name";
import type { BeatStepsLook, Project, StepHit } from "@/lib/engine/types";

const look = (l: Partial<BeatStepsLook> = {}): BeatStepsLook => ({ ...firstSteps().look, ...l });
/** Songs of every kind: slow, fast, with runs of notes and with silent parts. */
const songs: Record<string, (i: number) => number> = { slow: () => 0.8, even: () => 0.5, fast: () => 0.16, mixed: (i) => [0.5, 0.25, 0.12, 0.13, 0.9, 0.3][i % 6], silent: (i) => (i % 9 === 8 ? 3.4 : 0.45), rails: (i) => [0.75, 1.5][i % 2], rails2: (i) => [0.5, 1.4, 1.31][i % 3], rails3: (i) => (i % 4 === 3 ? 1.6 : 0.5) };
const layout = (kind: string, l: BeatStepsLook = look(), seed = "a", ratio = 9 / 16, secs = 20, drop = false): StepsLayout => {
  const song = sampleSong(secs);
  const hits: StepHit[] = [];
  for (let t = 0.6, i = 0; t < secs - 0.6; t += songs[kind](i++)) hits.push({ t: Math.round(t * 1000) / 1000, p: [0.95, 0.4, 0.7, 0.5][i % 4] });
  song.hits = hits;
  if (drop) song.drop = hits.find((h) => h.t > secs / 2)!.t;
  const clips = sampleClips(l, song, secs, seed);
  return stepsScene(clips[0], clips, ratio).layout;
};
const all = Object.keys(songs).flatMap((k) => ["a", "b", "c"].map((seed) => [k, seed] as const));

describe("Light tubes: the way of the ball", () => {
  it("touches the side of a tube on every beat", () => {
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      const tubes = l.steps.filter((s) => s.round && s.on == null);
      expect(tubes.length, kind).toBeGreaterThan(5);
      for (const s of tubes) {
        const b = ballAt(l, s.at)!;
        expect(Math.abs(Math.hypot(b.x - s.x, b.y - s.y) - TUBE_R - l.r), `${kind}${seed} at ${s.at}`).toBeLessThan(0.02);
      }
    }
  });
  it("never goes through a tube", () => {
    for (const [kind, seed] of all) {
      const l = layout(kind, look(), seed);
      const until = l.ending?.from ?? l.end;
      let worst = 9;
      for (let t = l.start; t < until; t += 0.01) {
        const b = ballAt(l, t);
        if (b) for (const s of l.steps) if (s.round && Math.abs(s.at - t) < 4) worst = Math.min(worst, Math.hypot(b.x - s.x, b.y - s.y) - TUBE_R - l.r);
      }
      expect(worst, `${kind}${seed}`).toBeGreaterThan(-0.12);
    }
  });
  it("never goes through a tube when it nearly falls before the big moment", () => {
    for (const kind of Object.keys(songs))
      for (const seed of ["a", "b", "c", "d", "e"]) {
        const l = layout(kind, look({ almost: true }), seed, 9 / 16, 20, true);
        for (let t = l.start; t < (l.ending?.from ?? l.end); t += 0.01) {
          const b = ballAt(l, t);
          if (b) for (const s of l.steps) if (s.round && Math.abs(s.at - t) < 4) expect(Math.hypot(b.x - s.x, b.y - s.y) - TUBE_R - l.r, `${kind}${seed} at ${t}`).toBeGreaterThan(-0.13);
        }
      }
  });
  it("the tubes don't stand in each other, and are inside the picture", () => {
    for (const ratio of [9 / 16, 4 / 5, 1, 16 / 9])
      for (const [kind, seed] of all) {
        const l = layout(kind, look(), seed, ratio);
        const tubes = l.steps.filter((s) => s.round && s.on == null);
        const half = Math.min(3.4, (l.view * ratio) / 2);
        tubes.forEach((s, i) => {
          expect(Math.abs(s.x) + TUBE_R, `${kind}${seed}`).toBeLessThanOrEqual(half + 0.02);
          for (const q of tubes.slice(i + 1, i + 8)) expect(Math.hypot(q.x - s.x, q.y - s.y), `${kind}${seed} ${s.at} ${q.at}`).toBeGreaterThan(TUBE_R * 2);
        });
      }
  });
  it("goes from one side to the other, and rolls where nothing is played", () => {
    const { steps, rails } = layout("even");
    const sides = steps.map((s) => Math.sign(s.x - (ballAt(layout("even"), s.at)!.x)));
    expect(sides.slice(1).filter((s, i) => s !== sides[i]).length).toBeGreaterThan(sides.length * 0.9);
    expect(rails.length).toBeLessThan(2);
    expect(layout("silent").rails.length).toBeGreaterThan(1);
  });
  it("two balls fall on real tubes, and meet on a board; flat there are only boards", () => {
    const { steps } = layout("even", look({ pair: newPair() }));
    expect(steps.filter((s) => s.round).length).toBeGreaterThan(5);
    expect(steps.filter((s) => s.round).every((s) => Math.sign(s.x) === (s.who ? 1 : -1))).toBe(true);
    expect(layout("even", look({ style: "glow" })).steps.some((s) => s.round)).toBe(false);
  });
});

describe("Light tubes: pictures on the wall", () => {
  it("hang beside the tubes, apart from each other, and some are always seen", () => {
    for (const set of DRAWN_SETS)
      for (const kind of ["slow", "even", "mixed"]) {
        const l = layout(kind, look({ art: newArt(set) }));
        expect(l.art!.length, kind).toBeGreaterThan(3);
        const known = [...ART_SETS[set].large, ...ART_SETS[set].small];
        for (const a of l.art!) expect(known).toContain(a.key);
        l.art!.forEach((a, i) => l.art!.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.size + b.size) * 0.4)));
        let none = 0;
        let n = 0;
        for (let t = 0.5; t < 14; t += 0.5, n++) if (!artAt(l, t, cameraAt(l, t)).length) none++;
        expect(none / n, `${set} ${kind}`).toBeLessThan(0.25);
      }
  });
  it("the own photos hang between the drawings, or alone", () => {
    const mixed = layout("even", look({ art: { on: true, set: "pets", photos: ["p1"] } })).art!;
    expect(mixed.some((a) => a.photo && a.key === "p1") && mixed.some((a) => !a.photo)).toBe(true);
    // The same photo is never next to itself.
    mixed.forEach((a, i) => i && expect(a.photo && mixed[i - 1].photo).toBe(false));
    const alone = layout("even", look({ art: { on: true, set: "mine", photos: ["p1", "p2"] } })).art!;
    expect(alone.length).toBeGreaterThan(3);
    expect(alone.every((a) => a.photo)).toBe(true);
    expect(layout("even", look({ art: { on: true, set: "mine", photos: [] } })).art).toEqual([]);
  });
  it("not in the sky, over a hidden picture or in the own place; and they are saved with the reel", () => {
    expect(artOf(look())).toBeTruthy();
    for (const l of [look({ wall: "sky" }), look({ wall: "video" }), look({ style: "glow" }), look({ hidden: newHidden("h", 1) }), look({ place: newPlace("x", 1) }), look({ art: { ...newArt(), on: false } }), newSteps().look]) expect(artOf(l)).toBeNull();
    expect(lookPhotos(look({ art: { on: true, set: "love", photos: ["p1", "p2"] } }))).toEqual(["p1", "p2"]);
  });
  it("another ready look keeps the own photos, and takes drawings away with their look", () => {
    const mine = look({ art: { on: true, set: "pets", photos: ["p1"] } });
    expect(withPreset(mine, "chrome").art).toMatchObject({ on: true, photos: ["p1"] });
    expect(withPreset(look(), "chrome").art?.on).toBe(false);
    expect(withPreset(mine, "calm").art).toMatchObject({ on: true, set: "love", photos: ["p1"] });
    for (let i = 0; i < 60; i++) expect(surprise(mine, Math.random).art?.photos).toEqual(["p1"]);
  });
});

describe("Everything starts softer", () => {
  it("in every ready look", () => {
    for (const { id } of STEP_LOOKS) {
      const l = withPreset(newSteps().look, id);
      expect([l.ballSize < 1, l.ballGlow <= 0.6, l.glow <= 0.75, l.power <= 0.7, l.bright <= 0.5], id).toEqual([true, true, true, true, true]);
    }
  });
  it("what was remembered of the bright ones doesn't come back; the user's own things do", () => {
    const old = { ...newSteps(), on: "beats" as const, look: { ...newSteps().look, ballSize: 1.4, ballGlow: 1, glow: 1, power: 1, bright: 0.72, name: "SAI", nameGrid: ["#"], ending: "name" as const } };
    const now = softer({ setup: old, style: { reelLength: 30 } }, 1);
    expect(now.setup!.look).toMatchObject({ step: "tube", ballGlow: 0.5, ballSize: 0.85, name: "SAI", ending: "name" });
    expect([now.setup!.on, now.setup!.preset, now.style.reelLength]).toEqual(["beats", "tubes", 30]);
    expect(softer(now, 2)).toBe(now);
    const ball = softer({ setup: { ...old, look: { ...old.look, ball: "photo", photo: "me", ballColors: ["#111111", "#222222", "#333333"] } }, style: {} }, 1);
    expect(ball.setup!.look).toMatchObject({ ball: "photo", photo: "me", step: "tube", ballColors: ["#111111", "#222222", "#333333"] });
    expect(softer({ setup: { ...old, preset: "neon", look: { ...old.look, style: "glow" } }, style: {} }, 1).setup).toMatchObject({ preset: "neon", look: { style: "glow", step: "neon" } });
    expect(softer({ setup: null, style: {} }, 1)).toEqual({ setup: null, style: {} });
    // Before 1.0.64 looks had no style; nextSteps() knows them by that.
    const first: BeatStepsLook = { ...old.look };
    delete first.style;
    const before = { setup: { ...old, look: first }, style: {} };
    expect(softer(before, 1)).toBe(before);
  });
  it("only new reels get the smaller halo and flash: a saved look has no mark and doesn't get one", () => {
    expect(firstSteps().look.soft).toBe(true);
    expect(STEP_LOOKS.every((l) => withPreset(newSteps().look, l.id).soft)).toBe(true);
    const old: BeatStepsLook = { ...newSteps().look, power: 0.5, ballGlow: 0.5 };
    delete old.soft;
    const saved = migrateProject({ ...createProject("1", "x"), steps: { ...newSteps(), look: old } });
    expect(saved.steps!.look.soft).toBeUndefined();
  });
  it("a new mix never throws the user's own wall photos away", () => {
    let n = 7;
    const pick = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const art = { on: true, set: "mine" as const, photos: ["a", "b"] };
    for (const l of [look({ art }), look({ art, style: "glow" }), look({ art, hidden: { ...newHidden(), on: true, photo: null } }), look({ art, hidden: { ...newHidden(), on: true, photo: "h" } })])
      for (let i = 0; i < 200; i++) expect(surprise(l, pick).art?.photos).toEqual(["a", "b"]);
  });
});

describe("The name of a saved video", () => {
  const now = new Date(2027, 0, 1, 18, 5);
  const p = (x: Partial<Project>): Project => ({ ...createProject("1", "My trip"), ...x });
  it("is the theme, the date and the time", () => {
    expect(autoName(p({ steps: firstSteps() }), now)).toBe("Light-tubes_2027-01-01_18-05");
    expect(autoName(p({ steps: { ...firstSteps(), preset: "guitar" } }), now)).toBe("Guitar-cafe_2027-01-01_18-05");
    expect(themeName(p({ steps: { ...firstSteps(), preset: "mix" } }))).toBe("Beat Steps");
    const base = p({});
    expect(themeName(p({ style: { ...base.style, presetId: "auto" } }))).toBe("Reel");
  });
  it("is the user's own when there is one; the old “my-reel” wasn't", () => {
    const own = (fileName: string) => p({ steps: firstSteps(), exportSettings: { ...createProject("1", "x").exportSettings, fileName } });
    expect(exportName(own("Diwali night!"), now)).toBe("Diwali-night");
    for (const empty of ["", "  ", "దీపావళి"]) expect(exportName(own(empty), now)).toBe("Light-tubes_2027-01-01_18-05");
    expect(migrateProject(own("my-reel")).exportSettings.fileName).toBe("");
    expect(migrateProject(own("trip")).exportSettings.fileName).toBe("trip");
    // The name goes through the same cleaning again when the file is written.
    expect(fileSafe(autoName(own(""), now))).toBe(autoName(own(""), now));
  });
});
