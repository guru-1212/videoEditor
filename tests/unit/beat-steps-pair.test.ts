import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { newSteps, sampleClips, sampleSong, stepsClips, surprise, withPreset } from "@/lib/engine/beat-steps";
import { shareBeats } from "@/lib/engine/beat-steps-pair";
import { ballAt, type StepsLayout } from "@/lib/engine/beat-steps-path";
import { placesIn } from "@/lib/engine/beat-steps-place";
import { stepsScene } from "@/lib/engine/beat-steps-scene";
import { clipPhotos, floorOf, hiddenOf, newFloor, newHidden, newPair, newPlace, pairOf, secondLook } from "@/lib/engine/beat-steps-story";
import { SurfacePool, type Surface } from "@/lib/engine/canvas";
import { renderFrame } from "@/lib/engine/compositor";
import { createProject } from "@/lib/engine/project";
import type { Asset, BeatStepsLook, BeatStepsSong } from "@/lib/engine/types";

/** Beats every `gap` seconds (with fast notes), silent for `hole` seconds before the big moment. */
function song(gap: number, seconds: number, drop: number | null, o: { fast?: boolean; hole?: number; from?: number } = {}): BeatStepsSong {
  const hits: BeatStepsSong["hits"] = [];
  for (let i = 0; (o.from ?? 0.6) + i * gap < seconds; i++) {
    const t = (o.from ?? 0.6) + i * gap;
    hits.push({ t, p: [0.95, 0.45, 0.75, 0.5][i % 4] });
    if (o.fast && i % 3 === 0) for (const k of [0.5, 0.75]) hits.push({ t: t + gap * k, p: 0.3 });
  }
  const at = drop == null ? null : hits.reduce((a, b) => (Math.abs(b.t - drop) < Math.abs(a.t - drop) ? b : a)).t;
  return { ...sampleSong(seconds), hits: hits.filter((h) => !(at != null && o.hole && h.t < at - 1e-6 && h.t > at - o.hole)), drop: at };
}
const look = (more: Partial<BeatStepsLook>): BeatStepsLook => ({ ...newSteps().look, words: false, ...more });
const lay = (l: BeatStepsLook, s: BeatStepsSong, seconds = 15, ratio = 9 / 16): StepsLayout => {
  const clips = sampleClips(l, s, seconds, "a");
  return stepsScene(stepsClips(clips)[0], clips, ratio).layout;
};
const SONGS: [string, BeatStepsSong][] = [];
for (const gap of [0.2, 0.32, 0.5, 0.85, 1.5]) for (const fast of [false, true]) for (const hole of [0, 2.4]) SONGS.push([`${gap} s${fast ? ", fast notes" : ""}${hole ? ", silent before the drop" : ""}`, song(gap, 15, 7, { fast, hole })]);
const landings = (s: BeatStepsSong, until: number) => s.hits.map((h) => h.t).filter((t) => t < until);

