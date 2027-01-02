import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encodeLevels } from "@/lib/engine/ai-talk";
import { firstSteps, newSteps, sampleClips, STEP_LOOKS, surprise, withPreset } from "@/lib/engine/beat-steps";
import { WALL3, type View3 } from "@/lib/engine/beat-steps-3d";
import { ART_OBJECTS, newArt, objectsOf, SOME_OBJECTS, thingOf } from "@/lib/engine/beat-steps-art";
import { inPicture, seenAt } from "@/lib/engine/beat-steps-camera";
import { ballAt, rnd, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { SIGN_STYLES, signFonts, signStyle } from "@/lib/engine/beat-steps-sign-styles";
import type { SignSpot } from "@/lib/engine/beat-steps-sign-way";
import { newSign, signOf, signShown, signWhy } from "@/lib/engine/beat-steps-signs";
import { newHidden, newPair, newPlace } from "@/lib/engine/beat-steps-story";
import { FONT_FAMILIES, FONT_FILES } from "@/lib/engine/fonts";
import type { BeatStepsLook, BeatStepsSong, StepHit, StepsCamera, StepsEnding, StepsSign, StepsSignStyle } from "@/lib/engine/types";

/** A song with its own tempo, double beats and silences. */
const song = (seed: number, seconds: number, first: number): BeatStepsSong => {
  const hits: StepHit[] = [];
  const beat = [0.35, 0.5, 0.62, 0.45, 0.8][seed % 5];
  for (let t = first, i = 0; t < seconds; i++) {
    hits.push({ t: Math.round(t * 1000) / 1000, p: 0.2 + 0.8 * rnd(seed, 1, i), bass: i % 2 === 0 });
    t += rnd(seed, 2, i) < 0.05 ? 2.4 : rnd(seed, 3, i) < 0.15 ? beat / 2 : beat;
  }
  return { assetId: "x", from: 0, hits, drop: hits[Math.floor(hits.length * 0.45)].t, level: encodeLevels(Array.from({ length: seconds * 10 + 1 }, () => 0.5)) };
};
const TEXTS = ["A", "@your_name", "Two words", "a_very_long_name_of_30_letters", "नाम", "😀"];
interface Reel {
  name: string;
  look: BeatStepsLook;
  ratio: number;
  l: StepsLayout;
}
/** One of the reels somebody could make: everything that can be chosen is chosen by chance. */
function reel(seed: number, more: Partial<BeatStepsLook> = {}, sign: Partial<StepsSign> = {}): Reel {
  const pick = <T,>(k: number, list: readonly T[]) => list[Math.floor(rnd(seed, 77, k) * list.length)];
  const look: BeatStepsLook = {
    ...withPreset(newSteps().look, STEP_LOOKS[seed % STEP_LOOKS.length].id),
    zoom: pick(1, [0.5, 0.7, 1, 1, 1.1, 1.2]),
    ...(rnd(seed, 78, 0) < 0.6 && { camera: pick<StepsCamera>(2, ["tilt", "swing", "deep", "close", "high"]) }),
    ...(rnd(seed, 78, 1) < 0.7 && { ending: pick<StepsEnding>(3, ["heart", "name", "star", "note", "none"]) }),
    ...(rnd(seed, 78, 2) < 0.25 && { way: "updown" as const }),
    ...(rnd(seed, 78, 3) < 0.25 && { pair: { ...newPair(), text: pick(4, ["", "A & B"]) } }),
    sign: { on: true, text: pick(5, TEXTS), style: pick<StepsSignStyle>(6, ["trident", "castle", "lava", "metal", "neon"]), size: pick(7, [0.75, 1, 1.2]), where: pick(8, ["both", "both", "start", "end"] as const), way: rnd(seed, 78, 4) < 0.6, ...sign },
    ...more,
  };
  const ratio = pick(9, [9 / 16, 9 / 16, 9 / 16, 4 / 5, 1, 16 / 9]);
  const clips = sampleClips(look, song(seed, 15, pick(10, [0.02, 0.3, 0.6, 1.9])), 15, `r${seed}`);
  return { name: `${seed} ${STEP_LOOKS[seed % STEP_LOOKS.length].id} ${look.sign?.style} ${look.camera} ${look.ending} ${look.way} z${look.zoom} ${ratio.toFixed(2)}`, look, ratio, l: stepsScene(clips[0], clips, ratio).layout };
}
const REELS = Array.from({ length: 126 }, (_, i) => reel(i));

/** Does the line from the eye to a point on the wall go through something? (Not the way the placing looks at it.) */
function blocked(l: StepsLayout, v: View3, t: number, x: number, y: number): string | null {
  const at = (z: number): [number, number] => {
    const k = (v.pos[2] - z) / (v.pos[2] - WALL3);
    return [v.pos[0] + (x - v.pos[0]) * k, v.pos[1] + (y - v.pos[1]) * k];
  };
  /** How near the line comes to a middle, between two depths. */
  const near = (cx: number, cy: number, z0: number, z1: number) => {
    const [[ax, ay], [bx, by]] = [at(z0), at(z1)];
    const [dx, dy] = [bx - ax, by - ay];
    const k = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + dx * k - cx, ay + dy * k - cy);
  };
  for (const who of l.legs2 ? [0, 1] : [0]) {
    const b = ballAt(l, t, who as 0 | 1);
    if (b && near(b.x, b.y, -l.r, l.r) < l.r) return "ball";
  }
  // (The steps are gone when the shape at the end is there.)
  if (l.ending && t > l.ending.from + 0.4) return l.ending.pieces.some((p) => Math.abs(at(0)[0] - p.x) < p.len / 2 && Math.abs(at(0)[1] - p.y) < p.h / 2) ? "shape" : null;
  for (const s of l.steps) {
    if (s.on != null || Math.abs(s.y - y) > 8) continue;
    if (s.round) {
      if (near(s.x, s.y, WALL3, 1) < s.len / 2) return `tube ${s.at}`;
      continue;
    }
    for (let z = -0.5; z <= 0.5; z += 0.25) {
      const [dx, dy] = [at(z)[0] - s.x, at(z)[1] - s.y];
      const [c, n] = [Math.cos(s.tilt), Math.sin(s.tilt)];
      if (Math.abs(dx * c + dy * n) < s.len / 2 && Math.abs(dy * c - dx * n) < s.h / 2) return `step ${s.at}`;
    }
  }
  for (const r of l.rails) for (let k = 0; k <= 1; k += 0.05) if (near(r.at(k).x, r.at(k).y, -0.3, 0.3) < l.r * 0.6) return "rail";
  return null;
}
const moments = (l: StepsLayout, s: SignSpot) => {
  const out: number[] = [];
  for (let t = Math.max(l.start, s.from); t <= Math.min(l.end, s.to); t += 0.1) out.push(t);
  return out;
};

