import { afterEach, describe, expect, it, vi } from "vitest";
import { newSteps, sampleClips, setNow, STEP_LOOKS, surprise, withFigure, withPreset, withSet, withStep, withWear } from "@/lib/engine/beat-steps";
import { FIGURES, figureOf, MIXED_FIGURES, newToys, roomForToys, slotsOf, toysOf, wearOf } from "@/lib/engine/beat-steps-figures";
import { setSteps3D } from "@/lib/engine/beat-steps-3d";
import { artAt } from "@/lib/engine/beat-steps-art";
import { inPicture, seenAt } from "@/lib/engine/beat-steps-camera";
import { ballAt, cameraAt, endingTime, onLeg } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { ballGap, bladeAt, bodyBox, bonesAt, onBone, RIG, shortBy } from "@/lib/engine/beat-steps-toy-pose";
import { workBetween } from "@/lib/engine/beat-steps-later";
import { besideSign } from "@/lib/engine/beat-steps-sign-reel";
import { newSign } from "@/lib/engine/beat-steps-signs";
import { apart } from "@/lib/engine/beat-steps-toys";
import type { BeatStepsLook } from "@/lib/engine/types";

/** Any number between 0 and 1, always the same one. */
const some = (i: number) => {
  const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};
const SEC = 16;
function song(gap: (i: number) => number, roll?: number) {
  const hits: { t: number; p: number }[] = [];
  for (let t = 0.6, i = 0; t < SEC - 0.4; t += gap(i++)) hits.push({ t, p: 0.3 + 0.65 * some(i) });
  return { assetId: "s", from: 0, hits, drop: null, level: "f".repeat(SEC * 10 + 2), ...(roll && { roll }) };
}
const SONGS = {
  even: song(() => 0.5),
  slow: song(() => 1),
  mixed: song((i) => [0.5, 0.25, 0.25, 0.5, 0.15, 0.15, 0.2, 0.5, 1][i % 9]),
  fast: song(() => 0.207),
  heavy: song((i) => [0.5, 1.2, 0.5, 1.4, 0.35, 0.35, 0.8][i % 7], 0.65),
};
const TOYS: BeatStepsLook = { ...withPreset(newSteps().look, "toys"), ending: "none" };
function reel(name: keyof typeof SONGS, more: Partial<BeatStepsLook> = {}, seed = "a", ratio = 9 / 16) {
  const clips = sampleClips({ ...TOYS, ...more }, SONGS[name], SEC, seed);
  return stepsScene(clips[0], clips, ratio).layout;
}
const cases: [string, keyof typeof SONGS, Partial<BeatStepsLook>, string, number][] = [
  ["an even song", "even", {}, "a", 9 / 16],
  ["a slow song", "slow", {}, "b", 9 / 16],
  ["a song with everything", "mixed", {}, "c", 9 / 16],
  ["very fast notes", "fast", {}, "a", 9 / 16],
  ["heavy beats with rails", "heavy", {}, "a", 9 / 16],
  ["the bee, which is wider", "mixed", { toys: newToys("bee") }, "b", 9 / 16],
  ["the dinosaur", "even", { toys: newToys("dino") }, "d", 9 / 16],
  ["the king in a square", "mixed", { toys: newToys("king") }, "a", 1],
  ["the ghost in a wide picture", "heavy", { toys: newToys("ghost") }, "b", 16 / 9],
  ["zoomed out, and a star", "mixed", { zoom: 0.5, ending: "star" }, "d", 9 / 16],
];

