/**
 * Figures the ball never needs ("Toy cricketers" …): where the ball's way leaves the wall empty somebody stands
 * and watches, so that the picture is never bare. They keep clear of the ball, of the rails, of the other figures
 * and of a name on the wall. Found by counting, so a reel is the same on every phone. Pure.
 */
import type { Search } from "./beat-steps-later";
import { CAM_RATE, onLeg, rnd, zoomOf, type Leg, type StepsLayout } from "./beat-steps-path";
import { apart, between, CLEAR, type PlacedToy } from "./beat-steps-toys";
import { bodyBox, feetFor, makeToy, roomOf, type Box } from "./beat-steps-toy-pose";
import type { BeatStepsLook } from "./types";

const { abs, ceil, floor, max, min } = Math;
/** The wall in little squares (units). */
const CELL = 0.08;
/** They are tried every so many units. */
const STEP = 0.13;
/** The air between somebody who watches and the ball, and a rail. */
const AIR = 0.1;
const ROD = 0.2;
/** So far apart (1 = just beside each other, or just below) figures are on a wall that is full. */
const FULL = 1.16;
/** More than this nobody needs: in a short reel, and for each second of a long one. */
const MOST = 160;
const MORE = 0.9;
/** The second ones are a little smaller, for holes where the others have no room. The last ones stand closer, only where there are fewer than ENOUGH in the picture. */
const SIZES = [[1, FULL], [0.86, FULL], [0.86, 1], [0.74, 0.92]] as const;
const ENOUGH = 5;
/** Every so many pictures of the camera it is counted how many are seen. */
const LOOKS = 5;
/** They stand as far to the side as the picture goes, but no further than this from the middle. */
const SIDE = { tall: 5.4, wide: 7.4 };
/** Places are kept in packs of this many, so that the best one is found quickly. */
const PACK = 64;

const grown = (b: Box, by: number): Box => ({ left: b.left - by, right: b.right + by, low: b.low - by, high: b.high + by });
const at = (b: Box, x: number, y: number, f: 1 | -1, s: number): Box => ({ left: x + s * (f > 0 ? b.left : -b.right), right: x + s * (f > 0 ? b.right : -b.left), low: y + s * b.low, high: y + s * b.high });
const spotOn = (l: Leg, t: number) => (l.way ? l.way(min(1, max(0, (t - l.from) / max(1e-3, l.to - l.from)))) : onLeg(l, t));

/** How it stands and waits (size 1, looks to the right, its feet at 0). */
const still = (() => {
  let made: { wait: Box; z: number } | null = null;
  return () => {
    if (!made) {
      const z = feetFor({ x: 0, y: 0, nx: 0.6, ny: 0.8 }, { scale: 1, r: 0.19, f: 1 })[2];
      made = { wait: roomOf(makeToy({ hits: [], feet: [0, 0, z], f: 1, r: 0.19, scale: 1 })).swing, z };
    }
    return made;
  };
})();

/** Somebody could stand here. */
interface Spot {
  x: number;
  y: number;
  f: 1 | -1;
  body: Box;
  swing: Box;
  /** How far the next figure is (0 = there is no room any more), and a little chance. */
  far: number;
  more: number;
}