describe("A name on the wall: always readable", () => {
  it("nothing is in front of it, and no edge of the picture cuts it", () => {
    const wrong: string[] = [];
    for (const { name, l, look, ratio } of REELS)
      for (const s of l.signs!)
        for (const t of moments(l, s)) {
          const { seen } = seenAt(l, look, t, ratio);
          for (const a of [-0.5, -0.25, 0, 0.25, 0.5])
            for (const b of [-0.5, 0, 0.5]) {
              const [x, y] = [s.x + a * s.w, s.y + b * s.h];
              const [px, py] = inPicture(seen, ratio, x, y, WALL3);
              if (px < 0 || px > 1 || py < 0 || py > 1) wrong.push(`${name}: ${s.k} cut at ${t.toFixed(1)} (${px.toFixed(2)}, ${py.toFixed(2)})`);
              const by = blocked(l, seen, t, x, y);
              if (by) wrong.push(`${name}: ${s.k} at ${t.toFixed(1)} behind ${by}`);
            }
        }
    expect(wrong.slice(0, 12)).toEqual([]);
  });
  it("at the start and the end it is where Instagram has nothing of its own, and large enough", () => {
    for (const { name, l, look, ratio } of REELS)
      for (const s of l.signs!) {
        const t = s.k === "start" ? l.start + 0.1 : s.k === "end" ? l.end : (s.from + s.to) / 2;
        const { seen } = seenAt(l, look, t, ratio);
        const [x0, low] = inPicture(seen, ratio, s.x - s.w / 2, s.y - s.h / 2, WALL3);
        const [x1, top] = inPicture(seen, ratio, s.x + s.w / 2, s.y + s.h / 2, WALL3);
        if (ratio < 0.8 && s.k !== "way") {
          expect(low, `${name} ${s.k}`).toBeLessThan(0.83);
          expect(top, `${name} ${s.k}`).toBeGreaterThan(0.04);
        }
        // (An emblem is as high as it is wide: in a low picture it can't be wide.)
        expect(x1 - x0, `${name} ${s.k}`).toBeGreaterThan(ratio >= 1 ? 0.1 : 0.19);
      }
  });
  it("nearly every reel has it where it is wanted, long enough to be read", () => {
    const want = (k: "start" | "end") => REELS.filter((r) => r.look.sign!.where === "both" || r.look.sign!.where === k);
    for (const k of ["start", "end"] as const) {
      const all = want(k);
      const have = all.flatMap(({ l }) => l.signs!.filter((s) => s.k === k).map((s) => Math.min(l.end, s.to) - Math.max(l.start, s.from)));
      expect(have.length / all.length, k).toBeGreaterThan(0.9);
      expect(Math.min(...have), k).toBeGreaterThan(0.55);
      const none = REELS.filter((r) => r.look.sign!.where !== "both" && r.look.sign!.where !== k);
      expect(none.every(({ l }) => l.signs!.every((s) => s.k !== k))).toBe(true);
    }
    const ways = REELS.filter((r) => r.look.sign!.way).map(({ l }) => l.signs!.filter((s) => s.k === "way").length);
    expect(Math.max(...ways)).toBeLessThanOrEqual(3);
    expect(ways.some((n) => n > 0)).toBe(true);
    expect(REELS.filter((r) => !r.look.sign!.way).every(({ l }) => l.signs!.every((s) => s.k !== "way"))).toBe(true);
  });
  it("the ball still lands in the picture, at the same moments", () => {
    REELS.forEach(({ name, l, look, ratio }, i) => {
      for (const s of l.steps) {
        const b = ballAt(l, s.at, s.who ?? 0)!;
        const [x, y] = inPicture(seenAt(l, look, s.at, ratio).seen, ratio, b.x, b.y, 0);
        // (The "close" camera lets its middle touch the side, without a name too.)
        expect(x > -0.02 && x < 1.02 && y > 0.02 && y < 0.92, `${name}: ${s.at} at ${x.toFixed(2)}, ${y.toFixed(2)}`).toBe(true);
      }
      if (i % 3) return;
      // (Alone at the end, the name takes the last seconds for itself.)
      const plain = reel(i, { sign: undefined }).l.steps.map((s) => s.at);
      expect(l.steps.map((s) => s.at).filter((t) => !plain.includes(t)), name).toEqual([]);
      const until = l.ending?.from ?? l.end;
      expect(plain.filter((t) => t < until - 0.05 && !l.steps.some((s) => s.at === t)), name).toEqual([]);
    });
  });
  it("the user's title is never over it", () => {
    // (Twelve looks with steps, and the figures.)
    const ids = [...STEP_LOOKS.filter((l) => l.id !== "toys").slice(0, 12).map((l) => l.id), "toys"];
    for (const [i, id] of ids.entries()) {
      const look = { ...withPreset(newSteps().look, id), sign: { ...newSign("@your_name"), where: "start" as const } };
      const clips = sampleClips(look, song(i, 15, 0.6), 15, "t");
      const title = { ...clips[0], id: "title", type: "text" as const, fx: undefined, text: { content: "My title", size: 0.06 }, transform: { ...clips[0].transform, x: 0, y: -0.36 } } as unknown as (typeof clips)[number];
      const plain = stepsScene(clips[0], clips, 9 / 16).layout;
      const l = stepsScene(clips[0], [...clips, title], 9 / 16).layout;
      const top = (q: StepsLayout) => q.signs![0] && inPicture(seenAt(q, look, q.start, 9 / 16).seen, 9 / 16, 0, q.signs![0].y + q.signs![0].h / 2, WALL3)[1];
      if (l.signs![0]) expect(top(l), id).toBeGreaterThan(0.17);
      if (l.signs![0] && plain.signs![0]) expect(top(l)).toBeGreaterThanOrEqual(top(plain)! - 0.01);
    }
  });
  it("the same reel has it at the same place again", () => {
    for (const i of [0, 7, 20]) expect(reel(i).l.signs).toEqual(REELS[i].l.signs);
  });
  it("grows out of the wall, and is gone when its time is over", () => {
    const s: SignSpot = { k: "way", x: 0, y: 0, w: 1, h: 1, from: 1, to: 3 };
    expect([0.9, 2, 3.4].map((t) => signShown(s, t))).toEqual([0, 1, 0]);
    expect(signShown({ ...s, k: "start" }, 0)).toBe(1);
  });
});

