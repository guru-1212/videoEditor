/**
 * A name as real 3D letters on the wall. The letters are drawn with the app's own font into a canvas, their
 * outline is traced from it and made thick, so every writing the phone can show works (Hindi, Telugu, ...).
 */
import * as T from "three";
import { areaOf, balloonWork, blend, EDGE, FACE, freeGlow, glowMaterial, Kit, lit, LIVE, slab, thingMaterial, tube, type Area, type GlowKind, type P2, type Rgb, type Surf } from "./kit";
import { finish, type Work } from "./work";

export type TextStyle = "metal" | "neon" | "balloon" | "blocks";
export const TEXT_STYLES: { id: TextStyle; name: string }[] = [
  { id: "metal", name: "Metal" },
  { id: "neon", name: "Neon sign" },
  { id: "balloon", name: "Balloon" },
  { id: "blocks", name: "Soft colours" },
];
/** Ready colours of each style; the first is the normal one. */
export const TEXT_COLORS: Record<TextStyle, Record<string, string[]>> = {
  // Face from the top to the bottom, edge, side.
  metal: { gold: ["#f7c061", "#cb8833", "#ffdf9f", "#85561f"], chrome: ["#eef2fa", "#a9b4cb", "#f6f8fd", "#5d6680"], rose: ["#efc4b6", "#c98a7c", "#f7dace", "#8a544c"] },
  // Each line.
  neon: { rose: ["#ff5f9e", "#6fb8ff"], ice: ["#58b9ff", "#a58bff"], amber: ["#ff9a3c", "#ff6f6a"] },
  // From the left to the right.
  balloon: { berry: ["#e0668f", "#8f78e0"], sky: ["#4f86cf", "#57b3b5"], peach: ["#d9805f", "#c9607c"] },
  // Letter by letter.
  blocks: { calm: ["#dccfb8", "#6f8fc2", "#cf7f68", "#77a78b", "#9a84c4"], sand: ["#eadfcb", "#d9b48a", "#c98d73", "#a8b596"], ink: ["#e8eaf0", "#8fa0c4", "#5f7099"] },
};

export interface TextOptions {
  /** The most room it may take, in units of the wall (the picture is 5.3 wide). */
  width?: number;
  /** The most height of a line of letters. */
  letter?: number;
  color?: string;
  /** 0 = on its own. 1 or 2 lines. */
  lines?: 0 | 1 | 2;
  /** A first version that is there much sooner, but less sharp (only the film titles know it). */
  quick?: boolean;
}
export interface WallText {
  root: T.Group;
  width: number;
  height: number;
  triangles: number;
  calls: number;
  /** Before each picture. `level`, 0..1: how loud the song is. `time`: seconds, for what moves on its own. */
  light(level: number, time?: number): void;
  dispose(): void;
}

export const PX = 200;
export const FAMILY = 'Montserrat, "Noto Sans", "Noto Sans Devanagari", "Noto Sans Telugu", "Nirmala UI", sans-serif';
export const context = (w: number, h: number) => {
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  return c.getContext("2d", { willReadFrequently: true })!;
};

type Cutter = { segment(s: string): Iterable<{ segment: string }> };
let cutter: Cutter | null | undefined;
/** What belongs together when it is written: a letter with its signs. */
export const signs = (s: string): string[] => {
  // (Plain letters need no help; making the helper takes a moment.)
  if (/^[ -~]*$/.test(s)) return [...s];
  if (cutter === undefined) {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Cutter }).Segmenter;
    cutter = S ? new S(undefined, { granularity: "grapheme" }) : null;
  }
  return cutter ? [...cutter.segment(s)].map((x) => x.segment) : [...s];
};

