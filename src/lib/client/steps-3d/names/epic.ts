/**
 * Names like film titles: an emblem with a trident, stone with lava in its cracks, heavy carved gold. Every layer is
 * drawn as a flat shape and made into a carved body (bake.ts). The emblem, the frame and the castle are the same for
 * every name, so they are made once; a new name only needs its letters.
 */
import * as T from "three";
import { bake, bakedMaterial, freeMaterial, hall, rgb, type Baked, type Box, type Extra, type Layer, type P3, type Paint } from "./bake";
import type { P2 } from "./kit";
import { Cells, clamp, fbm, fbmRow, hash, noise, step } from "./noise";
import { context, cutName, lights, runs, shine, Shine, writeRun, type Lights, type Run, type Spark, type TextOptions, type WallText } from "./text";
import { finish, slowly, type Work } from "./work";

export type EpicStyle = "trident" | "tridentgold" | "lava" | "frost" | "quest" | "castle";
export const EPICS: { id: EpicStyle; name: string }[] = [
  { id: "trident", name: "Trident" }, { id: "tridentgold", name: "Gold trident" }, { id: "lava", name: "Lava" }, { id: "frost", name: "Ice" }, { id: "quest", name: "Legend" }, { id: "castle", name: "Castle" },
];
/** The font each one needs: wait for it before the first name. */
export const EPIC_FONTS: Record<EpicStyle, { family: string; weight: number }> = {
  trident: { family: "Berkshire Swash", weight: 400 }, tridentgold: { family: "Berkshire Swash", weight: 400 }, lava: { family: "Anton", weight: 400 }, frost: { family: "Anton", weight: 400 }, quest: { family: "Metamorphous", weight: 400 }, castle: { family: "Cinzel", weight: 900 },
};

/* ---------- what things are made of ---------- */
/** Worn metal: bright where it is high, dark in the corners, scratched and a little hammered. */
const metal = (low: string, high: string, dirt: string, seed: number, o: { rough?: number; wear?: number; lines?: number; hammer?: number } = {}): Paint => {
  const [a, b, k] = [rgb(low), rgb(high), rgb(dirt)];
  const wear = o.wear ?? 0.7;
  const hammer = o.hammer ?? 1;
  const rough = o.rough ?? 0.3;
  const lines = o.lines ?? 0;
  return (n) => {
    const [large, fine, spots, waves] = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(lines ? n : 0)];
    return {
      row(from, to, x0, dx, y) {
        fbmRow(large, from, to, x0 * 5, dx * 5, y * 5, seed);
        fbmRow(fine, from, to, x0 * 26, dx * 26, y * 26, seed + 8, 3);
        if (wear) fbmRow(spots, from, to, x0 * 8 + 3, dx * 8, y * 8, seed + 30);
        if (lines) fbmRow(waves, from, to, x0 * 2.4, dx * 2.4, y * 2.4, seed + 50);
      },
      at(i, x, y, d, h, s) {
        const l = large[i] - 0.5;
        const f = fine[i] - 0.5;
        const worn = clamp(h * 0.75 + l * 0.9 + 0.1);
        const dark = wear ? step(0.5, 0.78, spots[i] + (1 - h) * 0.16) * wear : 0;
        // The first is dirt in general, the second what is cut in.
        let t = clamp(dark + (1 - step(0.004, 0.03, d)) * 0.35);
        s.up = (f * 0.011 + l * 0.03) * hammer;
        if (lines) {
          // Fine engraved waves.
          const cut = step(0.55, 0.95, Math.sin((x * 3 + waves[i] * 9 + y * 2) * lines)) * step(0.045, 0.07, d);
          s.up -= cut * 0.011;
          t = 1 - (1 - t) * (1 - cut * 0.55);
        }
        s.r = (a[0] + (b[0] - a[0]) * worn) * (1 - t) + k[0] * t;
        s.g = (a[1] + (b[1] - a[1]) * worn) * (1 - t) + k[1] * t;
        s.b = (a[2] + (b[2] - a[2]) * worn) * (1 - t) + k[2] * t;
        s.metal = 1 - dark * 0.45;
        s.rough = clamp(rough + f * 0.25 + dark * 0.3 - (noise(x * 9 + y * 60, y * 7 - x * 50, seed + 70) > 0.93 ? 0.12 : 0), 0.08, 1);
      },
    };
  };
};

