import { createCanvas } from "@napi-rs/canvas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { firstSteps, looksOf, newSteps, sampleClips, sampleSong, stepsClips, surprise, withPreset } from "@/lib/engine/beat-steps";
import { ballAt, cameraAt, edgeOf, missAt, slowTime, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { nextSteps, rememberFloor, rememberSteps } from "@/lib/client/steps-prefs";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { createProject, migrateProject } from "@/lib/engine/project";
import { projectAssetIds } from "@/lib/local/backup";
import { clipPhotos, cropOf, holeOf, newFloor, newHidden, newPair, piecesAt } from "@/lib/engine/beat-steps-story";
import type { Asset, BeatStepsLook, BeatStepsSetup, BeatStepsSong } from "@/lib/engine/types";

/** A song with beats every `gap` seconds, runs of fast notes, and the big moment at `drop`. */
function song(gap: number, seconds: number, drop: number, o: { hole?: number; fast?: boolean; from?: number } = {}): BeatStepsSong {
  const hits: BeatStepsSong["hits"] = [];
  for (let i = 0; ; i++) {
    const t = Math.round(((o.from ?? 0.6) + i * gap) * 1000) / 1000;
    if (t > seconds) break;
    hits.push({ t, p: [0.95, 0.45, 0.75, 0.5][i % 4] });
    if (o.fast && i % 3 === 0) for (const k of [0.25, 0.5, 0.75]) hits.push({ t: Math.round((t + gap * k) * 1000) / 1000, p: 0.3 });
  }
  const at = hits.reduce((a, b) => (Math.abs(b.t - drop) < Math.abs(a.t - drop) ? b : a)).t;
  return { ...sampleSong(seconds), hits: hits.filter((h) => !(o.hole && h.t < at - 1e-6 && h.t > at - o.hole)), drop: at };
}
const lay = (look: Partial<BeatStepsLook>, s: BeatStepsSong, seconds = 15, seed = "a", ratio = 9 / 16): StepsLayout => {
  const clips = sampleClips({ ...newSteps().look, words: false, ...look }, s, seconds, seed);
  return stepsScene(stepsClips(clips)[0], clips, ratio).layout;
};
/** How far the ball's middle is from a step. */
const away = (l: StepsLayout, i: number, t: number) => {
  const [s, b] = [l.steps[i], ballAt(l, t)!];
  const [c, n] = [Math.cos(s.tilt), Math.sin(s.tilt)];
  const [dx, dy] = [b.x - s.x, b.y - s.y];
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * n) - s.len / 2), Math.max(0, Math.abs(dy * c - dx * n) - s.h / 2));
};
const smoothWay = (l: StepsLayout, seconds: number) => {
  let last = ballAt(l, 0)!;
  let worst = 0;
  for (let t = 1 / 60; t < seconds; t += 1 / 60) {
    const b = ballAt(l, t)!;
    worst = Math.max(worst, Math.hypot(b.x - last.x, b.y - last.y));
    last = b;
  }
  return worst;
};
const SONGS: [string, BeatStepsSong][] = [];
for (const gap of [0.32, 0.45, 0.6, 0.85]) for (const fast of [false, true]) for (const hole of [0, 1, 2.2]) SONGS.push([`${gap} s${fast ? ", fast notes" : ""}${hole ? `, silent for ${hole} s before the drop` : ""}`, song(gap, 15, 7, { fast, hole })]);

