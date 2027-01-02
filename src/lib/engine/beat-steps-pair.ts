/**
 * The way of two balls in a "Beat Steps" reel. Each falls on its own side and the beats go to and fro
 * between them; at the song's big moment they land side by side for the first time. From then on they
 * dance: apart and together again, beat by beat. At the end the steps are a heart around both. Every
 * beat is a landing of one of them, or of both. Pure.
 */
import { BALL_R, CAM_RATE, dropFor, endingTime, LEAP, leapFor, type LayoutInput, type Laid, leanStep, type Leg, onLeg, openRails, orJump, peakFor, QUIET, type Rail, railLeft, rnd, smooth, soften, STEP_H, type Step, type StepsLayout, VIEW, windingRail, zoomOf } from "./beat-steps-path";
import { heartAround } from "./beat-steps-shapes";
import { aloneAtEnd, endFrom, fromTheSide, noShape, outToTheSide } from "./beat-steps-sign-way";
import { hashString } from "./random";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

type Who = 0 | 1;
/** The first ball is on the left. */
const sideOf = (who: Who) => (who ? 1 : -1);

/** Beats further apart than this (seconds) are landed on by both. */
const SLOW = 0.6;
/** After they met they dance together, except on fast notes. */
const DANCE = 0.3;

/** Who lands on each beat, and the beat on which they meet. */
export function shareBeats(at: readonly { at: number; p: number }[], drop: number | null, start: number): { meet: number; who: (Who | 2)[] } {
  const n = at.length;
  if (!n) return { meet: -1, who: [] };
  let meet = -1;
  if (drop != null) at.forEach((h, i) => { if (Math.abs(h.at - drop) < 0.13 && (meet < 0 || Math.abs(h.at - drop) < Math.abs(at[meet].at - drop))) meet = i; });
  if (meet < 2) {
    // No big moment, or right at the start: the strongest beat of the middle.
    const [a, b] = [Math.min(n - 1, Math.max(2, Math.floor(n * 0.4))), Math.max(3, Math.ceil(n * 0.7))];
    meet = a;
    for (let i = a; i < Math.min(b, n); i++) if (at[i].p > at[meet].p + 0.05) meet = i;
  }
  let last: Who = rnd(n, 1) < 0.5 ? 0 : 1;
  const who = at.map((h, i): Who | 2 => {
    const dt = h.at - (i ? at[i - 1].at : start);
    if (i === meet || dt > SLOW || (i > meet && dt >= DANCE)) return 2;
    return (last = last ? 0 : 1);
  });
  return { meet, who };
}

/** How wide a light tube is between two balls. */
const TUBE2 = 0.5;

export const layoutPair = (input: LayoutInput): StepsLayout => orJump(input, layOut);