/** Stone with something burning in its cracks. */
const stone = (low: string, high: string, hot: string, core: string, seed: number, o: { heat?: number; rough?: number; size?: number } = {}): Paint => {
  const [a, b, hue, white] = [rgb(low), rgb(high), rgb(hot), rgb(core)];
  const k = o.size ?? 3.1;
  const heat = o.heat ?? 1;
  const big = new Cells(seed, -3.2 * k, -3.2 * k, 3.2 * k, 3.2 * k);
  const small = new Cells(seed + 40, -3.3 * k * 2.7, -3.3 * k * 2.7, 3.3 * k * 2.7, 3.3 * k * 2.7);
  return (n) => {
    const [wx, wy, grain, warm, here] = [0, 1, 2, 3, 4].map(() => new Float32Array(n));
    return {
      row(from, to, x0, dx, y) {
        fbmRow(wx, from, to, x0 * 3, dx * 3, y * 3, seed + 1);
        fbmRow(wy, from, to, x0 * 3, dx * 3, y * 3, seed + 2);
        fbmRow(grain, from, to, x0 * 9, dx * 9, y * 9, seed + 60, 5);
        if (heat) fbmRow(warm, from, to, x0 * 1.5, dx * 1.5, y * 1.5, seed + 90);
        fbmRow(here, from, to, x0 * 2, dx * 2, y * 2, seed + 33);
      },
      at(i, x, y, _, h, s) {
        const [u, v] = [(wx[i] - 0.5) * 0.55, (wy[i] - 0.5) * 0.55];
        big.find((x + u) * k, (y + v) * k);
        const gap = big.gap;
        const id = big.id - 0.5;
        const some = step(0.5, 0.75, here[i]);
        if (some) small.find((x + u * 1.4) * k * 2.7, (y + v * 1.4) * k * 2.7);
        const t = clamp(grain[i] * 1.3 - 0.25 + id * 0.25 + h * 0.2);
        const crack = 1 - step(0, 0.085, gap);
        const fine = some && (1 - step(0, 0.05, small.gap)) * 0.4 * some;
        s.up = (grain[i] - 0.5) * 0.085 - crack * 0.035 - fine * 0.014 + id * 0.02;
        const dark = clamp(crack * 0.9 + fine * 0.5);
        s.r = (a[0] + (b[0] - a[0]) * t) * (1 - dark) + 0.004 * dark;
        s.g = (a[1] + (b[1] - a[1]) * t) * (1 - dark) + 0.003 * dark;
        s.b = (a[2] + (b[2] - a[2]) * t) * (1 - dark) + 0.003 * dark;
        s.rough = o.rough ?? 0.82;
        if (!heat) return;
        // More heat near the ground, and only here and there.
        const live = step(0.3, 0.62, warm[i] + 0.18 - y * 0.22) * heat;
        const fire = live * Math.max(crack, fine * step(0.2, 0.9, live));
        const around = live * (1 - step(0.02, 0.3, gap)) * 0.1;
        const inner = (1 - step(0, 0.03, gap)) * live;
        s.er = (hue[0] + (white[0] - hue[0]) * inner) * fire + hue[0] * around;
        s.eg = (hue[1] + (white[1] - hue[1]) * inner) * fire + hue[1] * around;
        s.eb = (hue[2] + (white[2] - hue[2]) * inner) * fire + hue[2] * around;
      },
    };
  };
};

/** It gives a little of its own colour as light, so it is read on dark ground too. */
const shining = (a: Paint): Paint => (n) => {
  const p = a(n);
  return {
    row(...r) { p.row?.(...r); },
    at(i, x, y, d, h, s) { p.at(i, x, y, d, h, s); [s.er, s.eg, s.eb] = [s.r, s.g, s.b]; s.metal *= 0.62; },
  };
};
/** The first where `second` is not true. */
const either = (a: Paint, b: Paint, second: (x: number, y: number, d: number) => boolean): Paint => (n) => {
  const [p, q] = [a(n), b(n)];
  return {
    row(...r) { p.row?.(...r); q.row?.(...r); },
    at(i, x, y, d, h, s) { (second(x, y, d) ? q : p).at(i, x, y, d, h, s); },
  };
};
const mixed = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Carved to a ridge in the middle, like cut with a chisel. */
const ridge = (slope: number, cap = 9) => (d: number) => Math.min(d, cap) * slope;
const round = (r: number, k = 1) => (d: number) => { const t = clamp(d / r); return Math.sqrt(Math.max(0, 1 - (1 - t) ** 2)) * r * k; };
/** A raised edge, then a step down, then carved. */
const rimmed = (rim: number, k: number) => {
  const [edge, inner] = [round(rim / 2, 0.9), ridge(k)];
  return (d: number) => (d < rim ? edge(Math.min(d, rim - d)) + 0.012 : inner(d - rim));
};

/* ---------- shapes (x to the right, y DOWN, in units) ---------- */
type C2 = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const dot = (c: C2, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
const poly = (c: C2, q: P2[]) => { c.beginPath(); q.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y)); c.closePath(); c.fill(); };
const both = (c: C2, f: () => void) => { for (const k of [1, -1]) { c.save(); c.scale(k, 1); f(); c.restore(); } };
/** A line that gets thinner: a swash or a scroll. */
const swash = (c: C2, q: P2[], from: number, to: number, n = 60) => {
  const pt = (t: number): P2 => { let a = q; while (a.length > 1) a = a.slice(1).map((p, i): P2 => [a[i][0] + (p[0] - a[i][0]) * t, a[i][1] + (p[1] - a[i][1]) * t]); return a[0]; };
  for (let i = 0; i <= n; i++) { const t = i / n; const [x, y] = pt(t); const r = from + (to - from) * t; dot(c, x, y, Math.max(0.0085, r * (0.75 + 0.5 * Math.sin(Math.PI * t)))); }
};
const scroll = (c: C2, x: number, y: number, r: number, turns: number, from: number, width: number, dir = 1) => {
  for (let i = 0; i <= 140; i++) { const t = i / 140; const w = from + dir * t * turns * TAU; const q = r * (1 - t) ** 0.8; dot(c, x + Math.cos(w) * q, y + Math.sin(w) * q, width * (1 - t * 0.55)); }
  dot(c, x, y, width * 1.25);
};