/** Where a long name is best cut in two: at a space, a dot or an underscore near its middle, else between two letters. */
export function cutName(text: string): [string, string] | null {
  const s = signs(text.trim());
  if (s.length < 6) return null;
  let best = -1;
  let worth = -Infinity;
  for (let i = 2; i <= s.length - 2; i++) {
    const [a, b] = [s[i - 1], s[i]];
    const gap = /\s/.test(a) || /\s/.test(b) ? 1 : /[._\-|]/.test(a) ? 0.9 : /[._\-|]/.test(b) ? 0.5 : /[a-z]/.test(a) && /[A-Z0-9]/.test(b) ? 0.8 : 0;
    const w = gap - Math.abs(i / s.length - 0.5) * 2;
    if (w > worth) [best, worth] = [i, w];
  }
  return [s.slice(0, best).join("").trim(), s.slice(best).join("").trim()];
}

/** The signs each display font has. Everything else is written with a heavy readable font, never with a thin one the phone picks. */
const LATIN = " -~\u00a1-\u00ac\u00ae-\u017e\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026";
const HAS: Record<string, RegExp> = {
  "Berkshire Swash": new RegExp(`^[${LATIN}]+$`),
  Metamorphous: new RegExp(`^(?!.*\u0149)[${LATIN}]+$`),
  Cinzel: new RegExp(`^(?!.*[\u0108\u0109\u0114\u0115\u011c\u011d\u0124\u0125\u0128\u0129\u012c\u012d\u0134\u0135\u0138\u0149\u014e\u014f\u015c\u015d\u0168\u0169\u016c\u016d])[${LATIN}]+$`),
  Anton: new RegExp(`^[${LATIN}\u20b9\u1ea0-\u1ef9]+$`),
  "Bebas Neue": new RegExp(`^[${LATIN}\u20b9]+$`),
  "Dancing Script": new RegExp(`^[${LATIN}\u20b9\u1ea0-\u1ef9]+$`),
  Inter: new RegExp(`^[${LATIN}\u20b9\u0370-\u052f\u1ea0-\u1ef9]+$`),
  Montserrat: new RegExp(`^[${LATIN}\u20b9\u0370-\u052f\u1ea0-\u1ef9]+$`),
};
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f|\u20e3/u;

/** A piece of a text in one font. */
export interface Run {
  s: string;
  /** As for a canvas, with "#" for the size. */
  font: string;
  /** "own": in the wished font. "other": another writing, drawn a little thicker. "emoji": a picture. */
  kind: "own" | "other" | "emoji";
}
export function runs(text: string, family: string, weight: number): Run[] {
  const own = `${weight} # "${family}", ${FAMILY}`;
  const heavy = `900 # ${FAMILY}`;
  const out: Run[] = [];
  for (const s of signs(text)) {
    const kind = (HAS[family] ?? HAS.Montserrat).test(s) ? "own" : EMOJI.test(s) ? "emoji" : "other";
    const last = out[out.length - 1];
    // (A space stays with what is before it.)
    if (last && (last.kind === kind || (last.kind === "other" && /^\s+$/.test(s)))) last.s += s;
    else out.push({ s, kind, font: kind === "own" ? own : heavy });
  }
  return out;
}
/** Writes one run: `thick` is added all around it. */
export function writeRun(c: CanvasRenderingContext2D, r: Run, x: number, y: number, size: number, thick: number) {
  c.font = r.font.replace("#", `${size}px`);
  const more = thick + (r.kind === "other" && !HAS.Montserrat.test(r.s) ? size * 0.014 : 0);
  if (more > 0 && r.kind === "emoji") for (let i = 0; i < 16; i++) c.fillText(r.s, x + Math.cos((i / 8) * Math.PI) * more, y + Math.sin((i / 8) * Math.PI) * more);
  else if (more > 0) {
    c.lineWidth = more * 2;
    c.strokeText(r.s, x, y);
  }
  c.fillText(r.s, x, y);
}

export interface Traced {
  /** Letters as outlines in units of the font size, y up, the middle at 0. */
  areas: (Area & { line: number; letter: number; x: number })[];
  w: number;
  h: number;
  letters: number;
}

