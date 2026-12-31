/** The shapes the steps of a "Beat Steps" reel turn into at the end: a heart, a name, a logo, a note or a star. Pure. */
import type { BeatStepsLook, StepsGrid } from "./types";

/** Where one small step of the shape goes (from the shape's middle, y up), and how long it is. */
export interface Piece {
  x: number;
  y: number;
  len: number;
  h: number;
  /** 0 = the top of the shape, 1 = the bottom: its colour. */
  k: number;
}

const LETTERS: Record<string, string> = {
  A: "01110 10001 10001 11111 10001 10001 10001",
  B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01111 10000 10000 10000 10000 10000 01111",
  D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111",
  F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01111 10000 10000 10011 10001 10001 01111",
  H: "10001 10001 10001 11111 10001 10001 10001",
  I: "111 010 010 010 010 010 111",
  J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 11001 10101 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101",
  R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110",
  T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 11011 10001",
  X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100",
  Z: "11111 00001 00010 00100 01000 10000 11111",
  "0": "01110 10001 10011 10101 11001 10001 01110",
  "1": "010 110 010 010 010 010 111",
  "2": "01110 10001 00001 00110 01000 10000 11111",
  "3": "11110 00001 00001 01110 00001 00001 11110",
  "4": "10010 10010 10010 11111 00010 00010 00010",
  "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "01110 10000 10000 11110 10001 10001 01110",
  "7": "11111 00001 00010 00100 01000 01000 01000",
  "8": "01110 10001 10001 01110 10001 10001 01110",
  "9": "01110 10001 10001 01111 00001 00001 01110",
  "&": "01100 10010 10100 01000 10101 10010 01101",
  "+": "00000 00100 00100 11111 00100 00100 00000",
  "-": "000 000 000 111 000 000 000",
  ".": "0 0 0 0 0 0 1",
  "!": "1 1 1 1 1 0 1",
  "♥": "00000 01010 11111 11111 01110 00100 00000",
  " ": "00 00 00 00 00 00 00",
};
/** Longest name that can still be read. */
export const NAME_MAX = 12;
/** More letters than this go on two lines (at a space, when there is one). */
const PER_LINE = 6;

/** The built-in letters have everything in this name. */
export const canSpell = (name: string): boolean => [...name.toUpperCase()].every((c) => LETTERS[c]);

function wordGrid(word: string): StepsGrid {
  const rows = Array.from({ length: 7 }, () => "");
  [...word].forEach((ch, i) => {
    LETTERS[ch]?.split(" ").forEach((r, y) => (rows[y] += (i ? "." : "") + r.replace(/1/g, "#").replace(/0/g, ".")));
  });
  return rows;
}

/** A name in small blocks, on one line or two. */
export function nameGrid(name: string): StepsGrid {
  const text = name.trim().toUpperCase().slice(0, NAME_MAX);
  let lines = [text];
  if (text.length > PER_LINE) {
    const spaces = [...text].flatMap((c, i) => (c === " " ? [i] : []));
    const cut = spaces.length ? spaces.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a)) : -1;
    if (cut > 0) lines = [text.slice(0, cut), text.slice(cut + 1)];
    else if (text.length > PER_LINE + 2) lines = [text.slice(0, Math.ceil(text.length / 2)), text.slice(Math.ceil(text.length / 2))];
  }
  const grids = lines.map(wordGrid);
  const w = Math.max(...grids.map((g) => g[0].length));
  const middle = (r: string) => ".".repeat(Math.floor((w - r.length) / 2)) + r + ".".repeat(Math.ceil((w - r.length) / 2));
  return grids.flatMap((g, i) => [...(i ? ["", ""] : []), ...g]).map(middle);
}

const NOTE: StepsGrid = [
  "...............####",
  "..........#########",
  ".....##############",
  ".....##############",
  ".....#########...##",
  ".....####........##",
  ".....##..........##",
  ".....##..........##",
  ".....##..........##",
  ".....##..........##",
  ".....##..........##",
  ".....##.......#####",
  ".....##......######",
  "..#####......######",
  ".######.......####.",
  ".######............",
  "..####.............",
];

/** How many blocks a shape may have: more would be too small to see (and slow to draw). */
const MOST = 150;

/** Only the outline of a filled picture: it reads better, and needs fewer steps. */
function outline(g: StepsGrid): StepsGrid {
  const on = (x: number, y: number) => g[y]?.[x] === "#";
  return g.map((row, y) => [...row].map((c, x) => (c === "#" && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1)) ? "#" : ".")).join(""));
}