describe("Almost falls", () => {
  it.each(SONGS)("keeps every landing on its beat: %s", (_, s) => {
    for (const [seed, ratio] of [["a", 9 / 16], ["b", 9 / 16], ["c", 0.8], ["d", 16 / 9]] as const) {
      const plain = lay({}, s, 15, seed, ratio);
      const l = lay({ almost: true }, s, 15, seed, ratio);
      expect(l.steps.map((x) => x.at)).toEqual(plain.steps.map((x) => x.at));
      expect(l.miss).toBeTruthy();
      const m = l.miss!;
      expect(m.to).toBeCloseTo(l.drop!, 6);
      expect(m.slip).toBeGreaterThan(m.from);
      // The ball touches the step at every landing, also at the small ones on the way to the edge.
      l.steps.forEach((x, i) => {
        if (!x.air) expect(Math.abs(away(l, x.on ?? i, x.at) - l.r), `landing ${i} at ${x.at}`).toBeLessThan(0.06);
      });
      // It never sinks into the step it hangs on or the one it is saved on.
      const held = l.steps.findIndex((x) => x.at === m.from);
      const big = l.steps.findIndex((x) => x.at === m.to);
      for (let t = m.from; t <= m.to + 0.1; t += 0.01) for (const i of [held, big]) expect(away(l, i, t), `at ${t}`).toBeGreaterThan(l.r - 0.07);
      expect(smoothWay(l, 15)).toBeLessThan(0.8);
      // Its middle is over the edge before it falls, and it stays in the picture.
      expect(Math.abs(ballAt(l, m.slip)!.x - m.x)).toBeLessThan(0.1);
      for (let t = m.from; t <= m.to; t += 0.05) {
        const c = cameraAt(l, t);
        const b = ballAt(l, t)!;
        expect(Math.abs(b.x - c.x)).toBeLessThan((c.view * ratio) / 2);
        expect(Math.abs(b.y - c.y)).toBeLessThan(c.view / 2);
      }
    }
  });

  it("only where the song leaves time for it", () => {
    expect(edgeOf([{ at: 1 }, { at: 1.1 }], 1.1)).toBeNull();
    // Two notes close together: the big moment is the nearer one.
    expect(edgeOf([{ at: 5 }, { at: 6 }, { at: 7 }, { at: 7.1 }], 7.1)!.drop).toBe(3);
    expect(edgeOf([{ at: 1 }, { at: 2 }, { at: 7 }], 7)).toBeNull();
    expect(edgeOf([{ at: 1 }, { at: 2 }, { at: 3 }], null)).toBeNull();
    expect(lay({}, SONGS[0][1]).miss).toBeNull();
  });

  it("holds its breath, and time in the air slows down without jumping back", () => {
    const l = lay({ almost: true }, song(0.6, 15, 7));
    expect(missAt(l, l.miss!.from - 0.1)).toBe(0);
    expect(missAt(l, l.miss!.slip)).toBeGreaterThan(0.9);
    expect(missAt(l, l.miss!.to + 0.5)).toBe(0);
    for (let t = 0; t < 14; t += 0.1) expect(slowTime(l, t + 0.1)).toBeGreaterThan(slowTime(l, t));
  });

  it("fast endless notes still leave no step inside another one's way", () => {
    const l = lay({ almost: true }, song(0.13, 15, 7));
    expect(smoothWay(l, 15)).toBeLessThan(0.8);
  });
});

describe("Endless tower", () => {
  it("the ball enters the next reel where it left this one", () => {
    for (const seed of ["a", "b"]) for (const ending of ["heart", "none"] as const) for (const from of [0.05, 0.6, 1.1, 3.5]) for (let n = 1; n < 6; n++) {
      const s = song(0.5, 15, 7, { from });
      const one = lay({ floor: { ...newFloor(), n }, ending }, s, 15, seed);
      const two = lay({ floor: { ...newFloor(), n: n + 1 }, ending }, s, 15, `${seed}2`);
      const ground = one.slabs.find((x) => !x.up)!;
      const ceiling = two.slabs.find((x) => x.up)!;
      expect(ground.x).toBeCloseTo(ceiling.x, 6);
      // Through both holes, with room at the sides.
      for (const [l, slab] of [[one, ground], [two, ceiling]] as const) {
        let crossed = false;
        for (let t = 0; t < 15; t += 1 / 120) {
          const b = ballAt(l, t)!;
          if (Math.abs(b.y - slab.y) > 0.3) continue;
          crossed = true;
          expect(Math.abs(b.x - slab.x), `floor ${n}, from ${from}, ${ending}, at ${t}`).toBeLessThan(slab.gap - l.r + 0.02);
        }
        if (slab === ground || from > 0.5) expect(crossed).toBe(true);
      }
      // The hole is seen, and the ball is gone at the end.
      const c = cameraAt(one, 14.6);
      expect(ground.y - (c.y - c.view / 2)).toBeGreaterThan(0.8);
      expect(ballAt(one, 14.98)!.y).toBeLessThan(ground.y - 0.4);
      expect(smoothWay(two, 15)).toBeLessThan(0.8);
      expect(one.slabs.some((x) => x.up)).toBe(n > 1);
    }
  });

  it("holes change sides and stay in the picture", () => {
    for (let n = 1; n < 40; n++) {
      expect(Math.sign(holeOf(n))).toBe(-Math.sign(holeOf(n + 1)));
      expect(Math.abs(holeOf(n))).toBeLessThanOrEqual(0.92);
    }
  });
});

