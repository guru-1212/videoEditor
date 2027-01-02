/**
 * How the ball of a "Beat Steps" reel makes room for a name on the wall: it comes in from the side and not
 * from above, where the name hangs, and at the end it leaves to the side, never across the name. Pure.
 */
import type { Ending, Leg } from "./beat-steps-path";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** What a name asks of the ball's way. */
export interface SignRoom {
  /** One hangs above the first steps. */
  start: boolean;
  /** One comes at the end: how large the shape next to it still is, 0..1. Missing = none comes. */
  shape?: number;
  /** So far from the middle the ball is out of the picture. */
  out: number;
  /** The same in a picture that is not zoomed out. Figures are placed for a ball from there, so no zoom moves them. */
  near: number;
}

/** A name on the wall. */
export interface SignSpot {
  k: "start" | "way" | "end";
  /** The middle of its room, and how large that is. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** When it is there. It grows out of the wall after `from` and is gone a moment after `to`. */
  from: number;
  to: number;
}

/** The last seconds belong to a shape only in a reel longer than this; a name alone at the end needs less. */
const SHAPE_FROM = 5;
const NAME_FROM = 2.6;
/** In a short reel the name comes without the shape. */
export const noShape = (start: number, end: number, sign: SignRoom | null | undefined) => !!sign?.shape && end - start <= SHAPE_FROM;
/** When the end begins at the earliest, or null: no end but the last jump. `shape`: one was chosen. */
export function endFrom(start: number, end: number, sign: SignRoom | null | undefined, usual: number): number | null {
  const time = end - start;
  if (time > SHAPE_FROM) return end - usual;
  return sign?.shape && time >= NAME_FROM ? end - Math.max(1.2, time * 0.34) : null;
}

/** The same flight seen for longer: it begins earlier ("from"), or ends later ("to"), further out at `x`. */
export function longer(l: Leg, which: "from" | "to", x: number): Leg {
  const T = l.to - l.from;
  const more = ((which === "to" ? x - l.x1 : l.x0 - x) * T) / (l.x1 - l.x0);
  if (!(more > 0)) return l;
  const g = ((Math.sqrt(2 * l.peak) + Math.sqrt(2 * Math.max(0.0001, l.peak + l.y0 - l.y1))) / T) ** 2;
  const up = Math.sqrt(2 * g * l.peak);
  if (which === "to") return { ...l, to: l.to + more, x1: x, y1: l.y1 + (up - g * T) * more - (g * more * more) / 2 };
  return { ...l, from: l.from - more, x0: x, y0: l.y0 - up * more - (g * more * more) / 2, peak: (up + g * more) ** 2 / (2 * g) };
}

/** Into the picture from the side, and down onto the first step at (x, y). */
export function fromTheSide(from: number, to: number, x: number, y: number, dir: 1 | -1, out: number): Leg {
  const x0 = -dir * out;
  // (Until then it is not seen.)
  const T = clamp(Math.abs(x - x0) / 7, 0.45, Math.max(0.45, Math.min(0.9, to - from)));
  return { from: to - T, to, x0, y0: y + 0.95, x1: x, y1: y, peak: 0.12 };
}

/** One last hop, out of the picture. */
export function outToTheSide(from: number, to: number, x: number, y: number, side: 1 | -1, out: number, peak = 0.5): Leg {
  return { from, to, x0: x, y0: y, x1: side * out, y1: y + 0.2, peak };
}

/** The end with nothing but the name: the ball hops away, and the name lights up on the last beats. `far`: it flies on to there. */
export function aloneAtEnd(o: { from: number; end: number; off: { x: number; y: number }; out: number; far?: number; view: number; side: 1 | -1; beats: { at: number; p: number }[]; room?: (leg: Leg) => number }): { legs: Leg[]; ending: Ending } {
  const { from, end, off } = o;
  // (So far that its shadow is gone too.)
  const out = o.out + 1.4;
  const time = end - from;
  const gone = from + Math.min(0.75, time * 0.5);
  let leg = outToTheSide(from, gone, off.x, off.y, o.side, out, 0.8);
  // Other steps can stand around it: of some hops the one with the most room.
  let most = o.room?.(leg) ?? 9;
  for (const peak of [0.8, 0.4, 1.3, 1.9])
    for (const side of [o.side, -o.side as 1 | -1]) {
      if (most > 0.02) break;
      const one = outToTheSide(from, gone, off.x, off.y, side, out, peak);
      const room = o.room!(one);
      if (room > most) [leg, most] = [one, room];
    }
  if (o.far) leg = longer(leg, "to", Math.sign(leg.x1) * (o.far + 1.4));
  const stay: Leg = { from: leg.to, to: Math.max(end, leg.to + 0.5), x0: leg.x1, y0: leg.y1, x1: leg.x1, y1: leg.y1, peak: 0.01 };
  return { legs: [leg, stay], ending: { from, done: from + Math.min(time * 0.5, 1.7), to: end, pieces: [], y: off.y - 3, view: o.view * 1.12, beats: o.beats.map((h) => ({ at: h.at, p: h.p, air: true })) } };
}