/* ---------- the name ---------- */
interface Written {
  rows: number;
  size: number;
  /** 1 for large letters; less for small ones, which need finer edges. */
  fine: number;
  /** All that is drawn of it. */
  box: Box;
  /** Where its emoji are. */
  pictures: Box[];
  draw(c: C2, grow: number): void;
}
/** The name in a room around (0, y): as large as it can be there, in one line or two, never over the edge. `gain`: two lines when they make it so much larger. */
function written(text: string, style: EpicStyle, width: number, height: number, y: number, lead: number, space: number, large = 0.8, gain = 1.25): Written {
  const { family, weight } = EPIC_FONTS[style];
  const m = context(8, 8);
  interface Piece { r: Run; x: number; w: number; left: number; right: number; up: number; down: number }
  const line = (s: string): { q: Piece[]; w: number } => {
    let x = 0;
    const q = runs(s, family, weight).map((r): Piece => {
      m.font = r.font.replace("#", "100px");
      const b = m.measureText(r.s);
      const w = b.width / 100 + (r.kind === "own" ? space * r.s.length : 0);
      const p = { r, x, w, left: x - b.actualBoundingBoxLeft / 100, right: x + w + Math.max(0, b.actualBoundingBoxRight - b.width) / 100, up: b.actualBoundingBoxAscent / 100, down: b.actualBoundingBoxDescent / 100 };
      x += w;
      return p;
    });
    return { q, w: x };
  };
  const fit = (rows: { w: number }[]) => Math.min(width / Math.max(...rows.map((r) => r.w || 1)), height / (1 + (rows.length - 1) * lead));
  const one = [line(text)];
  const cut = cutName(text)?.map(line);
  const rows = cut && fit(cut) > fit(one) * gain ? cut : one;
  let size = fit(rows);
  // Two small lines stand a little further apart.
  if (rows.length > 1) lead = Math.max(lead, Math.min(1.22, height / size - 1));
  const base = (i: number) => (i - (rows.length - 1) / 2) * lead + 0.35;
  const all = rows.flatMap((r, i) => r.q.map((p) => { const x = space / 2 - r.w / 2; return { p, x: x + p.x, y: base(i), left: x + p.left, right: x + p.right, top: base(i) - p.up, low: base(i) + p.down }; }));
  // Signs above and below the line (Hindi, Telugu) and long ends need room too.
  const side = Math.max(0.01, ...all.map((p) => Math.max(-p.left, p.right)));
  const [top, low] = [Math.min(0, ...all.map((p) => p.top)), Math.max(0, ...all.map((p) => p.low))];
  size = Math.min(size, (width * 0.53) / side, (height * 1.28) / (low - top || 1));
  const at = y + Math.max(0, -0.62 * height - top * size) + Math.min(0, 0.66 * height - low * size);
  return {
    rows: rows.length,
    size,
    fine: clamp(size / large, 0.5, 1),
    box: [-side * size, at + top * size, side * size, at + low * size],
    pictures: all.filter((p) => p.p.r.kind === "emoji").map((p): Box => [p.left * size - 0.02, at + p.top * size - 0.02, p.right * size + 0.02, at + p.low * size + 0.02]),
    draw(c, grow) {
      c.save();
      c.translate(0, at);
      c.scale(size / 100, size / 100);
      c.textAlign = "left";
      c.textBaseline = "alphabetic";
      for (const p of all) {
        c.letterSpacing = p.p.r.kind === "own" ? `${space * 100}px` : "0px";
        writeRun(c, p.p.r, p.x * 100, p.y * 100, 100, (grow * 100) / size);
      }
      c.restore();
    },
  };
}
/** Points for each unit of the upper letters. */
const sharp = (t: Written) => 165 / Math.sqrt(t.fine);
const wider = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];

/* ---------- light around it ---------- */
const sparks = (n: number, w: number, h: number, colors: string[], power: number, seed: number, rise = 0.5): Spark[] =>
  Array.from({ length: n }, (_, i) => {
    const c = rgb(colors[i % colors.length]);
    const k = (0.5 + hash(i, 5, seed)) * power;
    return { x: (hash(i, 1, seed) - 0.5) * w, y: (hash(i, 2, seed) ** (1 + rise) - 0.5) * h, z: 0.15 + hash(i, 3, seed) * 0.9, r: 0.012 + 0.04 * hash(i, 4, seed) ** 4, c: [c[0] * k, c[1] * k, c[2] * k] };
  });

/* ---------- what is the same for every name ---------- */
interface Fixed { body: Baked; lights: Lights; used: number }
/** The last two stay in normal memory; the graphics memory only holds what is shown. A "~" marks the quick first version. */
const KEPT = new Map<string, Fixed>();
/** Begun, and perhaps left when another name was typed: the next name goes on with it. */
const BEGUN = new Map<string, Work<Fixed>>();
/** So much less sharp the quick first version is: it takes a fifth of the work. */
const QUICK = 0.45;
const less = (layers: Layer[], quick?: boolean) => (quick ? layers.map((l) => ({ ...l, px: l.px * QUICK })) : layers);

const TRIDENT = { w: 4.6, h: 4.9 };
const LOOKS = {
  trident: { a: "#1b55c4", b: "#9fd0ff", dirt: "#050b1e", rim: ["#c3cede", "#ffffff"], left: "#2f8dff", right: "#ffae3d", disc: "#0a1122", swirl: ["#2b7bff", "#ffa12e"], ring: ["#1f56b8", "#a8d2ff"], under: "#1c3462", name: ["#5b9df5", "#f2f9ff"] },
  tridentgold: { a: "#8a5418", b: "#ffd88a", dirt: "#1d0d04", rim: ["#a8642a", "#ffe9b8"], left: "#ff7a1f", right: "#ffc04d", disc: "#1a0d08", swirl: ["#ff6a12", "#ffb13b"], ring: ["#8a5418", "#ffd88a"], under: "#3a1f0c", name: ["#d08a34", "#fff0c4"] },
};