describe("Hidden picture", () => {
  const hidden = { ...newHidden("pic", 0.75), x: 0.5, y: 0.3 };

  it.each([["few", 0.85, false], ["many", 0.32, true]] as const)("%s landings: all but the last spot is uncovered by them", (_, gap, fast) => {
    const l = lay({ hidden }, song(gap, 15, 7, { fast }));
    const m = l.mosaic!;
    expect(m.at.length).toBe(m.cols * m.rows);
    const ats = new Set(l.steps.map((s) => s.at));
    const late = [...m.at].filter((t) => t === m.shown);
    expect(late.length).toBeGreaterThanOrEqual(3);
    expect(late.length / m.at.length).toBeLessThan(0.25);
    expect([...m.at].filter((t) => t !== m.shown).every((t) => ats.has(t))).toBe(true);
    // Every landing does something.
    expect([...m.hit].every((i) => i >= 0)).toBe(true);
    // The face is dark until the end; then all is there.
    const face = Math.floor(((hidden.y - m.crop.y) / m.crop.h) * m.rows) * m.cols + Math.floor(((hidden.x - m.crop.x) / m.crop.w) * m.cols);
    expect(m.at[face]).toBe(m.shown);
    const out = new Float32Array(m.at.length * 2);
    piecesAt(m, l.steps, m.shown + 0.2, 1, out);
    expect([...m.at].every((_t, i) => out[i * 2] === 1)).toBe(true);
    expect(m.shown).toBeGreaterThan(l.ending!.from);
    expect(m.shown).toBeLessThan(l.end - 0.5);
  });

  it("the photo is never stretched, and the chosen spot stays in", () => {
    for (const ratio of [0.4, 0.56, 0.75, 1, 1.5, 2.2]) for (const [x, y] of [[0.05, 0.1], [0.5, 0.5], [0.95, 0.9]]) {
      const c = cropOf({ ...hidden, ratio, x, y }, 9 / 16);
      expect((c.w * ratio) / c.h).toBeCloseTo(c.ratio, 5);
      expect(x).toBeGreaterThanOrEqual(c.x - 1e-9);
      expect(x).toBeLessThanOrEqual(c.x + c.w + 1e-9);
      expect(y).toBeGreaterThanOrEqual(c.y - 1e-9);
      expect(y).toBeLessThanOrEqual(c.y + c.h + 1e-9);
    }
  });

  it("the ball sits on the frame at the end, above the picture", () => {
    const l = lay({ hidden }, song(0.5, 15, 7));
    const b = ballAt(l, l.ending!.beats[0].at)!;
    expect(b.y - l.r).toBeGreaterThan(l.ending!.y + l.mosaic!.small.h / 2);
  });

  it("without a photo, or switched off, nothing changes", () => {
    const s = song(0.5, 15, 7);
    const plain = lay({}, s);
    for (const h of [newHidden(null), { ...hidden, on: false }]) expect(lay({ hidden: h }, s).steps).toEqual(plain.steps);
    expect(lay({ floor: { ...newFloor(), on: false } }, s).legs).toEqual(plain.legs);
  });
});

