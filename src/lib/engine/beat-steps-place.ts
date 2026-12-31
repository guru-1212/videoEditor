/**
 * A "Beat Steps" reel in the user's own photo: the ball lands on the things they tapped (a cup, a bell, a
 * table), one after the other, exactly on the beats. The camera stands still, as the photo does. It falls
 * as things really fall, so before a silent moment it flies high, even out of the picture, and is back
 * on the next beat. It leaves through the top and comes in there, so the reel starts over unseen. Pure.
 */
import { BALL_R, CAM_RATE, type LayoutInput, type Leg, type Step, type StepsLayout, VIEW } from "./beat-steps-path";
import { cropTo, placeOf } from "./beat-steps-story";
import type { StepsPlace } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** How fast things fall (units a second, each second). */
const G = 15;
/** Notes faster than this (seconds) are small hops on the same thing… */
const FAST = 0.24;
/** …but not more of them than this. */
const HOPS = 3;

export const PLACES_MAX = 8;
/** Until something was tapped. */
export const SOME_PLACES = [{ x: 0.3, y: 0.46 }, { x: 0.72, y: 0.38 }, { x: 0.52, y: 0.68 }];

/**
 * The part of the photo that fills the picture, and where the tapped places are in there, 0..1. When they are
 * too far apart for that, it shows more of the photo: the part is then larger than the photo in one direction.
 */
export function placesIn(place: StepsPlace, frame: number, own = place.ratio || 0.75): { crop: ReturnType<typeof cropTo>; at: { x: number; y: number }[] } {
  const spots = place.spots.length ? place.spots : SOME_PLACES;
  const ends = (k: "x" | "y") => [Math.min(...spots.map((s) => s[k])), Math.max(...spots.map((s) => s[k]))];
  const [[x0, x1], [y0, y1]] = [ends("x"), ends("y")];
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const crop = cropTo(frame, clamp(own, 0.2, 5), x, y);
  const more = Math.max(Math.min(1, (x1 - x0) / 0.84) / crop.w, Math.min(1, (y1 - y0) / 0.84) / crop.h);
  if (more > 1) {
    const from = (mid: number, size: number) => (size >= 1 ? (1 - size) / 2 : clamp(mid - size / 2, 0, 1 - size));
    [crop.w, crop.h] = [crop.w * more, crop.h * more];
    [crop.x, crop.y] = [from(x, crop.w), from(y, crop.h)];
  }
  return { crop, at: spots.map((s) => ({ x: clamp((s.x - crop.x) / crop.w, 0.05, 0.95), y: clamp((s.y - crop.y) / crop.h, 0.06, 0.98) })) };
}

/** How high the ball rises on its way to something `dy` higher, `T` seconds later. */
function riseFor(dy: number, T: number): number {
  const v = dy / T + (G * T) / 2;
  // So little time that it would arrive on the way up: faster than things fall, but from above.
  return Math.max(v > 0 ? (v * v) / (2 * G) : 0, dy + 0.14, 0.03);
}

export function layoutPlace(input: LayoutInput): StepsLayout {
  const { start, end, look, ratio } = input;
  const view = ratio < 1 ? VIEW : 7.6;
  const wide = view * ratio;
  const r = BALL_R * clamp(look.ballSize, 0.5, 1.6) * 0.95;
  const at = placesIn(placeOf(look)!, ratio).at.map((s) => ({ x: (s.x - 0.5) * wide, y: (0.5 - s.y) * view }));
  const hits = input.hits.filter((h) => h.at >= start - 1e-6 && h.at < end - 0.02);
  const top = view / 2 + r + 0.6;

  const steps: Step[] = [];
  const legs: Leg[] = [];
  let k = 0;
  let hops = 0;
  hits.forEach((h, i) => {
    const before = hits[i - 1];
    const dt = before ? h.at - before.at : 9;
    const from = at[k];
    if (before) {
      if (dt < FAST && hops < HOPS) hops++;
      else [k, hops] = [(k + 1) % at.length, 0];
    }
    const to = at[k];
    if (before) legs.push({ from: before.at, to: h.at, x0: from.x, y0: from.y + r, x1: to.x, y1: to.y + r, peak: riseFor(to.y - from.y, dt) });
    else {
      const y0 = Math.max(top, to.y + r + 1);
      legs.push({ from: h.at - Math.sqrt((2 * (y0 - to.y - r)) / G), to: h.at, x0: to.x * 0.55, y0, x1: to.x, y1: to.y + r, peak: 0 });
    }
    steps.push({ ...h, word: undefined, x: to.x, y: to.y, len: 2 * r, h: 0, tilt: 0, color: k, strong: false });
  });
  const last = hits[hits.length - 1];
  if (last) {
    const p = at[k];
    const T = clamp(end - last.at, 0.12, 0.95);
    legs.push({ from: last.at, to: last.at + T, x0: p.x, y0: p.y + r, x1: p.x * 0.6, y1: top, peak: top - p.y - r + 0.05 });
  }
  let drop: number | null = null;
  if (input.drop != null) for (const s of steps) if (Math.abs(s.at - input.drop) < Math.min(0.13, drop == null ? 9 : Math.abs(drop - input.drop))) drop = s.at;
  const n = Math.max(2, Math.ceil((end - start) * CAM_RATE) + 2);
  return { steps, legs, rails: [], ending: null, drop, view, r, start, end, miss: null, slabs: [], mosaic: null, cam: new Float32Array(n), camX: new Float32Array(n), place: true };
}