describe("A name on the wall: reels without one", () => {
  it("are as they were", () => {
    for (let i = 0; i < 20; i++) {
      const plain = reel(i, { sign: undefined }).l;
      expect(plain.signs).toBeUndefined();
      expect(plain.hold).toBeUndefined();
      const same = (sign: StepsSign) => expect(JSON.stringify(reel(i, { sign }).l)).toBe(JSON.stringify(plain));
      same({ ...newSign("@your_name"), on: false });
      same(newSign("  "));
    }
    expect(firstSteps().look.sign).toBeUndefined();
    expect(newSteps().look.art?.set).not.toBe("objects");
  });
  it("says why when it can't be shown", () => {
    const look = (more: Partial<BeatStepsLook>): BeatStepsLook => ({ ...firstSteps().look, sign: newSign("Name"), ...more });
    expect(signWhy(look({}))).toBeNull();
    expect(signOf(look({}))?.text).toBe("Name");
    const spot = { x: 0.5, y: 0.5 };
    const off = [look({ style: "glow" }), look({ hidden: { ...newHidden(), on: true, photo: "p" } }), look({ place: { ...newPlace(), on: true, photo: "p", spots: [spot, { x: 0.2, y: 0.7 }] } as BeatStepsLook["place"] })];
    for (const l of off) {
      expect(signWhy(l)).toMatch(/^[A-Z].*\.$/);
      expect(signOf(l)).toBeNull();
    }
  });
});