describe("All of them together", () => {
  it("one reel can have the picture, the floor and the near miss, also a short or silent one", () => {
    const look = { hidden: { ...newHidden("pic", 1.5), text: "It's Bruno!" }, floor: { ...newFloor(), n: 3 }, almost: true };
    for (const seconds of [2, 6, 15, 60]) for (const ratio of [9 / 16, 0.8, 1, 16 / 9]) {
      const l = lay(look, song(0.5, seconds, seconds * 0.4), seconds, "x", ratio);
      for (let t = 0; t < seconds; t += 0.1) {
        const [b, c] = [ballAt(l, t)!, cameraAt(l, t)];
        expect([b.x, b.y, c.x, c.y, c.view].every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("a ready look and “Surprise me” keep them", () => {
    const look = { ...newSteps().look, hidden: newHidden("pic"), floor: newFloor(), almost: true };
    for (const next of [withPreset(look, "neon"), surprise(look, () => 0.3)]) expect([next.hidden, next.floor, next.almost]).toEqual([look.hidden, look.floor, true]);
  });
});

describe("What the review found", () => {
  it("lights the shape on every beat, also while the ball falls out of the floor", () => {
    const s = song(0.4, 15, 7);
    const heard = (l: StepsLayout) => [...l.steps.map((x) => x.at), ...l.ending!.beats.map((b) => b.at)];
    const l = lay({ floor: newFloor() }, s);
    for (const h of s.hits.filter((x) => x.t > 14 && x.t < 14.95)) expect(heard(l).some((t) => Math.abs(t - h.t) < 0.02), `${h.t}`).toBe(true);
    // A light, but no landing: the ball flies on as it was.
    const air = l.ending!.beats.filter((b) => b.air);
    expect(air.length).toBeGreaterThan(0);
    for (const b of air) expect(ballAt(l, b.at + 0.01)!.since).toBeGreaterThan(0.05);
    expect(lay({}, s).ending!.beats.some((b) => b.air)).toBe(false);
  });

  it("makes the step it is held on large enough for every word on it", () => {
    const s = song(0.6, 15, 7);
    const plain = lay({ almost: true, step: "glass", words: true }, s);
    const first = plain.steps.find((x) => x.on != null)!.on!;
    const at = plain.steps[first + 1].at;
    const read: BeatStepsSong = { ...s, hits: s.hits.map((h) => (Math.abs(h.t - at) < 0.02 ? { ...h, word: "beautiful day" } : h)) };
    const l = lay({ almost: true, step: "glass", words: true }, read);
    expect(l.steps[first].h).toBeGreaterThan(plain.steps[first].h * 1.5);
    expect(l.steps[first].len).toBeGreaterThanOrEqual(plain.steps[first].len);
    expect(l.steps.map((x) => x.at)).toEqual(plain.steps.map((x) => x.at));
  });
});

describe("Pictures and what the next reel takes over", () => {
  const surface = (width: number, height: number): Surface => {
    const canvas = createCanvas(width, height) as never;
    return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
  };
  const look = (more: Partial<BeatStepsLook>): BeatStepsLook => ({ ...newSteps().look, words: false, ...more });
  const project = (l: BeatStepsLook) => {
    const p = createProject("p", "t");
    p.clips = sampleClips(l, song(0.5, 15, 7), 15);
    p.steps = { ...newSteps(), look: l };
    return p;
  };

  it("the photo is loaded, exported and backed up, next to the ball's own", () => {
    const p = project(look({ ball: "photo", photo: "ball", hidden: newHidden("pic") }));
    expect(clipPhotos(p.clips[0]).sort()).toEqual(["ball", "pic"]);
    expect(projectAssetIds(p)).toEqual(expect.arrayContaining(["ball", "pic"]));
    p.steps = null;
    expect(projectAssetIds(p)).toEqual(expect.arrayContaining(["ball", "pic"]));
  });

  it("draws the photo when it is whole, and coloured pieces when the file is gone", () => {
    const green = createCanvas(60, 80);
    const c = green.getContext("2d");
    c.fillStyle = "#20ff40";
    c.fillRect(0, 0, 60, 80);
    const p = project(look({ style: "glow", hidden: newHidden("pic"), floor: { ...newFloor(), n: 2 }, almost: true }));
    const amount = (t: number, there = true) => {
      const s = surface(108, 192);
      renderFrame(s, p, t, { pool: new SurfacePool(surface, 108, 192), factory: surface, assets: there ? { pic: { id: "pic", kind: "image" } as Asset } : {}, quality: "export", getFrame: () => ({ image: green as never, width: 60, height: 80 }) });
      const d = s.ctx.getImageData(0, 0, 108, 192).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 90 && d[i + 1] > d[i] * 1.8 && d[i + 1] > d[i + 2] * 1.6) n++;
      return n;
    };
    expect(amount(1)).toBeLessThan(amount(9));
    expect(amount(14)).toBeGreaterThan(1500);
    expect(amount(14, false)).toBeLessThan(200);
  });

  describe("the next reel", () => {
    beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} }));
    const after = (l: Partial<BeatStepsLook>, preset = "chrome") => {
      const p = createProject("p", "t");
      p.steps = { ...newSteps(), preset, look: look(l) };
      rememberSteps(p);
      return nextSteps();
    };

    it("is the next floor with another look, and wants another photo", () => {
      const n = after({ floor: { ...newFloor(), n: 4, word: "DAY" }, hidden: { ...newHidden("pic"), text: "Me" }, almost: true });
      expect(n.look.floor).toMatchObject({ on: true, n: 5, word: "DAY" });
      expect(n.preset).toBe("stage");
      expect(n.look.ball).toBe("gold");
      expect(n.look.hidden).toMatchObject({ on: true, photo: null, text: "" });
      expect(n.look.almost).toBe(true);
    });

    it("leaves out the looks that have no room in the tower: the next floor is still a floor", () => {
      const ids = looksOf("3d").filter((l) => l.look.step !== "toy").map((l) => l.id);
      expect(ids.length).toBeLessThan(looksOf("3d").length);
      const seen: (string | null | undefined)[] = [];
      for (const preset of ["toys", ...ids]) {
        const n = after({ floor: { ...newFloor(), n: 2 } }, preset);
        expect([n.look.floor!.on, n.look.floor!.n]).toEqual([true, 3]);
        expect(n.look.step).not.toBe("toy");
        seen.push(n.preset);
      }
      expect(new Set(seen)).toEqual(new Set(ids));
    });

    it("goes on from the number that was changed on the timeline, with the rest as it was", () => {
      after({ floor: newFloor(), ball: "fire" });
      const p = createProject("p", "t");
      p.steps = { ...newSteps(), look: look({ floor: { ...newFloor(), n: 8, fresh: false }, ball: "gold" }) };
      rememberFloor(p);
      expect([nextSteps().look.floor!.n, nextSteps().look.ball]).toEqual([9, "fire"]);
      // A tower has one ball: the two of the last reel do not come along.
      const two = createProject("q", "t");
      two.steps = { ...newSteps(), look: look({ pair: newPair() }) };
      rememberSteps(two);
      rememberFloor(p);
      expect([nextSteps().look.pair!.on, nextSteps().look.floor!.on]).toEqual([false, true]);
    });

    it("keeps its look when that is wanted, and the own photo on the ball always", () => {
      const same = after({ floor: { ...newFloor(), fresh: false }, ball: "fire" });
      expect([same.preset, same.look.ball, same.look.floor!.n]).toEqual(["chrome", "fire", 2]);
      expect(after({ floor: newFloor(), ball: "photo", photo: "me" }).look).toMatchObject({ ball: "photo", photo: "me" });
      expect(after({ floor: { ...newFloor(), on: false, n: 3 } }).look.floor!.n).toBe(3);
    });

    it("starts on the beats: an “Auto” from before, which nobody chose, becomes that once; notes chosen since then stay", () => {
      expect(firstSteps()).toMatchObject({ on: "beats", mainBeats: true });
      const p = createProject("p", "t");
      const next = (setup: Partial<BeatStepsSetup>) => {
        p.steps = { ...newSteps(), look: look({}), ...setup };
        rememberSteps(p);
        return nextSteps();
      };
      // The same after every kind of reel: a plain one, a floor of the tower, and one from before there was a 3D look.
      const flat = look({});
      delete flat.style;
      for (const l of [look({}), look({ floor: newFloor() }), flat]) {
        expect(next({ on: "auto", look: l })).toMatchObject({ on: "beats", mainBeats: true });
        expect(next({ on: "auto", look: l, mainBeats: true })).toMatchObject({ on: "auto", mainBeats: true });
        // What was chosen by hand stays.
        for (const on of ["all", "beats", "half", "strong", "heavy"] as const) expect(next({ on, look: l })).toMatchObject({ on, mainBeats: true });
      }
      // Notes, chosen in that next reel, go on from reel to reel.
      const chosen = next({ ...next({ on: "auto" }), on: "auto" });
      expect([chosen.on, next(chosen).on]).toEqual(["auto", "auto"]);
      // A reel that is saved already keeps landing on its notes.
      const old = { ...newSteps(), on: "auto" as const };
      expect(migrateProject({ ...createProject("1", "x"), steps: old }).steps).toEqual(old);
    });
  });
});
