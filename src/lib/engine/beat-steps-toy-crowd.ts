/**
 * Figures the ball never needs ("Toy cricketers" …): where the ball's way leaves the wall empty somebody stands
 * and watches, so that the picture is never bare. They keep clear of the ball, of the rails, of the other figures
 * and of a name on the wall. Found by counting, so a reel is the same on every phone. Pure.
 */
import { CAM_RATE, onLeg, rnd, zoomOf, type StepsLayout } from "./beat-steps-path";
import { apart, between, CLEAR, type PlacedToy } from "./beat-steps-toys";
import { bodyBox, feetFor, makeToy, roomOf, WHEN, type Box } from "./beat-steps-toy-pose";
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
/** More than this nobody needs, however long the song is. */
const MOST = 160;
/** The second ones are a little smaller, for holes where the others have no room. The last ones stand closer, only where there are fewer than ENOUGH in the picture. */
const SIZES = [[1, FULL], [0.86, FULL], [0.86, 1], [0.74, 0.92]] as const;
const ENOUGH = 5;

const grown = (b: Box, by: number): Box => ({ left: b.left - by, right: b.right + by, low: b.low - by, high: b.high + by });
const at = (b: Box, x: number, y: number, f: 1 | -1, s: number): Box => ({ left: x + s * (f > 0 ? b.left : -b.right), right: x + s * (f > 0 ? b.right : -b.left), low: y + s * b.low, high: y + s * b.high });

/** How it stands and waits, and how it hops (size 1, looks to the right, its feet at 0). */
const still = (() => {
  let made: { wait: Box; hop: Box; z: number } | null = null;
  return () => {
    if (!made) {
      const z = feetFor({ x: 0, y: 0, nx: 0.6, ny: 0.8 }, { scale: 1, r: 0.19, f: 1 })[2];
      const o = { hits: [], feet: [0, 0, z] as [number, number, number], f: 1 as const, r: 0.19, scale: 1 };
      made = { wait: roomOf(makeToy(o)).swing, hop: roomOf(makeToy({ ...o, hop: 0 })).swing, z };
    }
    return made;
  };
})();

/** `room`: what head, body and stand of this figure take (see Character.room). */
export function onlookers(l: StepsLayout, look: BeatStepsLook, ratio: number, seed: number, room?: { side: number; high: number }): PlacedToy[] {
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
  const edge = min(toys.half, (l.view * ratio) / 2 / min(1, zoom) + 0.12);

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
    for (let t = q.from; t < min(q.to, until + 0.5); t += 0.008) {
      const p = onLeg(q, t);
      put(ball, p.x, p.y);
    }
  }
  for (const q of l.rails) for (let k = 0, n = ceil(q.length / 0.05); k <= n; k++) put(rail, q.at(k / n).x, q.at(k / n).y);
  for (const list of [ball, rail])
    for (let b = 1; b <= high; b++) for (let a = 1; a <= wide; a++) list[b * line + a] += list[b * line + a - 1] + list[(b - 1) * line + a] - list[(b - 1) * line + a - 1];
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
  const { wait, hop, z } = still();
  const out: PlacedToy[] = [];
  /** How many are in the picture, at a moment of the camera. */
  const wideBy = (l.view * ratio) / 2 / zoom;
  const highBy = l.view / 2 / zoom;
  const inside = (b: Box, i: number) => b.left > l.camX[i] - wideBy - 0.15 && b.right < l.camX[i] + wideBy + 0.15 && b.low > l.cam[i] - highBy - 0.1 && b.high < l.cam[i] + highBy + 0.2;
  const lonely = () => {
    const list: number[] = [];
    for (let i = 0; i <= last; i += 5) {
      let n = 0;
      for (const q of all) if (abs(q.at[1] - l.cam[i]) < highBy && inside(q.body, i)) n++;
      if (n < ENOUGH) list.push(i);
    }
    return list;
  };
  for (const [size, full] of SIZES) {
    let empty = full < FULL ? lonely() : null;
    if (empty && !empty.length) break;
    const new0 = out.length;
    const s = scale * size;
    const clear = max(0.3, CLEAR * 1.1) * min(1, scale / 0.62);
    interface Spot { x: number; y: number; f: 1 | -1; body: Box; swing: Box; far: number; more: number }
    const spots: Spot[] = [];
    for (let y = low; y < top; y += STEP) {
      const here = near(y);
      for (let x = -edge + 0.3 * s; x < edge - 0.3 * s; x += STEP) {
        const body = bodyBox([x, y], s, room);
        if (body.left < -edge || body.right > edge || !free(body)) continue;
        if (empty && !empty.some((i) => inside(body, i))) continue;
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
    while (spots.length && out.length < MOST) {
      // The emptiest place first.
      let best: Spot | null = null;
      for (const q of spots) if (q.far && (!best || q.far + q.more > best.far + best.more)) best = q;
      if (!best) break;
      const toy: PlacedToy = { ...makeToy({ hits: [], feet: [best.x, best.y, z * s], f: best.f, r: l.r, scale: s, seed: toys.list.length + out.length }), own: [], body: best.body, swing: best.swing };
      out.push(toy);
      if (empty) {
        all.push(toy);
        empty = lonely();
        for (const q of spots) if (q.far && !empty.some((i) => inside(q.body, i))) q.far = 0;
      }
      for (const q of spots) {
        if (!q.far || abs(q.y - best.y) > 6.5 * scale) continue;
        q.far = min(q.far, away(q.x, q.y, toy));
        if (q.far < full || between(q.body, toy.body, scale) < clear || apart(q.body, toy.swing) < 0.08 || apart(q.swing, toy.body) < 0.08) q.far = 0;
      }
    }
    if (!empty) all.push(...out.slice(new0));
    all.sort((a, b) => b.at[1] - a.at[1]);
  }

  // Each is glad once, at a loud beat it sees well, when there is room over it.
  // (From the top down: those beside each other have different colours then.)
  return out.sort((a, b) => b.at[1] - a.at[1]).map((q, n) => {
    const swing = at(hop, q.at[0], q.at[1], q.f, q.scale);
    const body = { ...q.body, high: q.body.high + 0.3 * q.scale };
    if (!free(swing) || !free(body) || names.some((b) => apart(b, swing) < 0) || [...toys.list, ...out].some((b) => b !== q && (apart(swing, b.body) < 0.05 || apart(body, b.swing) < 0.02))) return q;
    let best: { at: number; worth: number } | null = null;
    for (const s of l.steps) {
      if (s.at < l.start + 0.6 || s.at > until - WHEN.ready) continue;
      const i = min(l.cam.length - 1, Math.round((s.at - l.start) * CAM_RATE));
      const off = abs(l.cam[i] - q.at[1] - 0.7 * q.scale);
      const worth = s.p - 0.25 * off + 0.3 * rnd(seed, 823, n);
      if (off < l.view * 0.4 && (!best || worth > best.worth)) best = { at: s.at, worth };
    }
    return best ? { ...q, ...makeToy({ ...q, hop: best.at + 0.04 }), swing } : q;
  });
}