describe("Two balls", () => {
  const two = look({ pair: newPair() });

  it.each(SONGS)("land on every beat, stay on their sides and never touch: %s", (_, s) => {
    for (const ratio of [9 / 16, 1]) {
      const l = lay(two, s, 15, ratio);
      const at = new Set(l.steps.map((x) => x.at.toFixed(3)));
      for (const t of landings(s, l.steps[l.steps.length - 1].at + 1e-6)) expect(at.has(t.toFixed(3)), `beat at ${t}`).toBe(true);
      for (const x of l.steps) {
        const b = ballAt(l, x.at, x.who)!;
        // On top of its step, exactly on the beat.
        expect(Math.abs((b.y - x.y) * Math.cos(x.tilt) - (b.x - x.x) * Math.sin(x.tilt) - x.h / 2 - l.r)).toBeLessThan(0.02);
        expect(Math.sign(x.x)).toBe(x.who ? 1 : -1);
      }
      for (let t = 0; t < 15; t += 1 / 30) {
        const [a, b] = [ballAt(l, t, 0)!, ballAt(l, t, 1)!];
        expect(Number.isFinite(a.x + a.y + b.x + b.y)).toBe(true);
        expect(Math.hypot(a.x - b.x, a.y - b.y), `apart at ${t}`).toBeGreaterThan(2 * l.r - 0.02);
      }
    }
  });

  it("rolls clear of the step it leaves, also after the long one they meet on", () => {
    for (const gap of [1.5, 1.64, 2]) for (const ballSize of [0.6, 1, 1.5]) {
      const l = lay(look({ pair: newPair(), ballSize }), song(gap, 15, 0.6 + gap * 3));
      for (const who of [0, 1] as const) for (const [i, leg] of (who ? l.legs2! : l.legs).entries()) {
        const before = (who ? l.legs2! : l.legs)[i - 1];
        if (!before?.rail || leg.to > (l.ending?.from ?? 15)) continue;
        for (let t = leg.from; t < leg.to; t += 0.02) for (const s of l.steps) {
          if (s.at > leg.from) continue;
          const b = ballAt(l, t, who)!;
          const gone = Math.hypot(Math.max(0, Math.abs(b.x - s.x) - s.len / 2), Math.max(0, Math.abs(b.y - s.y) - s.h / 2));
          expect(gone, `${gap} s, size ${ballSize}, at ${t.toFixed(2)}`).toBeGreaterThan(l.r * 0.6);
        }
      }
    }
  });

  it("gets larger all along the slider, and the second ball never borrows the first one's photo", () => {
    const sizes = [0.6, 0.8, 1, 1.2, 1.4].map((ballSize) => lay(look({ pair: newPair(), ballSize }), song(0.5, 15, 7)).r);
    sizes.forEach((r, i) => i && expect(r).toBeGreaterThan(sizes[i - 1]));
    expect(secondLook(look({ ball: "photo", photo: "me" }), newPair())).toMatchObject({ ball: "photo", photo: null });
    expect(secondLook(look({ ball: "gold" }), newPair()).ball).toBe("gold");
  });

  it("meet side by side for the first time on the big moment", () => {
    const s = song(0.5, 15, 7);
    const l = lay(two, s);
    expect(l.drop).toBeCloseTo(s.drop!, 5);
    const near = (t: number) => ballAt(l, t, 1)!.x - ballAt(l, t, 0)!.x;
    expect(near(l.drop!)).toBeLessThan(2 * l.r + 0.12);
    expect(ballAt(l, l.drop!, 0)!.y).toBeCloseTo(ballAt(l, l.drop!, 1)!.y, 5);
    for (const x of l.steps.filter((q) => q.at < l.drop! - 0.01)) expect(near(x.at)).toBeGreaterThan(2 * l.r + 0.3);
  });

  it("find a beat to meet on without a big moment, and with hardly any beats", () => {
    const at = Array.from({ length: 20 }, (_, i) => ({ at: i * 0.5, p: i === 11 ? 0.9 : 0.5 }));
    expect(shareBeats(at, null, 0).meet).toBe(11);
    // A "big moment" on the first beat leaves them no time apart.
    expect(shareBeats(at, 0, 0).meet).toBe(11);
    for (const n of [0, 1, 2, 3]) {
      const few = { ...song(0.5, 15, null), hits: at.slice(0, n).map((h) => ({ t: h.at + 0.6, p: h.p })) };
      for (const seconds of [1, 4, 15]) {
        const l = lay(two, few, seconds);
        for (let t = 0; t < seconds; t += 0.1) for (const who of [0, 1] as const) {
          const b = ballAt(l, t, who);
          if (b) expect(Number.isFinite(b.x + b.y)).toBe(true);
        }
      }
    }
  });

  it("end inside a heart: its left half has the first one's colour, its right half the other's", () => {
    const l = lay(two, song(0.5, 15, 7));
    const e = l.ending!;
    for (const p of e.pieces) expect(p.color).toBe(p.x > 0 ? 1 : 0);
    const xs = e.pieces.map((p) => p.x);
    const ys = e.pieces.map((p) => p.y);
    for (const who of [0, 1] as const) {
      const b = ballAt(l, 14, who)!;
      expect(b.x - l.r).toBeGreaterThan(Math.min(...xs));
      expect(b.x + l.r).toBeLessThan(Math.max(...xs));
      expect(b.y).toBeGreaterThan(Math.min(...ys));
      expect(b.y).toBeLessThan(Math.max(...ys));
    }
    expect(lay(look({ pair: newPair(), ending: "none" }), song(0.5, 15, 7)).ending).toBeNull();
  });

  it("are a reel of their own, and stay with ready looks and Surprise me", () => {
    const all = look({ ball: "photo", photo: "me", pair: { ...newPair(), photo: "you", text: "A & B" }, hidden: newHidden("pic"), floor: newFloor(), almost: true });
    expect([hiddenOf(all), floorOf(all)]).toEqual([null, null]);
    expect(lay(all, song(0.5, 15, 7)).miss).toBeNull();
    for (const l of [withPreset(all, "stage"), surprise(all, () => 0.4)]) expect(l).toMatchObject({ ball: "photo", photo: "me", pair: all.pair });
    // Switched off, everything is as if it never was there.
    const s = song(0.5, 15, 7);
    expect(lay(look({ pair: { ...newPair(), on: false }, place: { ...newPlace("x"), on: false } }), s).steps).toEqual(lay(look({}), s).steps);
  });
});