function* emblem(style: "trident" | "tridentgold", quick: boolean): Work<Fixed> {
  const pal = LOOKS[style];
  const disc = rgb(pal.disc);
  const light = mixed(disc, [0, 0, 0], -1.6);
  const [sl, sr] = pal.swirl.map(rgb);
  const plate: Paint = (n) => {
    const cloud = new Float32Array(n);
    return {
      row: (from, to, x0, dx, y) => fbmRow(cloud, from, to, x0 * 3, dx * 3, y * 3, 11, 5),
      at(i, x, y, _d, _h, s) {
        [s.r, s.g, s.b] = mixed(disc, light, cloud[i]);
        s.rough = 0.55;
        s.metal = 0.5;
        s.up = (cloud[i] - 0.5) * 0.06;
        // Smoke of light that turns along the ring.
        const r = Math.hypot(x, y + 0.05);
        if (r <= 1) return;
        const v = Math.atan2(y + 0.05, x) - r * 1.3;
        const k = step(1, 2, r) * step(0.42, 0.78, fbm(Math.cos(v) * 1.5 + 4, Math.sin(v) * 1.5 + r * 1.9 + 4, 21, 5)) * 0.75;
        if (!k) return;
        const c = mixed(sl, sr, step(-0.9, 0.9, x + y * 0.25));
        [s.er, s.eg, s.eb] = [c[0] * k, c[1] * k, c[2] * k];
      },
    };
  };
  const ash = rgb("#e9e6df");
  const ashes: Paint = (n) => {
    const [long, gaps] = [new Float32Array(n), new Float32Array(n)];
    return {
      row(from, to, x0, dx, y) { fbmRow(long, from, to, x0 * 3, dx * 3, y * 42, 31); fbmRow(gaps, from, to, x0 * 7, dx * 7, y * 30, 35, 3); },
      at(i, _x, _y, _d, _h, s) {
        const v = (0.2 + long[i] * 0.42) * (0.55 + 0.45 * step(0.25, 0.5, gaps[i]));
        [s.r, s.g, s.b] = [ash[0] * v, ash[1] * v, ash[2] * v];
        s.rough = 0.9;
        s.up = (long[i] - 0.5) * 0.02;
        [s.er, s.eg, s.eb] = [0.03 * v, 0.03 * v, 0.034 * v];
      },
    };
  };
  const layers: Layer[] = [
    { ...TRIDENT, box: [-2.02, -1.97, 2.02, 2.07], z: 0.03, thick: 0.07, px: 100, rise: () => 0.02, top: 0.02, side: "#333333", paint: plate, glow: 0.9, draw: (c) => dot(c, 0, 0.05, 2.02) },
    {
      ...TRIDENT, box: [-2.07, -2.02, 2.07, 2.12], z: 0.1, thick: 0.1, px: 150, rise: round(0.05), top: 0.05, side: "#888888",
      paint: either(metal(pal.ring[0], pal.ring[1], "#04060f", 7), metal("#8f5a1c", "#ffdd98", "#160a03", 7), (x, y) => step(-1.1, 1.1, x + y * 0.3 + (fbm(x * 6, y * 6, 5) - 0.5) * 0.5) > 0.5),
      draw: (c) => { for (const [w, r] of [[0.1, 2.02], [0.032, 1.88]]) { c.lineWidth = w; c.beginPath(); c.arc(0, 0.05, r, 0, TAU); c.stroke(); } },
    },
    {
      // Three lines of ash.
      ...TRIDENT, box: [-1.14, -1.27, 1.13, -0.48], z: 0.12, thick: 0.05, rough: 0.02, px: 130, rise: (d) => Math.min(d, 0.03) * 0.5, top: 0.015, side: "#aaaaaa", paint: ashes, glow: 1,
      draw: (c) => { for (const [y, w] of [[-1.13, 0.92], [-0.86, 1.06], [-0.59, 0.96]]) { c.beginPath(); c.moveTo(-w, y - 0.085); c.quadraticCurveTo(0, y - 0.13, w, y - 0.095); c.lineTo(w + 0.06, y + 0.02); c.lineTo(w - 0.05, y + 0.085); c.quadraticCurveTo(0, y + 0.06, -w + 0.04, y + 0.095); c.lineTo(-w - 0.07, y + 0.01); c.closePath(); c.fill(); } },
    },
    {
      // The trident.
      ...TRIDENT, box: [-0.87, -2.37, 0.87, 2.29], z: 0.17, thick: 0.13, px: 165, rise: rimmed(0.018, 1.15), top: 0.09, side: "#777777", paint: metal(pal.a, pal.b, pal.dirt, 13, { rough: 0.22, wear: 0.45 }),
      draw: (c) => {
        // Shaft, with rings.
        c.fillRect(-0.055, -1.55, 0.11, 3.45);
        for (const y of [-0.36, -0.28, 1.28, 1.36]) { c.beginPath(); c.ellipse(0, y, 0.115, 0.035, 0, 0, TAU); c.fill(); }
        // The middle blade.
        c.beginPath(); c.moveTo(0, -2.36); c.bezierCurveTo(0.05, -2.14, 0.19, -1.98, 0.155, -1.76); c.bezierCurveTo(0.13, -1.62, 0.07, -1.56, 0.06, -1.42); c.lineTo(-0.06, -1.42); c.bezierCurveTo(-0.07, -1.56, -0.13, -1.62, -0.155, -1.76); c.bezierCurveTo(-0.19, -1.98, -0.05, -2.14, 0, -2.36); c.fill();
        both(c, () => {
          // The side blades: out, up, and a tip that turns outwards.
          c.beginPath(); c.moveTo(0, -1.33); c.bezierCurveTo(0.2, -1.2, 0.48, -1.2, 0.57, -1.5); c.bezierCurveTo(0.63, -1.72, 0.52, -1.86, 0.66, -2.16); c.bezierCurveTo(0.72, -1.94, 0.85, -1.84, 0.79, -1.56); c.bezierCurveTo(0.71, -1.14, 0.33, -0.98, 0, -1.12); c.closePath(); c.fill();
          c.beginPath(); c.moveTo(0.57, -1.56); c.bezierCurveTo(0.47, -1.6, 0.42, -1.66, 0.38, -1.77); c.bezierCurveTo(0.5, -1.74, 0.56, -1.73, 0.62, -1.68); c.fill();
          swash(c, [[0.05, -1.05], [0.22, -1.02], [0.3, -0.92], [0.2, -0.86]], 0.03, 0.014);
        });
        // Its foot.
        poly(c, [[0, 2.28], [0.12, 1.93], [0, 1.78], [-0.12, 1.93]]);
      },
    },
    // The setting of the red stone.
    { w: 1, h: 1.2, box: [-0.17, -0.25, 0.17, 0.25], up: 0.82, z: 0.3, thick: 0.05, px: 200, rise: round(0.05), top: 0.05, side: "#999999", paint: metal("#a8702a", "#ffe2a0", "#2a1404", 17, { rough: 0.2 }), draw: (c) => { c.beginPath(); c.ellipse(0, 0, 0.17, 0.25, 0, 0, TAU); c.fill(); } },
  ];
  // (Half a ball: its back is in the setting.)
  const gem: Extra = { shape: new T.SphereGeometry(1, 24, 9, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2).applyMatrix4(new T.Matrix4().makeScale(0.125, 0.2, 0.1)).translate(0, 0.82, 0.35), color: "#8a0410", rough: 0.04, metal: 0.55, light: "#ff1408", glow: 0.13 };
  const body = yield* bake(less(layers, quick), [gem], 0.5);
  const arc = (from: number, to: number): P2[] => { const q = (r: number) => Array.from({ length: 40 }, (_, i): P2 => { const w = from + ((to - from) * (r ? 39 - i : i)) / 39; return [Math.cos(w) * 2.02, Math.sin(w) * 2.02 - 0.05]; }); return [...q(0), ...q(1)]; };
  const ways = [{ q: arc(1.75, 4.5), c: pal.left }, { q: arc(-1.4, 1.4), c: pal.right }];
  const far = yield* shine(ways, 4.1, 4.1, 1, 0.14, 0.42, quick ? 140 : 320);
  yield;
  const close = yield* shine(ways, 4.1, 4.1, 0.3, 0.04, 0.07, quick ? 200 : 320);
  yield;
  return { body, lights: lights([{ s: far, z: 0.012, power: 0.85 }, { s: close, z: 0.215, power: 0.5 }], sparks(70, 4.9, 4.9, [pal.left, pal.right, "#ffffff"], 1, 5, 0)), used: 0 };
}