describe.each(cases)("figures hit the ball: %s", (_name, which, more, seed, ratio) => {
  const l = reel(which, more, seed, ratio);
  const { list, scale } = l.toys!;
  const players = list.filter((q) => q.own.length);
  const until = l.ending?.from ?? l.end;

  it("hits every beat with the middle of the blade", () => {
    expect(l.steps.length).toBe(SONGS[which].hits.filter((h) => h.t <= until + 1e-6).length);
    for (const s of l.steps) {
      const toy = list[s.toy!];
      const b = ballAt(l, s.at)!;
      const q = bladeAt(toy, s.at);
      // The ball's middle is its radius in front of the blade's middle.
      expect(Math.hypot(q.x + q.n[0] * l.r - b.x, q.y + q.n[1] * l.r - b.y)).toBeLessThan(0.012);
      expect(Math.min(...toy.hits.map((h) => Math.abs(h.t - s.at)))).toBeLessThan(1e-6);
    }
  });

  it("keeps the hands on the bat", () => {
    for (const toy of players)
      for (const h of toy.hits) {
        const k = bonesAt(toy, h.t);
        for (const [arm, at] of [[k.foreL, RIG.bat.hands[0]], [k.foreR, RIG.bat.hands[1]]] as const) {
          const [x, y] = onBone(k.bat, 0, at);
          expect(Math.abs(Math.hypot(arm.at[0] - x, arm.at[1] - y))).toBeLessThan(0.6);
        }
      }
    for (const toy of players) {
      const [wrists, arms] = shortBy(toy);
      expect(wrists).toBeLessThan(0.03);
      // (In front of its face or its chest, not in it.)
      expect(arms).toBeLessThan(0.1);
    }
  });

  it("never turns round: only the bat, the hands and the arms move, and the feet stay where they are", () => {
    const deg = 180 / Math.PI;
    for (const toy of players) {
      const from = toy.hits[0].t - 1.2;
      const seen: number[][] = [];
      for (let t = from; t < toy.hits[toy.hits.length - 1].t + 1.3; t += 0.02) {
        const k = bonesAt(toy, t, ballAt(l, t));
        seen.push([Math.atan2(k.chest.z[0], k.chest.z[2]) * deg, Math.atan2(k.hips.z[0], k.hips.z[2]) * deg, k.hips.at[0], k.hips.at[1], k.bat.at[1]]);
        for (const [i, shoe] of [k.shoeL, k.shoeR].entries()) {
          // On its stand, flat.
          expect(shoe.at).toEqual([RIG.feet[i][0], RIG.ankle, RIG.feet[i][1]]);
          expect(shoe.y).toEqual([0, 1, 0]);
        }
      }
      const moved = seen[0].map((_, i) => Math.max(...seen.map((v) => v[i])) - Math.min(...seen.map((v) => v[i])));
      expect(moved[0]).toBeLessThan(10);
      expect(moved[1]).toBeLessThan(5);
      expect(moved[2]).toBeLessThan(0.12);
      expect(moved[3]).toBeLessThan(0.03);
      // (The bat does.)
      expect(moved[4]).toBeGreaterThan(0.1);
    }
  });

  it("never touches a body, and no other bat comes near", () => {
    let [own, other] = [9, 9];
    for (let t = l.steps[0].at - 0.3; t < until - 0.05; t += 0.02) {
      const b = ballAt(l, t);
      if (!b) continue;
      for (const q of list) {
        if (Math.abs(q.at[1] + 0.7 * q.scale - b.y) > 2.2 || Math.abs(q.at[0] - b.x) > 1.7) continue;
        const gap = ballGap(q, t, b);
        if (q.hits.some((h) => Math.abs(h.t - t) < 0.3)) own = Math.min(own, gap);
        else other = Math.min(other, gap);
      }
    }
    // (After a soft tap the ball lies on the blade for a moment.)
    expect(own).toBeGreaterThan(-0.03);
    expect(other).toBeGreaterThan(-0.005);
  });

  it("leaves clear wall between the figures, and round the rails", () => {
    const bodies = list.map((q) => bodyBox(q.at, q.scale));
    let least = 9;
    bodies.forEach((a, i) => bodies.slice(i + 1).forEach((b) => (least = Math.min(least, apart(a, b)))));
    expect(least).toBeGreaterThan(which === "fast" ? 0.15 : 0.2);
    for (const r of l.rails)
      for (let k = 0; k <= 1; k += 0.04) {
        const p = r.at(k);
        for (const b of bodies) expect(apart(b, { left: p.x, right: p.x, low: p.y, high: p.y })).toBeGreaterThan(l.r - 0.02);
      }
  });

  it("has figures all over the picture, large enough to be seen", () => {
    const seen = l.view / Math.min(1, more.zoom ?? 1);
    let [few, all] = [0, 0];
    for (let t = l.start; t < until; t += 0.25) {
      const c = cameraAt(l, t);
      const n = list.filter((q) => Math.abs(q.at[1] + 0.65 * q.scale - c.y) < seen / 2 - 0.4 * q.scale && Math.abs(q.at[0] - c.x) < (seen * ratio) / 2).length;
      all++;
      if (n < 4) few++;
      expect(n).toBeGreaterThanOrEqual(2);
    }
    expect(few / all).toBeLessThan(0.15);
    // (1 / 6.6 of the picture, in a fast song a little less.)
    if (ratio < 1 && !more.zoom) expect((1.405 * scale) / l.view).toBeGreaterThan(which === "fast" ? 1 / 9 : 1 / 7.4);
  });
});