function layOut(input: LayoutInput): Laid {
  const { start, end, look, ratio } = input;
  const seed = hashString(input.seed);
  const view = ratio < 1 ? VIEW : 7.6;
  const half = Math.min(3.4, (view * ratio) / 2);
  // A little larger than one ball: there are faces on them.
  const size = clamp(look.ballSize, 0.5, 1.6);
  // …as large as there is room for two of them on each side: the slider goes evenly up to that.
  const most = Math.min(0.72, (half - 1.44) / 2);
  const r = size <= 1 ? 1.18 * BALL_R * size : lerp(1.18 * BALL_R, most, Math.min(1, (size - 1) / 0.5));
  // From the middle: side by side; and on the own side, near the other one and far from it.
  const inner = r + 0.05;
  const outer = Math.min(half - r - 0.16, inner + 1.45);
  const near = Math.max(inner + 0.16, outer - 1.02);
  const away = Math.min(outer, inner + 1.2);
  const middle = clamp(half / 2, r + 0.74, half - r - 0.7);

  const all = input.hits.filter((h) => h.at >= start - 1e-6 && h.at < end - 0.02);
  const { sign } = input;
  const heart = look.ending === "none" || noShape(start, end, sign) ? [] : heartAround(Math.min(half * 2 * 1.12 * 0.86, 5.6));
  let last = all.length - 1;
  const endAt = heart.length || sign?.shape ? endFrom(start, end, sign, endingTime(end - start)) : null;
  if (endAt != null) while (last > 0 && all[last].at > endAt) last--;
  const withEnd = endAt != null && last >= 0;
  const hits = all.slice(0, last + 1);
  const { meet, who } = shareBeats(hits, input.drop, start);
  const quiet = input.roll ?? QUIET;
  const jumps = input.jump ?? [];

  /** Light tubes are deeper than boards: a smaller one, and more room below it. */
  const tube = look.step === "tube" && look.style === "3d";
  const deep = tube ? TUBE2 - STEP_H + 0.04 : 0;

  /* Each ball goes out and in, landing by landing, so that both are inside when they meet. */
  const lands: [number[], number[]] = [[], []];
  who.forEach((w, i) => ([0, 1] as const).forEach((b) => (w === 2 || w === b) && lands[b].push(i)));
  const xOf = ([0, 1] as const).map((b) => {
    const m = lands[b].indexOf(meet);
    return new Map(
      lands[b].map((i, k) => {
        const inside = (k - m) % 2 === 0;
        const x = i < meet ? (inside ? near : outer) : inside ? inner : k === m + 1 ? outer : away;
        return [i, sideOf(b) * (i === meet || (i > meet && inside) ? x : x - rnd(seed, 50 + b, i) * 0.08)] as const;
      }),
    );
  });

  const legs: [Leg[], Leg[]] = [[], []];
  const rails: Rail[] = [];
  /** Where each ball landed last, and how far it fell to get there. */
  const was: ({ at: number; x: number; y: number; fell: number; met: boolean } | null)[] = [null, null];
  const spots: { i: number; who: Who; x: number; y: number }[] = [];
  /** A rail that winds down on the ball's own side only. `next`: where it jumps to from there, and how long that takes. */
  const glide = (b: Who, from: number, to: number, x0: number, y0: number, met = false, soft = false, next?: { x: number; leap: number }) => {
    const mid = sideOf(b) * middle;
    if (met) {
      // The step they met on is long: over its edge first.
      const x1 = sideOf(b) * Math.min(2 * inner - 0.05 + 0.75 * r, half - r - 0.1);
      const y1 = y0 - 0.1;
      legs[b].push({ from, to: from + 0.34, x0, y0, x1, y1, peak: 0.3 });
      [from, x0, y0] = [from + 0.34, x1, y1];
    }
    const wind = (reach: number) => {
      const rail = windingRail(from, to, x0 - mid, y0, met ? sideOf(b) : x0 > mid ? -1 : 1, reach, 0.08);
      const at = rail.at;
      // A short one is steeper: at its end the ball must be clear of the step it came from.
      // (Not for a moment only: then it goes on to the other edge of its side, never back under the step.)
      const deep = soft ? 1.15 : Math.max(1, (2 * r + STEP_H + 0.42) / Math.max(0.2, y0 - at(1).y));
      rail.at = (k) => {
        const p = at(k);
        const long = Math.hypot(p.hx, p.hy * deep) || 1;
        return { x: p.x + mid, y: y0 + (p.y - y0) * deep, hx: p.hx / long, hy: (p.hy * deep) / long };
      };
      rail.length *= lerp(1, deep, 0.6);
      rail.color = b;
      return rail;
    };
    let rail = wind(0.4);
    if (next && input.roll) {
      // Wider or narrower bends end it elsewhere: the ball must not fall back through its own rail.
      let most = -1;
      for (const reach of [0.4, 0.58, 0.49, 0.74, 0.66]) {
        const one = wind(reach);
        const e = one.at(1);
        const left = railLeft(one, [{ from: to, to: to + next.leap, x0: e.x, y0: e.y, x1: next.x, y1: e.y - dropFor(next.leap), peak: 0.15 }], r);
        if (left > most + 0.02) [most, rail] = [left, one];
        if (most > 0.9) break;
      }
    }
    const [p, q] = [rail.at(0), rail.at(1)];
    rails.push(rail);
    legs[b].push({ from, to, x0: p.x, y0: p.y, x1: q.x, y1: q.y, peak: 0, rail });
    return { x: q.x, y: q.y };
  };
  // Both follow one line down, so neither runs away from the other.
  let level = 0;
  hits.forEach((h, i) => {
    const both = ([0, 1] as const).filter((b) => who[i] === 2 || who[i] === b);
    /** Nothing is landed on by either of them for this long. */
    const still = i ? h.at - hits[i - 1].at : 0;
    const starts = both.map((b) => {
      const w = was[b];
      // (Off the long step they met on there is no time for a short rail.)
      if (w && !jumps.includes(h.at) && h.at - w.at > (still > quiet && (!w.met || still > 1) ? quiet : QUIET)) {
        const leap = leapFor(h.at - w.at);
        return { ...glide(b, w.at, h.at - leap, w.x, w.y, w.met, !!input.roll && h.at - leap - w.at < 1.05, { x: xOf[b].get(i)!, leap }), at: h.at - leap, fell: 9, soft: true, leap };
      }
      if (!w && h.at - start > QUIET) return { ...glide(b, start - 0.5, h.at - LEAP, sideOf(b) * (half + 0.5), 0), at: h.at - LEAP, fell: 9, soft: true, leap: LEAP };
      return w && { ...w, soft: false, leap: 0 };
    });
    // (A roll for a moment goes down less than a jump of the same time.)
    const short = still > quiet && still <= QUIET && !jumps.includes(h.at);
    let y = i ? level - (short ? 0.92 * dropFor(leapFor(still)) : both.length > 1 ? 0.92 * dropFor(h.at - hits[i - 1].at) : clamp(0.2 + 2.4 * (h.at - hits[i - 1].at), 0.44, 1.7)) : 0;
    // Under its last step there must be room for the ball.
    for (const s of starts) if (s) y = Math.min(y, s.soft ? s.y - Math.max(dropFor(s.leap), s.leap < LEAP ? 2 * r + 0.3 + deep : 0) : s.y - r - 0.3 - deep);
    // A ball that rolls on from here needs room for that under its step before.
    const rolls = both.map((b) => {
      const k = input.roll ? lands[b].find((k) => k > i) : undefined;
      return k != null && hits[k].at - hits[k - 1].at > quiet && !jumps.includes(hits[k].at);
    });
    starts.forEach((s, k) => {
      if (s && rolls[k]) y = Math.min(y, s.y - 2 * r - STEP_H - 0.4 - deep);
    });
    level = y;
    both.forEach((b, k) => {
      const x = xOf[b].get(i)!;
      const s = starts[k];
      if (s) legs[b].push({ from: s.at, to: h.at, x0: s.x, y0: s.y, x1: x, y1: y, peak: s.soft ? (0.06 + 0.16 * h.p) * (s.leap / LEAP) : Math.min(peakFor(h.at - s.at, h.p) * (rolls[k] ? 0.4 : 1), Math.max(0.03, s.fell - 2 * r - 0.12 - deep)) });
      else {
        const from = Math.min(start, h.at - 0.45);
        if (sign?.start) legs[b].push(fromTheSide(from, h.at, x, y, -sideOf(b) as 1 | -1, sign.out));
        else legs[b].push({ from, to: h.at, x0: x + sideOf(b) * 0.4, y0: y + (look.loop ? view * 0.62 + r : clamp((h.at - from) * 5.2, 2.4, 4.6)), x1: x, y1: y, peak: 0 });
      }
      spots.push({ i, who: b, x, y });
      was[b] = { at: h.at, x, y, fell: i === meet ? 9 : s ? s.y - y : 9, met: i === meet };
    });
  });

  // Not one sound to land on: they roll all the time.
  if (input.roll && !input.sign && !hits.length) for (const b of [0, 1] as const) glide(b, start - 0.5, end + 0.5, sideOf(b) * (half + 0.5), 0);

  /* The steps */
  const steps: Step[] = spots.map(({ i, who: b, x, y }) => {
    const h = hits[i];
    const time = Math.min(...lands[b].flatMap((k) => (k === i ? [] : [Math.abs(hits[k].at - h.at)])), 9);
    const met = i === meet;
    let len = met ? 2 * inner - 0.1 : lerp(0.7, 0.9, clamp((time - 0.1) / 0.2, 0, 1));
    const best = met ? { tilt: 0, x, y: y - STEP_H / 2 - r } : leanStep(legs[b], h.at, { x, y }, { len, height: STEP_H, r, half, word: false, most: i > meet && Math.abs(x) < inner + 0.01 ? 0.3 : 0.9 });
    if (tube && !met) {
      // (As it lies round, it only matters where the ball comes off: never over the middle.)
      let tilt = best.tilt;
      const under = r + TUBE2 / 2;
      while (Math.abs(tilt) > 0.02 && sideOf(b) * (x + Math.sin(tilt) * under) < TUBE2 / 2 + 0.02) tilt *= 0.8;
      return { ...h, word: undefined, tilt, x: x + Math.sin(tilt) * under, y: y - Math.cos(tilt) * under, len: TUBE2, h: TUBE2, color: b, strong: h.p >= 0.78, who: b, round: true };
    }
    // Neither reaches over to the other side.
    const over = sideOf(b) * best.x - (Math.cos(best.tilt) * len) / 2;
    if (over < 0.02 && !met) len = Math.max(0.6, len + 2 * Math.min(0, over - 0.02));
    return { ...h, word: undefined, ...(met && { p: Math.max(h.p, 0.95) }), ...best, len, h: STEP_H, color: b, strong: !met && h.p >= 0.78, who: b };
  });

  /* The end */
  let ending: StepsLayout["ending"] = null;
  const low = Math.min(...was.map((w) => w?.y ?? 0));
  const done = was.map((w, b) => w ?? { at: start, x: sideOf(b as Who) * near, y: 0, fell: 9, met: false });
  if (sign && !hits.length) {
    // Not one sound to land on, but a name to be seen: both roll all the time, and leave when the name comes.
    for (const b of [0, 1] as const) {
      const off = glide(b, start - 0.5, endAt ?? end + 0.5, sideOf(b) * (half + 0.5), 0);
      if (endAt == null) continue;
      const out = aloneAtEnd({ from: endAt, end, off, out: sign.out, view, side: sideOf(b), beats: [] });
      legs[b].push(...out.legs);
      ending = out.ending;
    }
  } else if (withEnd && !heart.length) {
    const lastAt = hits[last].at;
    const calm = endAt - lastAt;
    const from = calm > 1.2 ? lastAt + calm : lastAt;
    const ends = ([0, 1] as const).map((b) => {
      const o = done[b];
      const soft = from > lastAt + 0.01 || from - o.at > QUIET;
      const out = aloneAtEnd({ from: soft ? from : o.at, end, off: soft ? glide(b, o.at, from, o.x, o.y, o.met && from - o.at > 0.7) : o, out: sign!.out, view, side: sideOf(b), beats: all.slice(last + 1) });
      legs[b].push(...out.legs);
      return out.ending;
    });
    // It begins with the last landing of the two.
    ending = { ...ends[ends[1].from > ends[0].from ? 1 : 0], y: Math.min(ends[0].y, ends[1].y) };
  } else if (withEnd) {
    const lastAt = hits[last].at;
    // The song ends softly: both glide first, so the heart comes only at the end.
    const calm = end - endingTime(end - start) - lastAt;
    const from = calm > 1.2 ? lastAt + calm : lastAt;
    const off = ([0, 1] as const).map((b) => (from > lastAt + 0.01 || from - done[b].at > QUIET ? { at: from, soft: true, ...glide(b, done[b].at, from, done[b].x, done[b].y, done[b].met && from - done[b].at > 0.7) } : { ...done[b], soft: false }));
    const time = end - from;
    const ready = from + Math.min(time * 0.5, 1.7);
    const wide = Math.max(...heart.map((p) => p.x));
    const cy = Math.min(...off.map((o) => o.y), low) - wide * 0.95 - 0.6;
    const seat = cy + wide * 0.04;
    const n = heart.length;
    const own = [0, 1].map((b) => steps.filter((s) => s.who === b));
    const shelf = ([0, 1] as const).map((b) => ({ x: sideOf(b) * inner, y: seat - r - 0.1, len: 2 * inner - 0.06, h: 0.2, k: 0.5 }));
    const pieces = [...heart, ...shelf].map((p, i) => {
      const b: Who = p.x > 0 ? 1 : 0;
      const list = own[b].length ? own[b] : steps;
      const s = list[Math.min(list.length - 1, Math.floor((i / (n + 2)) * list.length))];
      return { ...p, y: i < n ? p.y + cy : p.y, sx: s.x, sy: Math.min(s.y, low + (view * 0.75) / Math.min(1, zoomOf(look)) + rnd(seed, 21, i) * 1.5), slen: Math.max(p.len, s.len / 2), color: b, own: true, go: from + (ready - from) * (0.05 + 0.45 * (i < n ? i / n : 0.4)) };
    });
    const beats = all.slice(last + 1).map((h) => ({ at: h.at, p: h.p }));
    let arrive = beats.find((b) => b.at >= from + (ready - from) * 0.72)?.at ?? ready;
    if (arrive > ready + 0.9) arrive = ready;
    const after = beats.filter((b) => b.at > arrive + 0.12);
    ([0, 1] as const).forEach((b) => {
      const o = off[b];
      const x = sideOf(b) * inner;
      const add = (from: number, to: number, peak: number) => legs[b].push({ from, to, x0: x, y0: seat, x1: x, y1: seat, peak });
      legs[b].push({ from: o.at, to: arrive, x0: o.x, y0: o.y, x1: x, y1: seat, peak: Math.max(o.soft ? 0.2 : 0.5, seat - o.y + 0.9) });
      let t = arrive;
      after.forEach((k, i) => {
        // One jumps higher than the other, in turn.
        add(t, k.at, clamp((k.at - t) * (0.5 + 0.7 * k.p), 0.05, 1) * (i % 2 === b ? 1 : 0.4));
        t = k.at;
      });
      const rest = end - t - (look.loop ? 0.75 : 0);
      if (rest > 0.3) {
        const m = Math.max(1, Math.round(rest / 0.6));
        for (let i = 0; i < m; i++) add(t + (rest * i) / m, t + (rest * (i + 1)) / m, i % 2 === b ? 0.16 : 0.07);
        t += rest;
      }
      if (sign?.shape && look.loop) legs[b].push(outToTheSide(t, Math.max(end, t + 0.5), x, seat, sideOf(b), sign.out));
      else legs[b].push({ from: t, to: Math.max(end, t + 0.5), x0: x, y0: seat, x1: x, y1: look.loop ? seat - view : seat, peak: look.loop ? 0.3 : 0.1 });
    });
    ending = { from, done: ready, to: end, pieces, y: cy, view: view * 1.12, beats: [{ at: arrive, p: 0.9 }, ...after] };
  } else if (hits.length) {
    ([0, 1] as const).forEach((b) => {
      let o = done[b];
      if (end - o.at > 2.2) o = { ...o, at: end - 1, ...glide(b, o.at, end - 1, o.x, o.y, o.met) };
      legs[b].push({ from: o.at, to: Math.max(end, o.at + 1), x0: o.x, y0: o.y, x1: o.x + sideOf(b) * 0.9, y1: o.y - view, peak: 0.4 });
    });
  }

  /* The camera: the middle of both ways, without the jumps. */
  const n = Math.max(2, Math.ceil((end - start) * CAM_RATE) + 2);
  const way = new Float32Array(n);
  for (const list of legs) {
    let li = 0;
    for (let i = 0; i < n && list.length; i++) {
      const t = start + i / CAM_RATE;
      while (li + 1 < list.length && list[li].to <= t) li++;
      const l = list[li];
      const y = l.rail ? l.rail.at(l.rail.k(t)).y : lerp(l.y0, l.y1, clamp((t - l.from) / Math.max(1e-3, l.to - l.from), 0, 1));
      way[i] += Math.min(y, 1.2) / 2;
    }
  }
  const cam = soften(soften(way, 12), 9);
  for (let i = 0; i < n; i++) {
    cam[i] -= view * 0.1;
    if (ending) cam[i] = lerp(cam[i], ending.y - 0.45, smooth((start + i / CAM_RATE - ending.from) / (ending.done - ending.from)));
  }
  const bare = input.roll ? openRails(rails, [...legs[0], ...legs[1]].filter((l) => !ending || l.from < ending.from - 1e-6), r) : [];
  const layout: StepsLayout = { steps, legs: legs[0], legs2: legs[1], rails, ending, drop: hits[meet]?.at ?? null, view, r, start, end, miss: null, slabs: [], mosaic: null, cam, camX: new Float32Array(n) };
  return { layout, bare };
}
