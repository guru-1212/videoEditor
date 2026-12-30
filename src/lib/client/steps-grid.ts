"use client";
/** Turns a logo, or a name in any script, into the little blocks the steps form at the end. */
import type { StepsGrid } from "@/lib/engine/types";
import { canSpell } from "@/lib/engine/beat-steps-shapes";

/** Rows of "#" and "." from how much of each cell is covered, without empty rows and columns around it. */
export function gridOf(cover: (x: number, y: number) => number, cols: number, rows: number, from = 0.45): StepsGrid | null {
  const g = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => cover(x, y) >= from));
  const ys = g.flatMap((r, y) => (r.some(Boolean) ? [y] : []));
  const xs = Array.from({ length: cols }, (_, x) => x).filter((x) => g.some((r) => r[x]));
  if (!ys.length || ys.length * xs.length < 4) return null;
  return g.slice(ys[0], ys[ys.length - 1] + 1).map((r) => r.slice(xs[0], xs[xs.length - 1] + 1).map((on) => (on ? "#" : ".")).join(""));
}

function shrink(draw: CanvasImageSource, w: number, h: number, cols: number, rows: number, back?: string): Uint8ClampedArray {
  // Halved again and again: one big step down would skip thin lines.
  let [cw, ch] = [w, h];
  let src = draw;
  while (cw > cols * 2 && ch > rows * 2) {
    const next = document.createElement("canvas");
    next.width = Math.round(cw / 2);
    next.height = Math.round(ch / 2);
    next.getContext("2d")!.drawImage(src, 0, 0, next.width, next.height);
    [cw, ch, src] = [next.width, next.height, next];
  }
  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  if (back) {
    x.fillStyle = back;
    x.fillRect(0, 0, cols, rows);
  }
  x.drawImage(src, 0, 0, cols, rows);
  return x.getImageData(0, 0, cols, rows).data;
}

/** The name's own grid when the built-in letters can't spell it; null = the built-in letters. */
export function nameToGrid(name: string): StepsGrid | null {
  const text = name.trim();
  if (!text || canSpell(text)) return null;
  const size = 160;
  const c = document.createElement("canvas");
  const font = `900 ${size}px "Noto Sans Devanagari", "Noto Sans", sans-serif`;
  let x = c.getContext("2d")!;
  x.font = font;
  c.width = Math.ceil(x.measureText(text).width) + 40;
  c.height = Math.round(size * 1.9);
  x = c.getContext("2d")!;
  x.font = font;
  x.textBaseline = "middle";
  x.fillStyle = "#fff";
  x.fillText(text, 20, c.height / 2);
  const rows = 22;
  const cols = Math.max(4, Math.min(44, Math.round((rows * c.width) / c.height)));
  const d = shrink(c, c.width, c.height, cols, rows);
  return gridOf((i, j) => d[(j * cols + i) * 4 + 3] / 255, cols, rows, 0.42);
}

/** A logo as blocks: what stands out from its background. */
export async function logoToGrid(file: Blob): Promise<StepsGrid> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [w, h] = [img.naturalWidth || 512, img.naturalHeight || 512];
    const k = 24 / Math.max(w, h);
    const [cols, rows] = [Math.max(3, Math.round(w * k)), Math.max(3, Math.round(h * k))];
    const d = shrink(img, w, h, cols, rows);
    const at = (x: number, y: number) => (y * cols + x) * 4;
    const corners = [at(0, 0), at(cols - 1, 0), at(0, rows - 1), at(cols - 1, rows - 1)];
    let grid: StepsGrid | null;
    if (corners.filter((i) => d[i + 3] < 60).length >= 2) grid = gridOf((x, y) => d[at(x, y) + 3] / 255, cols, rows);
    else {
      // No see-through background: the colour of the corners is the background.
      const mid = (q: number) => corners.map((i) => d[i + q]).sort((a, b) => a - b)[1];
      const back = [mid(0), mid(1), mid(2)];
      const far = Array.from({ length: cols * rows }, (_, i) => Math.hypot(d[i * 4] - back[0], d[i * 4 + 1] - back[1], d[i * 4 + 2] - back[2]));
      const most = Math.max(...far);
      if (most < 40) throw new Error("This picture is one colour. Use a logo that stands out from its background.");
      grid = gridOf((x, y) => far[y * cols + x] / most, cols, rows, 0.4);
    }
    if (!grid) throw new Error("No shape was found in this picture. Use a simple logo on a plain background.");
    return grid;
  } catch (e) {
    if (e instanceof DOMException) throw new Error("This picture couldn't be read. Use a PNG or JPG.");
    throw e;
  } finally {
    URL.revokeObjectURL(url);
  }
}