export interface Draw { family?: string; joined?: boolean; grow?: number; tilt?: number; lead?: number; /** Points for the size of a letter. */ px?: number }
export function* traceWork(lines: string[], weight: number, space: number, o: Draw = {}): Work<Traced> {
  const S = o.px ?? PX;
  const pad = Math.ceil(24 + (o.grow ?? 0) * S);
  const m = context(8, 8);
  const wide = (r: Run, s: string) => { m.font = r.font.replace("#", `${S}px`); return m.measureText(s).width; };
  const rows = lines.map((text) => {
    let x = 0;
    const put: { r: Run; at: number; w: number }[] = [];
    for (const r of runs(text, o.family ?? "Montserrat", weight)) {
      // Joined writing is drawn in one go, word by word.
      const loose = r.kind !== "other" && !o.joined;
      const parts = loose ? signs(r.s) : r.s.split(/(\s+)/).filter(Boolean);
      parts.forEach((s, i) => {
        // (With the font's own fitting of pairs like "Yo".)
        const w = loose && i + 1 < parts.length ? wide(r, s + parts[i + 1]) - wide(r, parts[i + 1]) : wide(r, s);
        put.push({ r: { ...r, s }, at: x, w });
        x += w + (loose ? space * S : 0);
      });
    }
    return { put, w: x };
  });
  const W = Math.ceil(Math.max(...rows.map((r) => r.w))) + pad * 2 + 40;
  const gap = S * (o.lead ?? 1.12);
  const areas: Traced["areas"] = [];
  let letter = 0;
  for (const [line, r] of rows.entries()) {
    const H = Math.ceil(S * 2);
    const c = context(W, H);
    c.textBaseline = "alphabetic";
    c.fillStyle = c.strokeStyle = "#fff";
    c.lineJoin = "round";
    const x0 = (W - r.w) / 2;
    const ends: number[] = [];
    for (const [i, p] of r.put.entries()) {
      c.save();
      c.translate(x0 + p.at + p.w / 2, S * 0.95);
      if (o.tilt) { c.rotate((i % 2 ? 1 : -1) * o.tilt); c.translate(0, (i % 2 ? 1 : -1) * S * 0.035); }
      writeRun(c, p.r, -p.w / 2, S * 0.35, S, (o.grow ?? 0) * S);
      c.restore();
      ends.push(x0 + p.at + p.w);
    }
    const data = c.getImageData(0, 0, W, H).data;
    c.canvas.width = c.canvas.height = 0;
    const alpha = new Uint8Array(W * H);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    // The dark parts of an emoji are cut out of it, so a face stays a face (not in the wider layers behind the letters).
    if ((o.grow ?? 0) < 0.03) for (const p of r.put) if (p.r.kind === "emoji") cutDark(data, alpha, W, H, Math.floor(x0 + p.at), Math.ceil(x0 + p.at + p.w));
    yield;
    const loops = yield* outlines(alpha, W, H);
    yield;
    const outer = loops.filter((q) => areaOf(q) > 0).map((q) => ({ outer: q, holes: [] as P2[][], size: areaOf(q) }));
    for (const q of loops) {
      if (areaOf(q) >= 0) continue;
      const home = outer.filter((o) => holds(o.outer, q[0])).sort((a, b) => a.size - b.size)[0];
      home?.holes.push(q);
    }
    for (const o of outer) {
      const b = edges(o.outer);
      const mid = (b[0] + b[2]) / 2;
      const n = Math.max(0, ends.findIndex((e) => mid < e + 2));
      const move = (q: P2[]): P2[] => q.map(([x, y]) => [(x - W / 2) / S, (y - line * gap) / S]);
      areas.push({ outer: move(o.outer), holes: o.holes.map(move), line, letter: letter + n, x: 0 });
    }
    letter += r.put.length;
    yield;
  }
  if (!areas.length) return { areas, w: 1, h: 1, letters: 0 };
  const all = areas.map((a) => edges(a.outer));
  const [x0, y0, x1, y1] = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  for (const a of areas) for (const q of [a.outer, ...a.holes]) for (const p of q) { p[0] -= cx; p[1] -= cy; }
  for (const a of areas) a.x = a.outer.reduce((s, p) => s + p[0], 0) / a.outer.length / (x1 - x0) + 0.5;
  return { areas, w: x1 - x0, h: y1 - y0, letters: letter };
}