const QUEST = { w: 5, h: 4 };
function* frame(quick: boolean): Work<Fixed> {
  const [rx, ry] = [2.0, 1.28];
  const layers: Layer[] = [
    {
      // Broken stone.
      ...QUEST, box: [-2.3, -1.43, 2.3, 1.43], z: 0.03, thick: 0.2, rough: 0.05, seed: 12, px: 140, rise: (d) => Math.min(d, 0.09) * 0.9, top: 0.08, side: "#5a5147", paint: stone("#15130f", "#6b6152", "#000000", "#000000", 61, { heat: 0, size: 3.4 }),
      draw: (c) => { c.lineWidth = 0.3; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.stroke(); both(c, () => { poly(c, [[1.62, -0.98], [2.3, -1.2], [1.95, -0.62]]); poly(c, [[1.62, 0.98], [2.3, 1.2], [1.95, 0.62]]); }); },
    },
    {
      // Golden bands.
      ...QUEST, box: [-2.42, -1.95, 2.42, 1.95], z: 0.17, thick: 0.13, px: 140, rise: ridge(1.0, 0.08), top: 0.08, side: "#8a7a5a", paint: metal("#8f5b1a", "#ffe09a", "#1c0f05", 71, { rough: 0.25 }),
      draw: (c) => {
        // Spikes above and below.
        for (const k of [-1, 1]) { c.save(); c.scale(1, k); poly(c, [[0, 1.95], [0.1, 1.55], [0.3, 1.47], [0.13, 1.36], [0.1, 1.12], [-0.1, 1.12], [-0.13, 1.36], [-0.3, 1.47], [-0.1, 1.55]]); c.restore(); }
        both(c, () => {
          for (const k of [-1, 1]) { swash(c, [[0.2, k * 1.3], [0.5, k * 1.52], [0.85, k * 1.35], [1.05, k * 1.02]], 0.045, 0.014); scroll(c, 0.62, k * 1.2, 0.13, 1.2, k * -1.2, 0.024, k); }
          for (const w of [0.62, -0.62]) { c.save(); c.translate(rx * Math.cos(w), ry * Math.sin(w)); c.rotate(Math.atan2(ry * Math.cos(w), -rx * Math.sin(w))); c.fillRect(-0.075, -0.21, 0.15, 0.42); c.restore(); }
          poly(c, [[2.42, 0], [2.12, -0.13], [1.98, 0], [2.12, 0.13]]);
        });
      },
    },
  ];
  const body = yield* bake(less(layers, quick));
  const back = yield* shine([{ q: [[-1.6, 0.5], [1.6, 0.5], [1.6, -0.5], [-1.6, -0.5]], c: "#ffb45a" }], 4, 2.6, 1, 0.3, 0.7, quick ? 140 : 320);
  return { body, lights: lights([{ s: back, z: 0.012, power: 0.3 }], sparks(50, 5, 4.2, ["#ffcf7a", "#ffe9bd"], 0.9, 25, 0.2)), used: 0 };
}