/** Blocks for a picture, fitted into `w` × `h`. */
function gridPieces(grid: StepsGrid, w: number, h: number): Piece[] {
  const count = (g: StepsGrid) => g.reduce((n, r) => n + [...r].filter((c) => c === "#").length, 0);
  let g = grid;
  if (count(g) > MOST) g = outline(g);
  const cols = Math.max(1, ...g.map((r) => r.length));
  const rows = Math.max(1, g.length);
  // A block is a little wider than high, like a step.
  const bw = Math.min(w / cols, (h / rows) * 1.12, 0.34);
  const bh = bw / 1.0;
  const out: Piece[] = [];
  g.forEach((r, j) =>
    [...r].forEach((c, i) => {
      if (c === "#") out.push({ x: (i - (cols - 1) / 2) * bw, y: ((rows - 1) / 2 - j) * bh, len: bw * 0.9, h: bh * 0.66, k: rows > 1 ? j / (rows - 1) : 0 });
    }),
  );
  return out;
}

/** Points along a closed line, evenly spaced. */
function along(line: [number, number][], n: number): [number, number][] {
  const pts = [...line, line[0]];
  const far = [0];
  for (let i = 1; i < pts.length; i++) far.push(far[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = far[far.length - 1];
  let i = 1;
  return Array.from({ length: n }, (_, k) => {
    const at = (k / n) * total;
    while (far[i] < at) i++;
    const q = (at - far[i - 1]) / Math.max(1e-9, far[i] - far[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * q, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * q] as [number, number];
  });
}

function linePieces(line: [number, number][], n: number, len: number, h: number): Piece[] {
  const pts = along(line, n);
  const ys = pts.map((p) => p[1]);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  return pts.map(([x, y]) => ({ x, y, len, h, k: (hi - y) / Math.max(1e-6, hi - lo) }));
}

/** A heart this wide with room for two balls inside. Its middle is at 0, 0, and no piece lies on the line between its halves. */
export function heartAround(w: number): Piece[] {
  const s = w / 33.5;
  const line = Array.from({ length: 360 }, (_, i): [number, number] => {
    const a = (i / 360) * 2 * Math.PI;
    return [16 * Math.sin(a) ** 3 * s, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5) * s];
  });
  return linePieces(line, 72, s * 2.3, s * 1.5).filter((_, i) => i % 2);
}

/** A frame around a picture of this size, made of small steps. */
export function framePieces(w: number, h: number): Piece[] {
  const thick = 0.17;
  const [W, H] = [w + thick, h + thick];
  const [across, down] = [Math.max(6, Math.round(W / 0.42)), Math.max(6, Math.round(H / 0.42))];
  const out: Piece[] = [];
  for (const y of [1, -1]) for (let i = 0; i < across; i++) out.push({ x: ((i + 0.5) / across - 0.5) * W, y: (y * H) / 2, len: (W / across) * 0.94, h: thick, k: (1 - y) / 2 });
  for (const x of [-1, 1]) for (let i = 1; i < down - 1; i++) out.push({ x: (x * W) / 2, y: (0.5 - (i + 0.5) / down) * H, len: thick, h: (H / down) * 0.92, k: (i + 0.5) / down });
  // Around it, one after the other.
  return out.sort((a, b) => Math.atan2(a.x, a.y) - Math.atan2(b.x, b.y));
}

/** The shape in small steps, fitted into `w` × `h` (world units); empty = no shape. */
export function endingPieces(look: Pick<BeatStepsLook, "ending" | "name" | "nameGrid" | "logoGrid">, w: number, h: number): Piece[] {
  switch (look.ending) {
    case "heart": {
      const s = Math.min(w / 33.5, h / 30);
      const line = Array.from({ length: 240 }, (_, i): [number, number] => {
        const a = (i / 240) * 2 * Math.PI;
        return [16 * Math.sin(a) ** 3 * s, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5) * s];
      });
      return linePieces(line, 44, s * 2.9, s * 0.95);
    }
    case "star": {
      const R = Math.min(w / 1.98, h / 1.9);
      const line = Array.from({ length: 10 }, (_, i): [number, number] => {
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        const q = i % 2 ? 0.42 * R : R;
        return [Math.cos(a) * q, Math.sin(a) * q - R * 0.08];
      });
      return linePieces(line, 50, R * 0.15, R * 0.075);
    }
    case "name": {
      const name = look.name.trim();
      if (!name) return [];
      return gridPieces(look.nameGrid?.length ? look.nameGrid : nameGrid(name), w, h * 0.7);
    }
    case "logo":
      return look.logoGrid?.length ? gridPieces(look.logoGrid, w, h) : [];
    case "note":
      return gridPieces(outline(NOTE), w * 0.92, h);
    default:
      return [];
  }
}