describe("the ball's way between the figures", () => {
  it("is no zigzag: it turns back, goes on, goes up, and comes back to the same one", () => {
    let [back, flights, up, taps, again] = [0, 0, 0, 0, 0];
    for (const seed of ["a", "b", "c", "d"]) {
      const l = reel("even", {}, seed);
      let dir = 0;
      l.steps.slice(1).forEach((s, i) => {
        const [a, b] = [ballAt(l, l.steps[i].at)!, ballAt(l, s.at)!];
        if (s.toy === l.steps[i].toy) return void taps++;
        flights++;
        if (b.y > a.y + 0.25) up++;
        const now = Math.sign(b.x - a.x);
        if (dir && now !== dir) back++;
        dir = now;
        if (l.steps.slice(0, i).some((q) => q.toy === s.toy)) again++;
      });
    }
    expect(back / flights).toBeGreaterThan(0.5);
    expect(back / flights).toBeLessThan(0.85);
    expect(up / flights).toBeGreaterThan(0.14);
    expect(taps).toBeGreaterThan(8);
    expect(again).toBeGreaterThan(8);
  });

  it("lets nobody tap more than five times in a row, however fast it goes", () => {
    for (const seed of ["a", "b"]) {
      const l = reel("fast", {}, seed);
      let run = 1;
      l.steps.slice(1).forEach((s, i) => {
        run = s.toy === l.steps[i].toy ? run + 1 : 1;
        expect(run).toBeLessThanOrEqual(5);
      });
    }
  });

  it("is the same every time, and another one for another reel", () => {
    const at = (l: ReturnType<typeof reel>) => l.toys!.list.map((q) => q.at);
    const [a, b] = [reel("mixed", { glow: 0.5 }, "x"), reel("mixed", { glow: 0.6 }, "x")];
    expect(at(a)).toEqual(at(b));
    expect(at(reel("mixed", {}, "y"))).not.toEqual(at(a));
  });

  it("flies under one gravity from hit to hit", () => {
    const l = reel("even");
    for (const leg of l.legs.slice(1, -1)) {
      if (leg.rail) continue;
      const [a, b] = [onLeg(leg, leg.from), onLeg(leg, leg.to)];
      expect(Math.hypot(a.x - leg.x0, a.y - leg.y0)).toBeLessThan(1e-3);
      expect(Math.hypot(b.x - leg.x1, b.y - leg.y1)).toBeLessThan(1e-3);
    }
  });
});

describe("a long silence", () => {
  const quiet = (from: number, to: number, gap: number, sec: number) => {
    const hits: { t: number; p: number }[] = [];
    for (let t = 0.6, i = 0; t < sec - 0.3; t += gap, i++) if (t <= from + 1e-6 || t > to) hits.push({ t, p: [0.95, 0.45, 0.75, 0.5][i % 4] });
    return { assetId: "s", from: 0, hits, drop: null, level: "f".repeat(sec * 10 + 2) };
  };
  it("is rolled on rails, however long it is and whatever the tempo", () => {
    for (const [i, [bpm, silence]] of ([[100, 12], [103, 16], [106, 20], [96, 31], [140, 4]] as const).entries()) {
      const clips = sampleClips({ ...TOYS }, quiet(3, 3 + silence, 60 / bpm, silence + 8), silence + 8, `quiet ${i}`);
      const l = stepsScene(clips[0], clips, 9 / 16).layout;
      expect(l.rails.length, `${bpm} ${silence}`).toBeGreaterThan(1);
      const k = l.steps.findIndex((s, n) => (l.steps[n + 1]?.at ?? 0) - s.at > silence - 2);
      let high = -9;
      for (let t = l.steps[k].at; t < l.steps[k + 1].at; t += 0.02) high = Math.max(high, ballAt(l, t)!.y - ballAt(l, l.steps[k].at)!.y);
      // (Before, it flew one single arc as high as the silence was long.)
      expect(high).toBeLessThan(4);
      for (let t = l.steps[0].at; t < l.steps[l.steps.length - 1].at; t += 0.1) expect(Math.abs(ballAt(l, t)!.y - cameraAt(l, t).y), `${bpm} ${silence} at ${t}`).toBeLessThan(l.view / 2);
    }
  });
});