/** Left, low, right, high. */
function edges(q: P2[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of q) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}

function cutDark(d: Uint8ClampedArray, alpha: Uint8Array, w: number, h: number, x0: number, x1: number) {
  const bright = (i: number) => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  let [sum, n] = [0, 0];
  for (let y = 0; y < h; y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) { const i = y * w + x; if (alpha[i] > 127) { sum += bright(i); n++; } }
  const least = (sum / (n || 1)) * 0.62;
  for (let y = 0; y < h; y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) { const i = y * w + x; if (alpha[i]) alpha[i] = Math.min(alpha[i], Math.max(0, Math.min(255, 128 + (bright(i) - least) * 5))); }
}

export const holds = (q: P2[], [x, y]: P2) => {
  let odd = false;
  for (let e = 0, f = q.length - 1; e < q.length; f = e++) if (q[e][1] > y !== q[f][1] > y && x < ((q[f][0] - q[e][0]) * (y - q[e][1])) / (q[f][1] - q[e][1]) + q[e][0]) odd = !odd;
  return odd;
};

/** The outlines of a drawing (how much of each point is covered, 0..255), in points with y up: counter-clockwise around it, clockwise around holes. */
export function* outlines(a: Uint8Array, w: number, h: number): Work<P2[][]> {
  // The way crosses the edges between two points: edge i * 2 goes to the right of point i, i * 2 + 1 down from it.
  // `next`: the edge it goes to from there (+ 1; 0 = none).
  const next = new Int32Array(w * h * 2);
  const starts: number[] = [];
  const go = (from: number, to: number) => { next[from] = to + 1; starts.push(from); };
  const row = (y: number) => {
    for (let x = 0, i = y * w; x < w - 1; x++, i++) {
      const on = (a[i + w] >> 7) | ((a[i + w + 1] >> 7) << 1) | ((a[i + 1] >> 7) << 2) | ((a[i] >> 7) << 3);
      if (on === 0 || on === 15) continue;
      const low = (i + w) * 2;
      const right = (i + 1) * 2 + 1;
      const top = i * 2;
      const left = i * 2 + 1;
      // The inside is on the left of the way.
      if (on === 1) go(low, left);
      else if (on === 2) go(right, low);
      else if (on === 3) go(right, left);
      else if (on === 4) go(top, right);
      else if (on === 5) { go(low, left); go(top, right); }
      else if (on === 6) go(top, low);
      else if (on === 7) go(top, left);
      else if (on === 8) go(left, top);
      else if (on === 9) go(low, top);
      else if (on === 10) { go(right, low); go(left, top); }
      else if (on === 11) go(right, top);
      else if (on === 12) go(left, right);
      else if (on === 13) go(low, right);
      else go(left, low);
    }
  };
  for (let y = 0; y < h - 1; y++) {
    row(y);
    if (y % 64 === 63) yield;
  }
  const where = (e: number): P2 => {
    const i = e >> 1;
    const down = e & 1;
    const p = a[i];
    const t = (127.5 - p) / (a[down ? i + w : i + 1] - p);
    const x = i % w;
    const y = (i - x) / w;
    return down ? [x, -(y + t)] : [x + t, -y];
  };
  const out: P2[][] = [];
  for (const from of starts) {
    if (!next[from]) continue;
    const q: P2[] = [];
    for (let e = from; next[e]; ) {
      q.push(where(e));
      const to = next[e] - 1;
      next[e] = 0;
      e = to;
    }
    if (q.length > 12) {
      const s = simple(q);
      if (s.length > 2 && Math.abs(areaOf(s)) > 20) out.push(s);
      yield;
    }
  }
  return out;
}