const CASTLE = { w: 4.9, h: 4.9 };
/** Where it stands, how wide and high it is, and whether it has a roof. */
const TOWERS: [number, number, number, number][] = [[-1.72, 0.2, 0.62, 0], [-1.38, 0.26, 0.92, 1], [-1.02, 0.18, 0.7, 0], [-0.7, 0.3, 1.18, 1], [-0.34, 0.2, 0.95, 0], [0, 0.36, 1.5, 1], [0.38, 0.2, 1.05, 1], [0.74, 0.28, 1.25, 1], [1.08, 0.18, 0.72, 0], [1.4, 0.26, 0.98, 1], [1.74, 0.2, 0.6, 0]];
function* castle(quick: boolean): Work<Fixed> {
  const win = rgb("#ffb347");
  const windows = TOWERS.flatMap(([x, w, h], i) => (w < 0.19 ? [] : [0, 1, 2].filter((k) => hash(i, k, 7) >= 0.25).map((k): P2 => [x, 0.3 + h * 0.78 - 0.16 - k * 0.23])));
  const walls: Paint = (n) => {
    const grain = new Float32Array(n);
    let brick = 0;
    let here: P2[] = [];
    return {
      row(from, to, x0, dx, y) {
        fbmRow(grain, from, to, x0 * 9, dx * 9, y * 14, 81);
        brick = Math.abs((((y * 15) % 1) + 1) % 1 - 0.5) > 0.44 ? 0.006 : 0;
        here = windows.filter((q) => y - q[1] > -0.055 && y - q[1] < 0.056);
      },
      at(i, x, y, _d, _h, s) {
        const v = 0.012 + grain[i] * 0.035;
        [s.r, s.g, s.b] = [v * 0.9, v, v * 1.35];
        s.rough = 0.62;
        s.metal = 0.35;
        s.up = (grain[i] - 0.5) * 0.03 - brick;
        for (const [a, b] of here) { const dx = Math.abs(x - a); if (dx < 0.026 && y - b < 0.03 + Math.sqrt(0.026 ** 2 - dx * dx)) [s.er, s.eg, s.eb] = win; }
      },
    };
  };
  const layers: Layer[] = [{
    ...CASTLE, box: [-1.95, -2.22, 1.95, 0.53], z: 0.03, thick: 0.13, px: 170, rise: (d) => Math.min(d, 0.03) * 0.8, top: 0.024, side: "#444444", paint: walls, glow: 1.2,
    draw: (c) => {
      c.fillRect(-1.95, -0.42, 3.9, 0.95);
      for (const [x, w, h, roof] of TOWERS) {
        const y = -0.3 - h * 0.78;
        c.fillRect(x - w / 2, y, w, h + 0.3);
        if (roof) { poly(c, [[x - w * 0.66, y + 0.01], [x, y - w * 1.75], [x + w * 0.66, y + 0.01]]); c.fillRect(x - 0.012, y - w * 1.75 - 0.12, 0.024, 0.16); poly(c, [[x, y - w * 1.75 - 0.12], [x + 0.1, y - w * 1.75 - 0.085], [x, y - w * 1.75 - 0.05]]); }
        else for (let i = 0; i < 3; i++) c.fillRect(x - w / 2 - 0.015 + (i * (w + 0.03)) / 2.6, y - 0.05, (w + 0.03) / 4.4, 0.07);
      }
    },
  }];
  const body = yield* bake(less(layers, quick));
  const back = yield* shine([{ q: [[-1.4, 1.1], [1.4, 1.1], [1.6, 0.1], [-1.6, 0.1]], c: "#8fb4ff" }], 4, 2.6, 1, 0.3, 0.6, quick ? 140 : 320);
  return { body, lights: lights([{ s: back, z: 0.012, power: 0.32 }], sparks(36, 4.9, 4.4, ["#ffcf7a", "#cfe0ff"], 0.7, 35, 0)), used: 0 };
}

/** Is there much to do that a quick first version would spare the user to wait for? */
export const epicSlow = (style: EpicStyle) => style !== "lava" && style !== "frost" && !KEPT.has(style);
function* fixed(style: EpicStyle, quick = false): Work<Fixed | null> {
  if (style === "lava" || style === "frost") return null;
  const key = quick ? `${style}~` : style;
  while (!KEPT.has(key)) {
    const work = BEGUN.get(key) ?? (style === "quest" ? frame(quick) : style === "castle" ? castle(quick) : emblem(style, quick));
    BEGUN.set(key, work);
    let made: Fixed | undefined;
    try {
      made = (yield* work) as Fixed | undefined;
    } catch (e) {
      BEGUN.delete(key);
      throw e;
    }
    // (Nothing comes back when another name was quicker with the same work.)
    if (made) KEPT.set(key, made);
    BEGUN.delete(key);
  }
  const f = KEPT.get(key)!;
  // The last used is the last in the list.
  KEPT.delete(key);
  if (!quick) KEPT.delete(`${style}~`);
  KEPT.set(key, f);
  for (const [k, x] of KEPT) if (KEPT.size > 2 && !x.used && x !== f) KEPT.delete(k);
  return f;
}

