/** Patterns that look like stone, worn metal and smoke: numbers that seem random and are always the same. */
export const hash = (x: number, y: number, s: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function noise(x: number, y: number, s: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const a = u * u * (3 - 2 * u);
  const b = v * v * (3 - 2 * v);
  return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b;
}
/** Noise on noise: large shapes with finer and finer ones in them. */
export function fbm(x: number, y: number, s: number, n = 4): number {
  let v = 0;
  let k = 0.5;
  let w = 0;
  for (let i = 0; i < n; i++) {
    v += noise(x, y, s + i) * k;
    w += k;
    k *= 0.5;
    x = x * 2.03 + 7.1;
    y = y * 2.03 + 3.7;
  }
  return v / w;
}

/**
 * `fbm` for a whole row of points, x = x0 + i * dx: the same numbers, many times faster, because the corners
 * between which it blends are only worked out when a new one comes.
 */
export function fbmRow(out: Float32Array, from: number, to: number, x0: number, dx: number, y: number, s: number, n = 4) {
  out.fill(0, from, to);
  let k = 0.5;
  const all = 1 - 0.5 ** n;
  for (let o = 0; o < n; o++) {
    const j = Math.floor(y);
    const v = y - j;
    const b = v * v * (3 - 2 * v);
    const part = k / all;
    const seed = s + o;
    let f = Math.floor(x0 + from * dx);
    let h = hash(f, j, seed);
    let l = (h + (hash(f, j + 1, seed) - h) * b) * part;
    for (let i = from; i < to; f++) {
      h = hash(f + 1, j, seed);
      const r = (h + (hash(f + 1, j + 1, seed) - h) * b) * part;
      const d = r - l;
      // All points before the next corner.
      let u = x0 + i * dx - f;
      for (; i < to && u < 1; i++) {
        out[i] += l + d * u * u * (3 - 2 * u);
        u = x0 + (i + 1) * dx - f;
      }
      l = r;
    }
    k *= 0.5;
    x0 = x0 * 2.03 + 7.1;
    dx *= 2.03;
    y = y * 2.03 + 3.7;
  }
}

/** Cells like dried mud, for points between (x0, y0) and (x1, y1): their middles are worked out once. */
export class Cells {
  /** How far it is to the next crack, and a number for the cell (after `find`). */
  gap = 0;
  id = 0;
  private x: number;
  private y: number;
  private w: number;
  private h: number;
  private mid: Float64Array;

  constructor(s: number, x0: number, y0: number, x1: number, y1: number) {
    this.x = Math.floor(x0) - 1;
    this.y = Math.floor(y0) - 1;
    this.w = Math.floor(x1) + 2 - this.x;
    this.h = Math.floor(y1) + 2 - this.y;
    this.mid = new Float64Array(this.w * this.h * 3);
    for (let b = 0, k = 0; b < this.h; b++)
      for (let a = 0; a < this.w; a++, k += 3) {
        const [i, j] = [a + this.x, b + this.y];
        this.mid[k] = i + hash(i, j, s);
        this.mid[k + 1] = j + hash(i, j, s + 5);
        this.mid[k + 2] = hash(i, j, s + 9);
      }
  }

  find(x: number, y: number) {
    const { mid, w } = this;
    const i = clamp(Math.floor(x) - this.x, 1, w - 2);
    const j = clamp(Math.floor(y) - this.y, 1, this.h - 2);
    let d1 = 1e9;
    let d2 = 1e9;
    let near = 0;
    for (let b = -1; b <= 1; b++) {
      let k = ((j + b) * w + i - 1) * 3;
      for (let a = 0; a < 3; a++, k += 3) {
        const dx = mid[k] - x;
        const dy = mid[k + 1] - y;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          near = k;
        } else if (d < d2) d2 = d;
      }
    }
    this.gap = Math.sqrt(d2) - Math.sqrt(d1);
    this.id = mid[near + 2];
  }
}