/** Fewer points: straight where it is straight, and sharp corners sharp again. */
function simple(q: P2[]): P2[] {
  const n = q.length;
  const at = new Float64Array(n * 2 + 2);
  // Two points far apart to begin with.
  let far = 0;
  let most = 0;
  for (let i = 0; i <= n; i++) {
    const p = q[i % n];
    at[i * 2] = p[0];
    at[i * 2 + 1] = p[1];
    const d = (p[0] - q[0][0]) ** 2 + (p[1] - q[0][1]) ** 2;
    if (d > most) { most = d; far = i; }
  }
  const keep = new Set([0, far]);
  /** The point between two that is furthest from their line. */
  const furthest = (a: number, b: number): number => {
    const x = at[a * 2];
    const y = at[a * 2 + 1];
    const dx = at[b * 2] - x;
    const dy = at[b * 2 + 1] - y;
    let d = 0.42 * (Math.hypot(dx, dy) || 1);
    let mid = -1;
    for (let i = a + 1; i < b; i++) {
      const e = Math.abs((at[i * 2] - x) * dy - (at[i * 2 + 1] - y) * dx);
      if (e > d) { d = e; mid = i; }
    }
    return mid;
  };
  const go = (a: number, b: number) => {
    const mid = furthest(a, b);
    if (mid < 0) return;
    keep.add(mid);
    go(a, mid);
    go(mid, b);
  };
  go(0, far);
  go(far, n);
  let out = [...keep].sort((a, b) => a - b).map((i) => q[i]);
  // A tiny edge between two long ones was a sharp corner.
  for (let i = 0; i < out.length && out.length > 4; i++) {
    const m = out.length;
    const [a, b, c, d] = [out[(i + m - 1) % m], out[i], out[(i + 1) % m], out[(i + 2) % m]];
    if (Math.hypot(c[0] - b[0], c[1] - b[1]) > 3.2 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 5 || Math.hypot(d[0] - c[0], d[1] - c[1]) < 5) continue;
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
    const k = ux * vy - uy * vx;
    if (Math.abs(k) < 0.25 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) continue;
    const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / k;
    const p: P2 = [a[0] + ux * t, a[1] + uy * t];
    if (Math.hypot(p[0] - b[0], p[1] - b[1]) > 5) continue;
    out[i] = p;
    out = out.filter((_, j) => j !== (i + 1) % m);
  }
  return out;
}

/** An outline moved inwards, with round corners and even steps: the way of a glass tube. */
function glassWay(q: P2[], r: number, step: number): P2[] {
  const n = q.length;
  const round: P2[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [q[(i + n - 1) % n], q[i], q[(i + 1) % n]];
    const [la, lc] = [Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    const dot = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (la * lc || 1);
    if (dot < -0.9) { round.push(b); continue; }
    const k = Math.min(r, la * 0.45, lc * 0.45);
    const [p, s]: P2[] = [[b[0] + ((a[0] - b[0]) / la) * k, b[1] + ((a[1] - b[1]) / la) * k], [b[0] + ((c[0] - b[0]) / lc) * k, b[1] + ((c[1] - b[1]) / lc) * k]];
    for (const t of [0, 0.33, 0.67, 1]) round.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * b[0] + t * t * s[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * b[1] + t * t * s[1]]);
  }
  // Long straight parts need no points between.
  const out: P2[] = [];
  for (const p of round) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > step) out.push(p);
  return out;
}