describe("the picture round the figures", () => {
  it("whoever hits the ball is all in it on the beat, from every camera and however near", () => {
    for (const [camera, zoom, ratio] of [["front", 1.2, 9 / 16], ["tilt", 1.1, 9 / 16], ["close", 1, 9 / 16], ["high", 1.2, 9 / 16], ["close", 1, 1]] as const)
      for (const which of ["mixed", "fast"] as const) {
        const more = { camera, zoom };
        const l = reel(which, more, "j", ratio);
        for (const s of l.steps) {
          const q = l.toys!.list[s.toy!];
          const { seen } = seenAt(l, { ...TOYS, ...more }, s.at, ratio);
          for (const x of [q.body.left, q.body.right])
            for (const y of [q.body.low, q.body.high]) {
              const [px, py] = inPicture(seen, ratio, x, y, q.at[2]);
              // (The corners of the box round it: a little more than is seen of it.)
              expect(Math.max(-px, px - 1, -py, py - 1), `${camera} ${which} ${s.at.toFixed(2)}`).toBeLessThan(0.05);
            }
        }
        let was = seenAt(l, { ...TOYS, ...more }, 1, ratio).cam.x;
        for (let t = 1 + 1 / 30; t < SEC - 1; t += 1 / 30) {
          const { x } = seenAt(l, { ...TOYS, ...more }, t, ratio).cam;
          expect(Math.abs(x - was)).toBeLessThan(0.25);
          was = x;
        }
      }
  });

  it("zoom moves nobody who hits and nothing of the ball's way: others watch on the wall beside them", () => {
    const at = (zoom: number) => reel("mixed", { zoom }, "k");
    const was = at(1);
    const hitters = (l: typeof was) => l.toys!.list.filter((q) => q.own.length).map((q) => [q.at, q.f, q.own]);
    const beside = (l: typeof was) => l.toys!.list.filter((q) => !q.own.length && Math.abs(q.at[0]) > l.toys!.half).length;
    expect(beside(was)).toBe(0);
    for (const zoom of [0.5, 0.6, 0.8, 0.9, 1.2]) {
      const l = at(zoom);
      expect(hitters(l), `${zoom}`).toEqual(hitters(was));
      expect(l.steps.map((s) => [s.x, s.y, s.at])).toEqual(was.steps.map((s) => [s.x, s.y, s.at]));
      if (zoom <= 0.6) expect(beside(l)).toBeGreaterThan(12);
    }
  });

  it("nor does it with a name on the wall: the ball only comes from further away, and flies on further", () => {
    for (const [where, ending] of [["both", "none"], ["both", "heart"], ["start", "star"], ["end", "none"]] as const) {
      const at = (zoom: number) => reel("mixed", { zoom, ending, sign: { ...newSign("MY NAME"), where } }, "k");
      const was = at(1);
      const hitters = (l: typeof was) => l.toys!.list.filter((q) => q.own.length).map((q) => [q.at, q.f, q.own]);
      for (const zoom of [0.5, 0.8, 1.2]) {
        const l = at(zoom);
        expect(hitters(l), `${where} ${ending} ${zoom}`).toEqual(hitters(was));
        // The way between is the same, and nothing of it jumps.
        for (let t = was.legs[0].from + 0.01; t < (was.ending ? was.ending.from + 0.5 : SEC); t += 0.02) {
          const [a, b] = [ballAt(was, t)!, ballAt(l, t)!];
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
        }
        l.legs.slice(1).forEach((q, i) => {
          if (q.rail || l.legs[i].rail) return;
          expect(Math.abs(q.from - l.legs[i].to)).toBeLessThan(1e-9);
          expect(Math.hypot(q.x0 - l.legs[i].x1, q.y0 - l.legs[i].y1)).toBeLessThan(1e-6);
        });
        // It is not in the picture before it comes, nor after it has gone.
        const edge = (l.view * 9) / 16 / 2 / Math.min(1, zoom);
        if (where !== "end") expect(Math.abs(l.legs[0].x0)).toBeGreaterThan(edge + l.r);
        if (ending === "none") expect(Math.abs(ballAt(l, SEC - 0.05)!.x)).toBeGreaterThan(edge + l.r);
      }
    }
  });

  it("zoomed out, no figure stands in front of the pictures further out on the wall", () => {
    const l = reel("even", { zoom: 0.5, art: { on: true, set: "objects", photos: [] } }, "a");
    const V = l.view / 0.5;
    let n = 0;
    for (let t = 0.5; t < SEC; t += 1) {
      const c = cameraAt(l, t, 0.5);
      for (const a of artAt(l, t, c, { low: c.y - V / 2, high: c.y + V / 2, left: -5, right: 5 }, 0.5)) {
        if (l.art!.some((b) => b.x === a.x && b.y === a.y)) continue;
        n++;
        for (const q of l.toys!.list) expect(apart(q.body, { left: a.x, right: a.x, low: a.y, high: a.y })).toBeGreaterThan(a.size / 2 - 0.45);
      }
    }
    expect(n).toBeGreaterThan(8);
  });
});