describe("A name on the wall: choices", () => {
  it("another look, or a surprise, keeps the name and the chosen objects", () => {
    const sign = { ...newSign("Name"), style: "lava" as const };
    const art = { ...newArt("objects"), objects: ["crown"] };
    const look: BeatStepsLook = { ...firstSteps().look, sign, art };
    let n = 0.3;
    for (const p of STEP_LOOKS) expect(withPreset(look, p.id), p.id).toMatchObject({ sign });
    for (let i = 0; i < 20; i++) {
      const l = surprise(look, () => (n = (n * 7.13 + 0.37) % 1));
      expect(l.sign).toEqual(sign);
      expect(l.art).toMatchObject({ set: "objects", objects: ["crown"] });
    }
  });
  it("19 kinds of letters, the film titles first; every picture, font and licence is there", () => {
    expect(SIGN_STYLES.slice(0, 6).map((s) => s.id)).toEqual(["trident", "tridentgold", "lava", "frost", "quest", "castle"]);
    expect(new Set(SIGN_STYLES.map((s) => s.id)).size).toBe(19);
    const there = (file: string) => expect(existsSync(path.resolve(file)) && statSync(file).size > 1500, file).toBe(true);
    for (const s of SIGN_STYLES) there(`public/steps/sign-${s.id}.jpg`);
    for (const o of ART_OBJECTS) there(`public/steps/object-${o.id}.jpg`);
    for (const f of FONT_FILES.filter((q) => q.sign)) there(`public/fonts/${f.file}`);
    for (const f of ["berkshire-swash", "metamorphous", "cinzel"]) there(`public/fonts/LICENSE-${f}.txt`);
    // The page knows every font a name is written with, and they are not in the list for other words.
    const css = readFileSync(path.resolve("src/app/globals.css"), "utf8");
    for (const s of SIGN_STYLES)
      for (const font of signFonts(s.id)) {
        const [, weight, family] = /^(\d+) .*"(.+)"/.exec(font)!;
        expect(FONT_FILES.some((f) => f.family === family && f.weight === Number(weight)), font).toBe(true);
      }
    for (const f of FONT_FILES.filter((q) => q.sign)) expect(css).toContain(f.file);
    expect(FONT_FAMILIES).not.toContain("Cinzel");
    expect(signStyle("nothing" as StepsSignStyle).id).toBe("trident");
  });
  it("the ticked objects hang on the wall, never near a name", () => {
    expect(objectsOf(newArt("objects"))).toHaveLength(SOME_OBJECTS.length);
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const { l, name } = reel(i, { art: { ...newArt("objects"), objects: ["crown", "rocket"] } });
      for (const a of l.art ?? []) {
        n++;
        expect(["crown", "rocket"]).toContain(thingOf(a.key));
        for (const s of l.signs!) {
          const apart = Math.max(Math.abs(s.x - a.x) - s.w / 2, Math.abs(s.y - a.y) - s.h / 2);
          expect(apart, `${name} ${s.k}`).toBeGreaterThan(a.size / 2);
        }
      }
    }
    expect(n).toBeGreaterThan(80);
  });
  it("with own photos both hang there", () => {
    const art = reel(3, { pair: undefined, art: { ...newArt("objects"), photos: ["p1"] } }).l.art!;
    expect(art.some((a) => a.photo) && art.some((a) => thingOf(a.key))).toBe(true);
  });
});