/** What doesn't need the name (emblem, frame, castle), made while the user still types it. */
export function* epicEarly(style: EpicStyle): Work<null> {
  if (epicSlow(style)) yield* fixed(style, true);
  yield* fixed(style);
  return null;
}

/* ---------- the whole title ---------- */
export interface EpicText extends WallText {
  /** What its faces measure (for tests). */
  faces: Baked["faces"];
}
export const epic = (text: string, style: EpicStyle, o: TextOptions = {}): EpicText => finish(epicWork(text, style, o));
/** The same, in pieces of about `ms` milliseconds. */
export const epicSlowly = (text: string, style: EpicStyle, o: TextOptions = {}, ms?: number, stop?: AbortSignal): Promise<EpicText> => slowly(epicWork(text, style, o), ms, stop);

export function* epicWork(text: string, style: EpicStyle, o: TextOptions = {}): Work<EpicText> {
  const name = text.trim();
  const same = yield* fixed(style, o.quick);
  const layers: Layer[] = [];
  let [W, H] = [4.4, 4.4];
  let around: ((b: Baked) => Work<Lights>) | null = null;

  if (style === "trident" || style === "tridentgold") {
    const pal = LOOKS[style];
    ({ w: W, h: H } = TRIDENT);
    const t = written(name, style, 3.85, 1.9, 0.5, 0.95, 0.01, 0.8, 1.08);
    const at = { w: W, h: H };
    if (name) layers.push(
      { ...at, box: wider(t.box, 0.08), z: 0.3, thick: 0.1, px: 120, draw: (c) => t.draw(c, 0.075 * t.fine), rise: round(0.05, 0.7), top: 0.04, paint: metal("#0a0f1d", pal.under, "#020308", 23, { rough: 0.4 }), side: "#555555" },
      {
        ...at, box: wider(t.box, 0.03), z: 0.4, thick: 0.13, px: sharp(t), draw: (c) => t.draw(c, 0.018), rise: rimmed(0.044 * t.fine, 1.3), top: 0.16, side: "#aaaaaa", pictures: t.pictures,
        glow: 0.55, paint: either(shining(metal(pal.name[0], pal.name[1], pal.a, 31, { rough: 0.3, wear: 0.2, lines: 2.6 })), metal(pal.rim[0], pal.rim[1], pal.dirt, 29, { rough: 0.2, wear: 0, hammer: 0.3 }), (_x, _y, d) => d <= 0.046 * t.fine),
      },
    );
    // A swash under it.
    const low = t.rows > 1 ? t.box[3] + 0.16 : 0.42 + 0.62 * t.size + 0.14;
    layers.push({
      ...at, box: [-1.9, low - 0.22, 1.9, low + 0.38], z: 0.32, thick: 0.09, px: 150, rise: ridge(1.1), top: 0.05, paint: metal(pal.a, pal.b, pal.dirt, 37, { rough: 0.22 }), side: "#888888",
      // (Lower down the ring is narrower.)
      draw: (c) => both(c, () => { if (t.rows > 1) c.scale(0.66, 1); swash(c, [[0.14, low + 0.05], [0.7, low - 0.12], [1.1, low + 0.3], [1.82, low - 0.1]], 0.05, 0.012); swash(c, [[0.2, low + 0.12], [0.6, low + 0.3], [0.9, low + 0.34], [1.15, low + 0.16]], 0.032, 0.01); scroll(c, 0.33, low - 0.1, 0.09, 1.1, 2, 0.02); }),
    });
  } else if (style === "lava" || style === "frost") {
    const ice = style === "frost";
    const t = written(name.toUpperCase(), style, 4.4, 2.1, 0, 1.2, 0.075, 1.3);
    [W, H] = [4.7, t.size * (1 + (t.rows - 1) * 1.2) + 0.9];
    // (Small letters in lighter stone, or they get lost in the glow.)
    const small = (a: string, b: string) => `#${new T.Color(a).lerp(new T.Color(b), 1 - t.fine).getHexString()}`;
    const body = ice ? stone("#0f3a66", "#8accf0", "#1f9dff", "#e6faff", 51, { heat: 1, rough: 0.13, size: 1.9 / t.fine }) : stone(small("#141215", "#4a4246"), small("#5d5558", "#b3a8a6"), "#ff3c05", "#ffd060", 41, { size: 2.15 / t.fine, heat: 1 });
    if (name) {
      layers.push({ w: W, h: H, box: wider(t.box, 0.03), z: 0.04, thick: 0.25 * Math.max(0.6, t.fine), plain: true, rough: 0.018 * t.fine, draw: (c) => t.draw(c, 0.012 * clamp((t.fine - 0.6) * 2.5)), rise: (d) => Math.min(d, 0.07) * 1.1, top: 0.077, paint: body, side: ice ? "#3f7fae" : "#1d1517", px: 155 / Math.sqrt(t.fine), seed: 9, glow: ice ? 1 : 1.9, pictures: t.pictures });
      const c = ice ? "#2f9dff" : "#ff5a12";
      around = function* (b) {
        const s = yield* shine(b.ways.map((q) => ({ q: q.map(([x, y]): P2 => [x, y - 0.1]), c })), W - 0.5, H - 0.5, 1.1, 0.1, 0.45);
        return lights([{ s, z: 0.012, power: ice ? 0.5 : 0.75 }], sparks(ice ? 60 : 110, 5, H + 1.2, ice ? ["#bfe8ff", "#ffffff"] : ["#ff6a1a", "#ffae3d", "#ff3b0a"], 1.3, 15, 0.7));
      };
    }
  } else if (style === "quest") {
    ({ w: W, h: H } = QUEST);
    const t = written(name, style, 3.85, 1.35, 0, 1.0, 0.01);
    const at = { w: W, h: H };
    if (name) layers.push(
      { ...at, box: wider(t.box, 0.11), z: 0.26, thick: 0.12, px: 120, rough: 0.008, draw: (c) => t.draw(c, 0.1 * t.fine), rise: (d) => Math.min(d, 0.05) * 0.8, top: 0.04, paint: metal("#171009", "#4b3319", "#050302", 73, { rough: 0.5 }), side: "#555555" },
      { ...at, box: wider(t.box, 0.04), z: 0.38, thick: 0.15, px: sharp(t), rough: 0.005 * t.fine, draw: (c) => t.draw(c, 0.032 * t.fine), rise: ridge(1.25), top: 0.12, paint: metal("#a2681f", "#ffe3a2", "#2a1606", 77, { rough: 0.24, wear: 0.6, hammer: 1.2 }), side: "#a58a5a", pictures: t.pictures },
    );
  } else {
    ({ w: W, h: H } = CASTLE);
    const t = written(name, style, 4.2, 1.25, 0.3, 1.05, 0.005);
    const gold = (seed: number) => metal("#9a6220", "#ffe2a4", "#241206", seed, { rough: 0.22, wear: 0.5 });
    const low = 0.3 + (t.rows > 1 ? 1.0 : 0.5) * t.size;
    const at = { w: W, h: H };
    layers.push({
      ...at, box: [-2.37, Math.min(-0.57, low - 0.38), 2.37, Math.max(0.55, low + 0.53)], z: 0.18, thick: 0.1, px: 150, rise: ridge(1.1, 0.06), top: 0.06, paint: gold(83), side: "#8a7a5a",
      draw: (c) => both(c, () => { swash(c, [[0, low + 0.16], [0.7, low + 0.02], [1.2, low + 0.34], [2.0, low + 0.02]], 0.045, 0.014); scroll(c, 1.98, low - 0.15, 0.19, 1.3, 1.5, 0.03, -1); scroll(c, 0.42, low + 0.3, 0.13, 1.2, -1.4, 0.022); swash(c, [[2.02, 0.5], [2.34, 0.2], [2.3, -0.3], [2.02, -0.52]], 0.032, 0.012); poly(c, [[0, low + 0.52], [0.09, low + 0.26], [0, low + 0.08]]); }),
    });
    if (name) layers.push(
      { ...at, box: wider(t.box, 0.08), z: 0.24, thick: 0.12, px: 120, draw: (c) => t.draw(c, 0.075 * t.fine), rise: round(0.05, 0.7), top: 0.04, paint: metal("#0b0c12", "#3b3d4b", "#030305", 85, { rough: 0.38 }), side: "#555555" },
      { ...at, box: wider(t.box, 0.03), z: 0.36, thick: 0.15, px: sharp(t), draw: (c) => t.draw(c, 0.014), rise: ridge(1.3), top: 0.14, paint: gold(87), side: "#a58a5a", pictures: t.pictures },
    );
  }

  yield;
  const own = layers.length ? yield* bake(less(layers, o.quick)) : null;
  const ownLights = own && around ? yield* around(own) : null;
  yield* hall();

  const root = new T.Group();
  const bodies: { m: T.MeshStandardMaterial; glow: number }[] = [];
  for (const b of [same?.body, own]) {
    if (!b) continue;
    const m = bakedMaterial(b);
    const mesh = new T.Mesh(b.body, m);
    mesh.castShadow = mesh.receiveShadow = true;
    bodies.push({ m, glow: b.glow });
    root.add(mesh);
  }
  const shown = ownLights ?? same?.lights;
  const glow = shown ? new Shine(shown) : null;
  if (glow) root.add(glow.mesh);
  if (same) same.used++;
  const s = Math.min((o.width ?? 4.4) / W, 1.2);
  root.scale.setScalar(s);
  const light = (level: number) => {
    if (glow) glow.power = 0.7 + 0.6 * level;
    for (const b of bodies) b.m.emissiveIntensity = b.glow * (0.65 + 0.8 * level);
  };
  light(0.5);
  const free = (b: Baked) => { b.body.dispose(); b.map.dispose(); b.form.dispose(); b.light?.dispose(); };
  let gone = false;
  return {
    root,
    width: W * s,
    height: H * s,
    triangles: root.children.reduce((n, x) => n + (x as T.Mesh).geometry.index!.count / 3, 0),
    calls: root.children.length,
    faces: [...(same?.body.faces ?? []), ...(own?.faces ?? [])],
    light,
    dispose() {
      if (gone) return;
      gone = true;
      for (const b of bodies) freeMaterial(b.m);
      glow?.dispose(!!ownLights);
      if (own) free(own);
      // What other names share stays as long as one of them is there.
      if (same && --same.used === 0) { free(same.body); same.lights.body.dispose(); same.lights.map.dispose(); }
    },
  };
}