describe("the end of a reel with figures", () => {
  it("after a break the ball is sent off on the beat that comes right then, not in silence before it", () => {
    const hits = (from: number) => [...Array.from({ length: 20 }, (_, i) => 0.6 + i * 0.5), ...Array.from({ length: 5 }, (_, i) => from + i * 0.5)].map((t, i) => ({ t, p: 0.4 + 0.5 * some(i) }));
    const end = (from: number) => {
      const clips = sampleClips({ ...TOYS, ending: "heart" }, { assetId: "s", from: 0, hits: hits(from), drop: null, level: "f".repeat(SEC * 10 + 2) }, SEC, "a");
      const l = stepsScene(clips[0], clips, 9 / 16).layout;
      const silent = l.toys!.list.flatMap((q) => q.hits).filter((h) => h.t < SEC && !hits(from).some((b) => Math.abs(b.t - h.t) < 1e-3));
      return { l, silent };
    };
    const soon = end(13.52);
    expect(soon.silent).toEqual([]);
    expect(soon.l.ending!.from).toBeCloseTo(13.52, 5);
    expect(soon.l.steps[soon.l.steps.length - 1].at).toBeCloseTo(13.52, 5);
    // Nothing is heard for long: the shape doesn't wait for it.
    const late = end(14.4);
    expect(late.silent).toHaveLength(1);
    expect(late.l.ending!.from).toBeCloseTo(SEC - endingTime(SEC), 5);
  });
});

describe("the figures in the live picture", () => {
  afterEach(() => {
    workBetween(null);
    setSteps3D(null);
  });
  const waiting = () => {
    const jobs: { key: string; run: Generator<void, void> }[] = [];
    workBetween((key, work) => void (jobs.some((j) => j.key === key) || jobs.push({ key, run: work() })));
    return { jobs, all: () => jobs.forEach((j) => [...j.run]) };
  };

  it("are not looked for again for another colour, other clothes or light, and stand where they stood", async () => {
    const { jobs, all } = waiting();
    const reel = (more: Partial<BeatStepsLook>) => {
      const c = sampleClips({ ...TOYS, ...more }, SONGS.mixed, SEC, "only colours");
      return stepsScene(c[0], c, 9 / 16, true);
    };
    expect(reel({})).toBeNull();
    all();
    const was = reel({})!.layout;
    const only: Partial<BeatStepsLook>[] = [
      { wallColor: "#123456", dropColor: "#654321" },
      { colors: ["#111111", "#222222", "#333333", "#444444"].slice(0, TOYS.colors.length) },
      { toys: { ...newToys(), wear: { wooden: { shirt: "#3355aa", bat: "#ffffff" } } } },
      { glow: 0.9, bright: 0.2 },
      { ball: "gold", ballColors: ["#ffffff", "#eeeeee", "#dddddd"], ballGlow: 1 },
      { hits: ["sparks"], power: 1 },
    ];
    for (const more of only) expect(reel(more)?.layout, JSON.stringify(more)).toBe(was);
    expect(jobs).toHaveLength(1);
    expect(reel({ zoom: 0.77 })).toBeNull();
    expect(jobs).toHaveLength(2);
    // Worked out anew with nothing kept it is the same, too: none of this has a say in it.
    for (const more of [Object.assign({}, ...only), {}]) {
      vi.resetModules();
      const anew = await import("@/lib/engine/beat-steps-scene");
      const c = sampleClips({ ...TOYS, ...more }, SONGS.mixed, SEC, "only colours");
      const { layout } = anew.stepsScene(c[0], c, 9 / 16);
      expect(layout).not.toBe(was);
      expect(layout.toys!.list.map((q) => [q.at, q.f, q.own])).toEqual(was.toys!.list.map((q) => [q.at, q.f, q.own]));
      expect([...layout.cam]).toEqual([...was.cam]);
    }
  });

  it("let a picture with a name and the user's mark wait for nothing", () => {
    const { jobs } = waiting();
    const sign = { on: true, text: "MY NAME", style: "trident" as const, size: 1, where: "both" as const, way: true };
    const c = sampleClips({ ...TOYS, sign }, SONGS.mixed, SEC, "name and mark");
    setSteps3D({ draw: () => null });
    expect(besideSign([c[0]], c, 1, SEC - 2, 9 / 16, true)).toEqual({ corner: 1, card: true });
    expect(jobs).toHaveLength(1);
    // Nothing of the work was done for it.
    expect(stepsScene(c[0], c, 9 / 16, true)).toBeNull();
    expect(jobs).toHaveLength(1);
  });

  it("are placed little by little, and stand where the export has them", () => {
    const jobs: Generator<void, void>[] = [];
    workBetween((_key, work) => void jobs.push(work()));
    const clips = sampleClips({ ...TOYS }, SONGS.mixed, SEC, "little by little");
    expect(stepsScene(clips[0], clips, 9 / 16, true)).toBeNull();
    expect(jobs).toHaveLength(1);
    let parts = 0;
    while (!jobs[0].next().done) parts++;
    expect(parts).toBeGreaterThan(50);
    const live = stepsScene(clips[0], clips, 9 / 16, true)!.layout.toys!.list;
    workBetween(null);
    const same = sampleClips({ ...TOYS, glow: 0.9 }, SONGS.mixed, SEC, "little by little");
    expect(stepsScene(same[0], same, 9 / 16).layout.toys!.list.map((q) => q.at)).toEqual(live.map((q) => q.at));
  });
});