/** One colour of a picture, made soft. */
function soft(from: Uint8ClampedArray, n: number, w: number, h: number, r: number): Float32Array {
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = from[i * 4 + n];
  let b = new Float32Array(w * h);
  const part = 1 / (2 * r + 1);
  for (let turn = 0; turn < 6; turn++) {
    // (Across, and the result is turned on its side: after an even number of times it is upright again.)
    const [lx, ly] = turn % 2 ? [h, w] : [w, h];
    for (let j = 0; j < ly; j++) {
      const at = j * lx;
      let s = 0;
      for (let i = 0; i < Math.min(r, lx); i++) s += a[at + i];
      for (let i = 0; i < lx; i++) {
        if (i + r < lx) s += a[at + i + r];
        if (i - r - 1 >= 0) s -= a[at + i - r - 1];
        b[i * ly + j] = s * part;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** A way of light; `n`: how loud it must be for it (bars). */
export interface Way { q: P2[]; c: string | Rgb; n?: number }
/** The soft light of tubes: on the wall behind them, and a fine shine around them. Its see-through part: see `Way.n`. */
export interface Soft { data: Uint8Array; cols: number; rows: number; w: number; h: number }
/** `most`: so many points it is wide or high. */
export function* shine(ways: Way[], w: number, h: number, room: number, thin: number, blur: number, most = 320): Work<Soft> {
  const [W, H] = [w + room * 2, h + room * 2];
  // (The softer it is, the fewer points it needs.)
  const k = Math.min(most / W, most / H, 12 / blur);
  const [cw, ch] = [Math.ceil(W * k), Math.ceil(H * k)];
  const bars = ways.some((x) => x.n != null);
  const draw = (paint: (x: Way) => string, mode: GlobalCompositeOperation) => {
    const c = context(cw, ch);
    c.fillStyle = "#000";
    c.fillRect(0, 0, cw, ch);
    c.lineWidth = Math.max(1, thin * k);
    c.lineJoin = "round";
    c.globalCompositeOperation = mode;
    for (const x of ways) {
      c.strokeStyle = paint(x);
      c.beginPath();
      x.q.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"]((x + W / 2) * k, (H / 2 - y) * k));
      c.closePath();
      c.stroke();
    }
    const d = c.getImageData(0, 0, cw, ch).data;
    c.canvas.width = c.canvas.height = 0;
    return d;
  };
  const css = (c: string | Rgb) => (typeof c === "string" ? c : `#${new T.Color(...c).getHexString()}`);
  const d = draw((x) => css(x.c), "lighter");
  const out = new Uint8Array(cw * ch * 4).fill(255);
  const r = Math.max(1, Math.round((blur * k) / 2));
  yield;
  for (let n = 0; n < 3; n++) {
    const a = soft(d, n, cw, ch, r);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      // Nothing is left at the border.
      const e = Math.min(1, Math.min(x, y, cw - 1 - x, ch - 1 - y) / (room * k * 0.6));
      // (Where many tubes are close together it doesn't get brighter and brighter.)
      const v = Math.max(0, a[y * cw + x]);
      out[((ch - 1 - y) * cw + x) * 4 + n] = (v / (1 + v / 170)) * e * e * (3 - 2 * e);
    }
    yield;
  }
  if (bars) {
    const need = draw((x) => `rgb(${Math.round(Math.min(1, x.n ?? 0) * 255)},255,0)`, "source-over");
    const [p, q] = [soft(need, 0, cw, ch, r), soft(need, 1, cw, ch, r)];
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x; out[((ch - 1 - y) * cw + x) * 4 + 3] = q[i] > 0.01 ? Math.min(255, (255 * p[i]) / q[i]) : 255; }
    yield;
  }
  return { data: out, cols: cw, rows: ch, w: W, h: H };
}

/** A sheet of soft light lying at `z`. */
export interface Sheet { s: Soft; z: number; power: number }
/** A spark: a soft dot of light. */
export interface Spark { x: number; y: number; z: number; r: number; c: Rgb }
export interface Lights { body: T.BufferGeometry; map: T.DataTexture }
/** All soft light of a name in one body with one picture. */
export function lights(sheets: Sheet[], sparks: Spark[] = []): Lights {
  const DOT = 24;
  const cols = Math.max(DOT, ...sheets.map(({ s }) => s.cols));
  const rows = sheets.reduce((n, { s }) => n + s.rows + 2, DOT);
  const data = new Uint8Array(rows * cols * 4);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const quad = (x: number, y: number, z: number, w: number, h: number, c: Rgb, from: number, wide: number, high: number) => {
    const n = pos.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(x + (a - 0.5) * w, y + (b - 0.5) * h, z);
      uv.push((0.5 + a * (wide - 1)) / cols, (from + 0.5 + b * (high - 1)) / rows);
      col.push(...c);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  for (let y = 0; y < DOT; y++) for (let x = 0; x < DOT; x++) {
    const d = Math.hypot(x - (DOT - 1) / 2, y - (DOT - 1) / 2) / ((DOT - 1) / 2);
    const v = d < 0.25 ? 255 - (d / 0.25) * 119 : Math.max(0, 136 * (1 - (d - 0.25) / 0.75));
    data.set([v, v, v, 255], (y * cols + x) * 4);
  }
  let y = DOT;
  for (const { s, z, power } of sheets) {
    for (let r = 0; r < s.rows; r++) data.set(s.data.subarray(r * s.cols * 4, (r + 1) * s.cols * 4), (y + r) * cols * 4);
    quad(0, 0, z, s.w, s.h, [power, power, power], y, s.cols, s.rows);
    y += s.rows + 2;
  }
  for (const p of sparks) quad(p.x, p.y, p.z, p.r * 4, p.r * 4, p.c, 0, DOT, DOT);
  const map = new T.DataTexture(data, cols, rows);
  map.colorSpace = T.SRGBColorSpace;
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  const body = new T.BufferGeometry();
  body.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  body.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  body.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  body.setIndex(idx);
  return { body, map };
}

/** Lights to put in the scene. */
export class Shine {
  readonly mesh: T.Mesh;
  private mat: T.MeshBasicMaterial;
  constructor(private l: Lights, private kind: GlowKind = "plain") {
    this.mat = glowMaterial(l.map, kind);
    this.mesh = new T.Mesh(l.body, this.mat);
    this.mesh.renderOrder = 3;
  }
  set power(v: number) { this.mat.color.setScalar(v); }
  /** `all`: also what other names may share. */
  dispose(all = true) {
    freeGlow(this.mat, this.kind);
    if (!all) return;
    this.l.body.dispose();
    this.l.map.dispose();
  }
}

let shared: T.MeshStandardMaterial | null = null;
export const material = () => (shared ??= thingMaterial());

/** How the name is cut and how large it gets. `more`: how much larger than usual its letters may get. */
export function fitName(name: string, how: { weight: number; space: number } & Draw, o: TextOptions, more = 1): { rows: string[]; size: number } {
  const [most, letter] = [o.width ?? 4.4, o.letter ?? 1.15];
  const m = context(8, 8);
  const wide = (r: string) => runs(r, how.family ?? "Montserrat", how.weight).reduce((s, q) => { m.font = q.font.replace("#", "100px"); return s + m.measureText(q.s).width / 100; }, signs(r).length * how.space) || 1;
  const fit = (rows: string[]) => Math.min(...rows.map((r) => most / wide(r)), letter * more);
  const two = o.lines === 1 ? null : cutName(name);
  const rows = two && (o.lines === 2 || (fit([name]) < letter * 0.6 && fit(two) > fit([name]) * 1.15)) ? two : [name];
  return { rows, size: fit(rows) };
}
/** Small letters need fewer points. */
export const pointsFor = (size: number) => Math.round(PX * Math.max(0.5, Math.min(1, size * 1.15)));

/** What all simple names end with: one body, perhaps light around it. */
export function done(kit: Kit, sheets: Shine | null, t: Traced, s: number, shadow: boolean): WallText {
  const g = kit.build([0, 0, 0], 0, null);
  const m = new T.Mesh(g, material());
  m.castShadow = m.receiveShadow = shadow;
  const root = new T.Group();
  if (g.index!.count) root.add(m);
  if (sheets && t.areas.length) root.add(sheets.mesh);
  root.scale.setScalar(s);
  const light = (level: number, time = 0) => {
    LIVE.wallLevel.value = level;
    LIVE.wallTime.value = time;
    if (sheets) sheets.power = 0.85 + 0.35 * level;
  };
  light(0.5);
  return {
    root,
    width: t.w * s,
    height: t.h * s,
    triangles: root.children.reduce((n, x) => n + (x as T.Mesh).geometry.index!.count / 3, 0),
    calls: root.children.length,
    light,
    dispose() {
      g.dispose();
      sheets?.dispose();
    },
  };
}

/** Needs the font: wait for `document.fonts.load('900 48px Montserrat')` before the first one. */
export const wallText = (text: string, style: TextStyle, o: TextOptions = {}): WallText => finish(wallTextWork(text, style, o));
export function* wallTextWork(text: string, style: TextStyle, o: TextOptions = {}): Work<WallText> {
  const letter = o.letter ?? 1.15;
  const [weight, space] = style === "neon" ? [700, 0.075] : style === "balloon" ? [900, 0.045] : style === "blocks" ? [900, 0.035] : [900, 0.03];
  const fit = fitName(text.trim(), { weight, space }, o);
  const t = yield* traceWork(fit.rows, weight, space, { px: pointsFor(fit.size) });
  const s = Math.min((o.width ?? 4.4) / t.w, letter);
  const colors = TEXT_COLORS[style][o.color ?? ""] ?? Object.values(TEXT_COLORS[style])[0];
  const kit = new Kit();
  let sheets: Shine | null = null;

  if (style === "metal") {
    const at = new T.Matrix4().makeTranslation(0, 0, 0.07);
    const [edge, side]: Surf[] = [{ c: lit(colors[2]), metal: 1, rough: 0.12 }, { c: lit(colors[3]), metal: 1, rough: 0.34 }];
    for (const a of t.areas) {
      kit.add(slab(a, 0.27, 0.036, 1, { flat: true }), (part, p): Surf => (part === FACE ? { c: blend(colors[1], colors[0], p.y / t.h + 0.5), metal: 0.8, rough: 0.36 } : part === EDGE ? edge : { ...side, c: blend(colors[3], colors[1], p.z / 0.3) }), at);
      yield;
    }
  } else if (style === "blocks") {
    const at = new T.Matrix4().makeTranslation(0, 0, 0.03);
    for (const a of t.areas) {
      const c = colors[a.letter % colors.length];
      const low = blend(c, "#1b1d2c", 0.5);
      kit.add(slab(a, 0.34, 0.034, 3), (_, p) => ({ c: blend(low, c, p.z / 0.3), rough: 0.62 }), at);
      yield;
    }
  } else if (style === "balloon") {
    const at = new T.Matrix4().makeTranslation(0, 0, 0.17);
    for (const a of t.areas) kit.add(yield* balloonWork([a], 0.05, 1.0, 0.1), (_, p) => ({ c: blend(blend(colors[0], colors[1], p.x / t.w + 0.5), "#1b1d2c", p.z < 0 ? 0.35 : 0), rough: 0.16 }), at);
  } else {
    const r = 0.023;
    const ways = t.areas.flatMap((a) => [a.outer, ...a.holes].map((q) => ({ q: glassWay(q, 0.045, 0.02), c: colors[a.line % colors.length] })));
    for (const w of ways) kit.add(tube(w.q, r, r, { closed: true, sides: 5, z: 0.16 }), { c: w.c, rough: 0.3, glow: 1.1 });
    yield;
    const far = yield* shine(ways, t.w, t.h, 0.85, 0.1, 0.36);
    yield;
    sheets = new Shine(lights([{ s: far, z: 0.012, power: 0.8 }, { s: yield* shine(ways, t.w, t.h, 0.2, 0.045, 0.05), z: 0.165, power: 0.2 }]));
  }
  yield;
  return done(kit, sheets, t, s, style !== "neon");
}