describe("My own place", () => {
  const spots = [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.25 }, { x: 0.5, y: 0.7 }];
  const own = look({ place: { ...newPlace("room", 0.75), spots } });

  it.each(SONGS)("lands on every beat, exactly on one of the places: %s", (_, s) => {
    const l = lay(own, s);
    expect(l.steps.map((x) => x.at.toFixed(3))).toEqual(landings(s, 14.98).map((t) => t.toFixed(3)));
    const { at } = placesIn(own.place!, 9 / 16);
    for (const x of l.steps) {
      const b = ballAt(l, x.at)!;
      expect(b.y - l.r).toBeCloseTo(x.y, 3);
      expect(at.some((p) => Math.abs((p.x - 0.5) * 9.4 * (9 / 16) - x.x) < 1e-6 && Math.abs((0.5 - p.y) * 9.4 - x.y) < 1e-6)).toBe(true);
      // It always comes down on it from above.
      expect(ballAt(l, x.at - 0.004)!.y).toBeGreaterThan(b.y);
    }
    // In order: 1, 2, 3, 1… (or again on the same one).
    l.steps.forEach((x, i) => i && expect([l.steps[i - 1].color, (l.steps[i - 1].color + 1) % 3]).toContain(x.color));
    // In through the top, out through the top.
    expect(ballAt(l, 0)!.y).toBeGreaterThan(ballAt(l, l.steps[0].at)!.y);
    if (15 - l.steps[l.steps.length - 1].at > 0.95) expect(ballAt(l, 14.99)!.y - l.r).toBeGreaterThan(9.4 / 2);
  });

  it("keeps what was tapped in the picture, whatever the shape of the photo", () => {
    for (const ratio of [0.4, 0.56, 1, 1.78, 3]) for (const frame of [9 / 16, 1, 16 / 9]) {
      const { crop, at } = placesIn({ ...newPlace("x", ratio), spots: [{ x: 0.9, y: 0.9 }] }, frame);
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.w).toBeLessThanOrEqual(1.0001);
      expect(crop.y + crop.h).toBeLessThanOrEqual(1.0001);
      expect(((crop.w * ratio) / crop.h).toFixed(3)).toBe(frame.toFixed(3));
      for (const p of at) expect(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1).toBe(true);
    }
  });

  it("shows more of the photo when the tapped things are far apart, so each is hit where it is", () => {
    const spots = [{ x: 0.08, y: 0.3 }, { x: 0.92, y: 0.8 }];
    for (const ratio of [0.56, 0.75, 1.33, 1.78]) for (const frame of [9 / 16, 1, 16 / 9]) {
      const { crop, at } = placesIn({ ...newPlace("x", ratio), spots }, frame);
      expect(((crop.w * ratio) / crop.h).toFixed(3)).toBe(frame.toFixed(3));
      at.forEach((p, i) => {
        expect(crop.x + p.x * crop.w).toBeCloseTo(spots[i].x, 3);
        expect(crop.y + p.y * crop.h).toBeCloseTo(spots[i].y, 3);
      });
      // Never smaller than needed: one direction is filled.
      expect(Math.min(crop.w, crop.h)).toBeLessThanOrEqual(1.0001);
    }
  });

  it("without a photo it is an ordinary reel; hardly any beats do no harm", () => {
    const s = song(0.5, 15, 7);
    expect(lay(look({ place: newPlace() }), s).steps).toEqual(lay(look({}), s).steps);
    expect(pairOf(look({ place: newPlace("x"), pair: newPair() }))).toBeNull();
    for (const n of [0, 1, 2]) {
      const l = lay(own, { ...s, hits: s.hits.slice(0, n) }, 4);
      expect(l.steps).toHaveLength(n);
      for (let t = 0; t < 4; t += 0.1) { const b = ballAt(l, t); if (b) expect(Number.isFinite(b.x + b.y)).toBe(true); }
    }
  });
});