/** `room`: what head, body and stand of this figure take (see Character.room). */
export function* onlookers(l: StepsLayout, look: BeatStepsLook, ratio: number, seed: number, room?: { side: number; high: number }): Search<PlacedToy[]> {
  const { toys } = l;
  if (!toys?.list.length) return [];
  const { scale } = toys;
  const until = l.ending ? l.ending.from : l.end;
  // What is ever seen of the wall, before the shape at the end comes together.
  const zoom = zoomOf(look);
  const tall = l.view / 2 / min(1, zoom) + 0.3;
  let [top, low] = [-Infinity, Infinity];
  const last = min(l.cam.length - 1, ceil((until - l.start) * CAM_RATE));
  for (let i = 0; i <= last; i++) [top, low] = [max(top, l.cam[i]), min(low, l.cam[i])];
  [top, low] = [top + tall, low - tall - 1.6 * scale];
  const edge = min(max(toys.half, ratio > 1.2 ? SIDE.wide : SIDE.tall), (l.view * ratio) / 2 / min(1, zoom) + 0.12);

  // So many points of the ball's way, and of its rails, are in each part of the wall.
  const [wide, high] = [ceil((2 * edge + 1) / CELL), ceil((top - low + 1) / CELL)];
  const line = wide + 1;
  const ball = new Int32Array(line * (high + 1));
  const rail = new Int32Array(line * (high + 1));
  const put = (list: Int32Array, x: number, y: number) => {
    const [a, b] = [floor((x + edge + 0.5) / CELL), floor((y - low + 0.5) / CELL)];
    if (a >= 0 && a < wide && b >= 0 && b < high) list[(b + 1) * line + a + 1]++;
  };
  for (const q of l.legs) {
    if (q.from > until + 0.5) break;
    if (q.rail) continue;
    yield;
    for (let t = q.from; t < min(q.to, until + 0.5); t += 0.008) {
      const p = spotOn(q, t);
      put(ball, p.x, p.y);
    }
  }
  for (const q of l.rails) for (let k = 0, n = ceil(q.length / 0.05); k <= n; k++) put(rail, q.at(k / n).x, q.at(k / n).y);
  for (const list of [ball, rail])
    for (let b = 1; b <= high; b++) {
      if (b % 500 === 0) yield;
      for (let a = 1; a <= wide; a++) list[b * line + a] += list[b * line + a - 1] + list[(b - 1) * line + a] - list[(b - 1) * line + a - 1];
    }
  const many = (list: Int32Array, q: Box) => {
    const [a0, a1] = [max(0, floor((q.left + edge + 0.5) / CELL)), min(wide, floor((q.right + edge + 0.5) / CELL) + 1)];
    const [b0, b1] = [max(0, floor((q.low - low + 0.5) / CELL)), min(high, floor((q.high - low + 0.5) / CELL) + 1)];
    return a1 <= a0 || b1 <= b0 ? 0 : list[b1 * line + a1] - list[b0 * line + a1] - list[b1 * line + a0] + list[b0 * line + a0];
  };
  const free = (q: Box) => !many(ball, grown(q, l.r + AIR)) && !many(rail, grown(q, l.r + ROD));
  const names: Box[] = (l.signs ?? []).map((s) => grown({ left: s.x - s.w / 2, right: s.x + s.w / 2, low: s.y - s.h / 2, high: s.y + s.h / 2 }, 0.25));

  const all = [...toys.list].sort((a, b) => b.at[1] - a.at[1]);
  /** How far it is from the next one: see FULL. */
  const away = (x: number, y: number, q: PlacedToy) => Math.sqrt(((x - q.at[0]) / (1.24 * scale)) ** 2 + ((y - q.at[1]) / (2.05 * scale)) ** 2);
  const near = (y: number) => {
    let [a, b] = [0, all.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (all[m].at[1] > y + 5 * scale) a = m + 1;
      else b = m;
    }
    const from = a;
    while (a < all.length && all[a].at[1] > y - 5 * scale) a++;
    return all.slice(from, a);
  };

  /* How many are in the picture, at some moments of the camera; those are found by its height. */
  const wideBy = (l.view * ratio) / 2 / zoom;
  const highBy = l.view / 2 / zoom;
  const inside = (b: Box, i: number) => b.left > l.camX[i] - wideBy - 0.15 && b.right < l.camX[i] + wideBy + 0.15 && b.low > l.cam[i] - highBy - 0.1 && b.high < l.cam[i] + highBy + 0.2;
  const moments = new Map<number, number[]>();
  const seen = new Uint16Array(last + 1);
  for (let i = 0; i <= last; i += LOOKS) {
    const row = floor(l.cam[i]);
    const list = moments.get(row);
    if (list) list.push(i);
    else moments.set(row, [i]);
  }
  /** The moments when something here is in the picture. */
  const when = function* (b: Box) {
    for (let row = floor(b.high - highBy - 0.2); row <= floor(b.low + highBy + 0.1); row++) for (const i of moments.get(row) ?? []) if (inside(b, i)) yield i;
  };
  const count = (q: PlacedToy) => {
    for (const i of when(q.body)) if (abs(q.at[1] - l.cam[i]) < highBy) seen[i]++;
  };
  all.forEach(count);
  const wantedAt = (b: Box) => {
    for (const i of when(b)) if (seen[i] < ENOUGH) return true;
    return false;
  };
  /** Could somebody at about this height be wanted? */
  const wantedNear = (y: number) => {
    for (let row = floor(y - highBy - 2); row <= floor(y + highBy + 2); row++) if (moments.get(row)?.some((i) => seen[i] < ENOUGH)) return true;
    return false;
  };

  const { wait, z } = still();
  const out: PlacedToy[] = [];
  const most = max(MOST, ceil(MORE * (until - l.start)));
  for (const [size, full] of SIZES) {
    if (out.length >= most) break;
    /** Only where there are too few. */
    const few = full < FULL;
    const new0 = out.length;
    const s = scale * size;
    const clear = max(0.3, CLEAR * 1.1) * min(1, scale / 0.62);
    const spots: Spot[] = [];
    for (let y = low; y < top; y += STEP) {
      if (few && !wantedNear(y)) continue;
      yield;
      const here = near(y);
      for (let x = -edge + 0.3 * s; x < edge - 0.3 * s; x += STEP) {
        const body = bodyBox([x, y], s, room);
        if (body.left < -edge || body.right > edge || !free(body)) continue;
        if (few && !wantedAt(body)) continue;
        // It looks to the middle, where the ball is, if there is room for its bat.
        const middle = x > 0 ? -1 : 1;
        const good = ([middle, -middle] as const).find((f) => free(at(wait, x, y, f as 1 | -1, s)));
        if (!good) continue;
        const f = good as 1 | -1;
        const swing = at(wait, x, y, f, s);
        if (names.some((n) => apart(n, body) < 0 || apart(n, swing) < 0)) continue;
        let far = 3;
        for (const q of here) {
          far = min(far, away(x, y, q));
          if (far < full || between(body, q.body, scale) < clear || apart(body, q.swing) < 0.08 || apart(swing, q.body) < 0.08) {
            far = 0;
            break;
          }
        }
        if (far) spots.push({ x, y, f, body, swing, far, more: 0.12 * rnd(seed, 811, spots.length) });
      }
    }
    /** The best place of each pack. */
    const best: (Spot | null)[] = [];
    const pack = (k: number) => {
      let one: Spot | null = null;
      for (let i = k * PACK; i < min(spots.length, (k + 1) * PACK); i++) if (spots[i].far && (!one || spots[i].far + spots[i].more > one.far + one.more)) one = spots[i];
      best[k] = one;
    };
    for (let k = 0; k * PACK < spots.length; k++) pack(k);
    while (out.length < most) {
      yield;
      // The emptiest place first.
      let one: Spot | null = null;
      for (const q of best) if (q && (!one || q.far + q.more > one.far + one.more)) one = q;
      if (!one) break;
      const toy: PlacedToy = { ...makeToy({ hits: [], feet: [one.x, one.y, z * s], f: one.f, r: l.r, scale: s, seed: toys.list.length + out.length }), own: [], body: one.body, swing: one.swing };
      out.push(toy);
      count(toy);
      // (The places are in order of their height: only those near it change.)
      const reach = max(6.5 * scale, few ? 2 * highBy + 2.5 * scale : 0);
      let [a, b] = [0, spots.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (spots[m].y < one.y - reach) a = m + 1;
        else b = m;
      }
      let i = a;
      for (; i < spots.length && spots[i].y <= one.y + reach; i++) {
        const q = spots[i];
        if (!q.far) continue;
        q.far = min(q.far, away(q.x, q.y, toy));
        if (q.far < full || between(q.body, toy.body, scale) < clear || apart(q.body, toy.swing) < 0.08 || apart(q.swing, toy.body) < 0.08 || (few && !wantedAt(q.body))) q.far = 0;
      }
      for (let k = floor(a / PACK); k * PACK < i; k++) pack(k);
    }
    all.push(...out.slice(new0));
    all.sort((a, b) => b.at[1] - a.at[1]);
  }
  // (From the top down: those beside each other have different colours then.)
  return out.sort((a, b) => b.at[1] - a.at[1]);
}