describe("those who only watch", () => {
  it("keep clear of a name on the wall, and hit nothing", () => {
    const sign = { on: true, text: "MY NAME", style: "trident" as const, size: 1, where: "both" as const, way: true };
    for (const seed of ["a", "b"]) {
      const l = reel("even", { sign, ending: "star" }, seed);
      const watch = l.toys!.list.filter((q) => !q.own.length);
      expect(l.signs!.length).toBeGreaterThan(0);
      expect(watch.length).toBeGreaterThan(0);
      for (const q of watch) for (const s of l.signs!) expect(apart(q.body, { left: s.x - s.w / 2, right: s.x + s.w / 2, low: s.y - s.h / 2, high: s.y + s.h / 2 })).toBeGreaterThan(0.1);
      expect(l.steps.every((s) => l.toys!.list[s.toy!].own.length > 0)).toBe(true);
    }
  });
});

describe("who they are, and their colours", () => {
  it("has twelve figures with eight ready colours each", () => {
    expect(FIGURES).toHaveLength(12);
    for (const f of FIGURES) {
      expect(f.sets).toHaveLength(8);
      for (const s of f.sets) for (const k of Object.keys(s.wear)) expect(k === "variant" || k in f.slots || k === "bat" || k === "stand", `${f.id} ${s.name} ${k}`).toBe(true);
    }
  });

  it("takes a ready look, another figure, its colours, and keeps them", () => {
    expect(STEP_LOOKS[0].id).toBe("toys");
    let look = { ...withPreset(newSteps().look, "toys") };
    expect(toysOf(look)!.figure.id).toBe("wooden");
    look = { ...look, ...withSet(look, FIGURES[0].sets[2]) };
    expect(setNow(look)).toBe(2);
    look = { ...look, ...withFigure(look, "bee") };
    expect(setNow(look)).toBe(0);
    look = { ...look, ...withWear(look, { bat: "#112233" }) };
    expect(toysOf(look)!.kinds[0].wear.bat).toBe("#112233");
    look = { ...look, ...withFigure(look, "wooden") };
    expect(setNow(look)).toBe(2);
    // Another ready look and back: the figure and its colours are still there.
    look = { ...withPreset(look, "chrome") };
    expect(toysOf(look)).toBeNull();
    look = { ...look, ...withStep(look, "toy") };
    expect(setNow(look)).toBe(2);
  });

  it("falls back to what it knows", () => {
    expect(figureOf("somebody from a later version").id).toBe("wooden");
    expect(figureOf(undefined).id).toBe("wooden");
    const toys = { figure: "king", sport: "chess", wear: { king: { robe: "red", gold: "#ffffff", nothing: "#000000", hair: "like robe", variant: "giant" } } };
    expect(wearOf(toys)).toEqual({ gold: "#ffffff", hair: "like robe" });
    const clips = sampleClips({ ...TOYS, toys: { figure: "??", sport: "", wear: {} } }, SONGS.slow, SEC, "a");
    expect(stepsScene(clips[0], clips, 9 / 16).layout.toys!.list.length).toBeGreaterThan(5);
    const none = sampleClips({ ...TOYS, toys: undefined }, SONGS.slow, SEC, "a");
    expect(stepsScene(none[0], none, 9 / 16).layout.toys!.list.length).toBeGreaterThan(5);
  });

  it("mixes some figures, each in its own colours", () => {
    let look: BeatStepsLook = { ...TOYS, ...withFigure(TOYS, "bee") };
    look = { ...look, ...withSet(look, figureOf("bee").sets[3]) };
    look = { ...look, ...withFigure(look, "mixed") };
    const kinds = toysOf(look)!.kinds;
    expect(kinds.map((k) => k.figure)).toEqual(MIXED_FIGURES.kinds);
    expect(kinds.find((k) => k.figure === "bee")!.wear).toEqual(figureOf("bee").sets[3].wear);
    expect(slotsOf(MIXED_FIGURES, {}).map(([id]) => id)).toEqual(["bat", "stand"]);
  });

  it("changes the colours of the one that is seen, also when its name comes from a later version", () => {
    const later = { ...TOYS, toys: { figure: "somebody new", sport: "cricket", wear: { "somebody new": { bat: "#010203" } } } };
    const look = { ...later, ...withWear(later, { bat: "#112233" }) };
    expect(toysOf(look)!.kinds[0].wear.bat).toBe("#112233");
    expect(look.toys!.wear["somebody new"]).toEqual({ bat: "#010203" });
    const bare = { ...TOYS, toys: { figure: "bee", sport: "cricket" } as BeatStepsLook["toys"] };
    expect(toysOf({ ...bare, ...withWear(bare, { bat: "#445566" }) })!.kinds[0].wear.bat).toBe("#445566");
  });

  it("doesn't offer a colour its hat hides", () => {
    for (const f of FIGURES) for (const [slot, variant] of Object.entries(f.without ?? {})) {
      expect(slotsOf(f, { variant }).some(([id]) => id === slot)).toBe(false);
      expect(slotsOf(f, {}).some(([id]) => id === slot)).toBe(true);
    }
  });

  it("gives way where there is no room for figures: wooden steps are there instead", () => {
    const more: Partial<BeatStepsLook>[] = [{ almost: true }, { style: "glow" }, { floor: { on: true, n: 2, word: "Floor" } as BeatStepsLook["floor"] }];
    for (const m of more) {
      const look = { ...TOYS, ...m };
      expect(roomForToys(look)).toBe(false);
      expect(toysOf(look)).toBeNull();
      const clips = sampleClips(look, SONGS.even, SEC, "a");
      const l = stepsScene(clips[0], clips, 9 / 16).layout;
      expect(l.toys ?? null).toBeNull();
      expect(l.steps.length).toBeGreaterThan(20);
    }
  });

  it("never switches an idea of the user off: the figures are there again without it", () => {
    const tower = { on: true, n: 2, word: "Floor" } as BeatStepsLook["floor"];
    const before: BeatStepsLook = { ...newSteps().look, step: "wood", almost: true, floor: tower };
    for (const look of [withPreset(before, "toys"), { ...before, ...withStep(before, "toy") }]) {
      expect(look.step).toBe("toy");
      expect(look.almost).toBe(true);
      expect(look.floor).toEqual(tower);
      expect(toysOf(look)).toBeNull();
      expect(toysOf({ ...look, almost: false, floor: undefined })).not.toBeNull();
    }
  });

  it("may come up in “Surprise me”", () => {
    let n = 0;
    const found = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const look = surprise(newSteps().look, () => some(++n));
      if (look.step === "toy") found.add(toysOf(look)!.figure.id);
    }
    expect(found.size).toBeGreaterThan(2);
  });
});