describe("Their pictures", () => {
  const surface = (width: number, height: number): Surface => {
    const canvas = createCanvas(width, height) as never;
    return { canvas, ctx: (canvas as { getContext(k: string): never }).getContext("2d"), width, height };
  };
  const plain = (color: string) => {
    const c = createCanvas(60, 80);
    c.getContext("2d").fillStyle = color;
    c.getContext("2d").fillRect(0, 0, 60, 80);
    return c;
  };
  const files: Record<string, unknown> = { you: plain("#20ff40"), room: plain("#808080") };
  const frame = (l: BeatStepsLook, t: number) => {
    const p = createProject("p", "t");
    p.clips = sampleClips(l, song(0.5, 15, 7), 15);
    const s = surface(216, 384);
    renderFrame(s, p, t, { pool: new SurfacePool(surface, 216, 384), factory: surface, assets: Object.fromEntries(["you", "room"].map((id) => [id, { id, kind: "image" } as Asset])), quality: "export", getFrame: (_c, a) => ({ image: files[a.id] as never, width: 60, height: 80 }) });
    return s.ctx.getImageData(0, 0, 216, 384).data;
  };

  it("are loaded, exported and backed up", () => {
    const [clip] = sampleClips(look({ ball: "photo", photo: "me", pair: { ...newPair(), photo: "you" }, place: newPlace("room") }), song(0.5, 15, 7), 15);
    expect(clipPhotos(clip).sort()).toEqual(["me", "room", "you"]);
  });

  it("the second photo is on the second ball", () => {
    const l = look({ style: "glow", pair: { ...newPair(), photo: "you" } });
    const green = (d: Uint8ClampedArray) => { let [n, x] = [0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 120 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.6) { n++; x += (i / 4) % 216; } return { n, x: x / n }; };
    const g = green(frame(l, 4.3));
    expect(g.n).toBeGreaterThan(200);
    expect(g.x).toBeGreaterThan(108);
    expect(green(frame({ ...l, pair: null }, 4.3)).n).toBe(0);
  });

  it("a hit lights up the photo where the ball lands, and it is dark again after", () => {
    const l = look({ style: "glow", hits: ["light"], ballGlow: 0, trail: 0, bright: 0.4, burst: false, place: { ...newPlace("room"), spots: [{ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.8 }] } });
    const light = (d: Uint8ClampedArray, y: number) => { let n = 0; for (let x = 60; x < 156; x++) n += d[(Math.round(y * 384) * 216 + x) * 4 + 1]; return n / 96; };
    // Lands on the lower place at 1.1, on the upper one at 1.6.
    const [low, up] = [frame(l, 1.12), frame(l, 1.62)];
    expect(light(low, 0.88)).toBeGreaterThan(light(up, 0.88) * 1.3);
    expect(light(up, 0.38)).toBeGreaterThan(light(low, 0.38) * 1.1);
  });
});
