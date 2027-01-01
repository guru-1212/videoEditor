/**
 * Flat shapes made into carved bodies. Each layer is drawn on a canvas; from how far each point is from the edge it
 * gets its height, and with that its colour, its shine and its glow. All layers lie side by side in the same few
 * pictures and are one geometry, so a whole title is one draw call. Kept in normal memory, so it survives when the
 * phone takes the graphics memory away.
 */
import * as T from "three";
import { areaOf, corners, type P2 } from "./kit";
import { Cells, clamp, noise, step } from "./noise";
import { context, holds, outlines } from "./text";
import { finish, type Work } from "./work";

/** What a point looks like. Colours are linear, 0..1. */
export interface Spot {
  r: number; g: number; b: number;
  rough: number; metal: number;
  /** Its own light. */
  er: number; eg: number; eb: number;
  /** Extra height, in units. */
  up: number;
}
/** Paints a layer row by row: `row` gets ready for the points x = x0 + i * dx, `at` is asked for each of them. */
export interface Painter {
  row?(from: number, to: number, x0: number, dx: number, y: number): void;
  /** `d`: how far it is from the edge, in units. `h`: 0..1 of its height. */
  at(i: number, x: number, y: number, d: number, h: number, out: Spot): void;
}
/** `n`: how many points a row has at most. */
export type Paint = (n: number) => Painter;
/** Left, top, right, bottom; y down, 0 in the middle. */
export type Box = [number, number, number, number];

export interface Layer {
  /** Its patterns begin at the corner of an area this large. */
  w: number;
  h: number;
  /** Where something is drawn. */
  box: Box;
  /** x to the right, y DOWN, in units, 0 in the middle. */
  draw: (c: CanvasRenderingContext2D) => void;
  z: number;
  thick: number;
  /** How high it is (units) at this distance from the edge, and the highest it gets. */
  rise: (d: number) => number;
  top: number;
  paint: Paint;
  /** Points for each unit. */
  px: number;
  /** Chips and dents at the edge, in units. */
  rough?: number;
  seed?: number;
  /** Colour of its sides. */
  side: string;
  /** Its sides have only their colour, no pattern. */
  plain?: boolean;
  /** How strong its own light is. */
  glow?: number;
  /** Moved up by this much. */
  up?: number;
  /** Here the drawing's own colours stay (emoji). */
  pictures?: Box[];
}
/** A plain ball-like thing added to the same body. */
export interface Extra { shape: T.BufferGeometry; color: string; rough: number; metal: number; light: string; glow: number }

export interface Baked {
  body: T.BufferGeometry;
  map: T.DataTexture;
  /** Which way it leans (r, g), how rough it is (b) and how much metal (a). */
  form: T.DataTexture;
  light: T.DataTexture | null;
  /** The strongest light in it. */
  glow: number;
  /** All outlines, y up. */
  ways: P2[][];
  /** What the faces should measure and what their triangles do (for tests). */
  faces: { want: number; got: number }[];
}

/* ---------- colours ---------- */
const COLOR = new T.Color();
export const rgb = (c: string): P3 => { COLOR.set(c); return [COLOR.r, COLOR.g, COLOR.b]; };
export type P3 = [number, number, number];
const SRGB = (() => {
  const t = new Uint8Array(4097);
  for (let i = 0; i < t.length; i++) { const v = i / 4096; t[i] = Math.min(255, 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); }
  return t;
})();
const srgb = (v: number) => SRGB[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0];
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

/* ---------- from a drawing to distances ---------- */
/** How much of each point is drawn. */
export function opacity(d: Uint8ClampedArray): Uint8Array {
  const a = new Uint8Array(d.length / 4);
  for (let i = 0, k = 3; i < a.length; i++, k += 4) a[i] = d[k];
  return a;
}
// (The loops over points are plain functions of their own, called from the ones that pause: browsers make those much faster.)
/** How much is drawn around each point, in this row. */
function around(out: Uint32Array, a: Uint8Array, w: number, h: number, R: number) {
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -R, i = y * w - R; x < w; x++, i++) {
      if (x + R < w) s += a[i + R];
      if (x - R - 1 >= 0) s -= a[i - R - 1];
      if (x >= 0) out[i] = s;
    }
  }
}
/** Broken edges: the shape is looked up a little beside where it is. Only near an edge does that change anything. */
function* chip(a: Uint8Array, w: number, h: number, P: number, X: number, Y: number, rough: number, seed: number): Work<Uint8Array> {
  const k = rough * P;
  const R = Math.ceil(k * 1.85) + 1;
  const across = new Uint32Array(w * h);
  around(across, a, w, h, R);
  yield;
  // (Nothing and everything around it mean no edge.)
  const all = 255 * (2 * R + 1) ** 2;
  const sum = new Uint32Array(w);
  const out = new Uint8Array(a);
  const cells = new Cells(seed + 20, (X / P) * 7, (Y / P) * 7, ((X + w) / P) * 7, ((Y + h) / P) * 7);
  const row = (y: number) => {
    for (let x = 0; x < w; x++) {
      if (y + R < h) sum[x] += across[(y + R) * w + x];
      if (y - R - 1 >= 0) sum[x] -= across[(y - R - 1) * w + x];
    }
    if (y < 0) return;
    const v = (y + Y) / P;
    for (let x = 0; x < w; x++) {
      if (sum[x] === 0 || sum[x] === all) continue;
      const u = (x + X) / P;
      cells.find(u * 7, v * 7);
      const big = cells.id > 0.72 ? 1.5 : 0.35;
      const i = Math.round(x + (noise(u * 11, v * 11, seed + 3) - 0.5) * 2 * k * big + (noise(u * 34, v * 34, seed + 4) - 0.5) * k * 0.7);
      const j = Math.round(y + (noise(u * 11, v * 11, seed + 6) - 0.5) * 2 * k * big + (noise(u * 34, v * 34, seed + 7) - 0.5) * k * 0.7);
      out[y * w + x] = a[clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1)];
    }
  };
  for (let y = -R; y < h; y++) {
    row(y);
    if (y % 16 === 15) yield;
  }
  return soften(out, w, h);
}
/** A little softer. */
function soften(a: Uint8Array, w: number, h: number): Uint8Array {
  const soft = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const edge = a[i - 1] + a[i + 1] + a[i - w] + a[i + w];
      const far = a[i - w - 1] + a[i - w + 1] + a[i + w - 1] + a[i + w + 1];
      soft[i] = a[i] * 0.2725 + edge * 0.1248 + far * 0.0571 + 0.5;
    }
  return soft;
}

/** How far it is to the edge in each column. */
function columns(a: Uint8Array, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) g[i] = a[i] < 128 ? 0 : y ? g[i - w] + 1 : 1e5;
  for (let i = w * (h - 1) - 1; i >= 0; i--) if (g[i] > g[i + w] + 1) g[i] = g[i + w] + 1;
  return g;
}
/** How far each point inside is from the edge, in points (exact). */
function* distances(a: Uint8Array, w: number, h: number): Work<Float32Array> {
  const out = new Float32Array(w * h);
  const g = columns(a, w, h);
  yield;
  // Along the rows, from one free stretch to the next: the lowest of the curves standing on each point.
  const at = new Int32Array(w + 1);
  const base = new Float64Array(w + 1);
  const from = new Float64Array(w + 2);
  const row = (r: number) => {
    for (let x = 0; x < w; x++) {
      if (g[r + x] === 0) continue;
      const start = x ? x - 1 : 0;
      let end = x;
      while (end < w && g[r + end] > 0) end++;
      const last = Math.min(end, w - 1);
      let k = 0;
      at[0] = start;
      base[0] = g[r + start] * g[r + start];
      from[0] = -Infinity;
      for (let q = start + 1; q <= last; q++) {
        const f = g[r + q] * g[r + q];
        let s = (f + q * q - base[k] - at[k] * at[k]) / (2 * (q - at[k]));
        while (s <= from[k]) { k--; s = (f + q * q - base[k] - at[k] * at[k]) / (2 * (q - at[k])); }
        k++;
        at[k] = q;
        base[k] = f;
        from[k] = s;
      }
      from[k + 1] = Infinity;
      for (let q = x, j = 0; q < end; q++) {
        while (from[j + 1] < q) j++;
        const f = (q - at[j]) * (q - at[j]) + base[j];
        out[r + q] = Math.max(0.05, Math.sqrt(f) - 0.5 + (f < 2.5 ? a[r + q] / 255 - 0.5 : 0));
      }
      x = end;
    }
  };
  for (let y = 0; y < h; y++) {
    row(y * w);
    if (y % 48 === 47) yield;
  }
  return out;
}

/* ---------- side by side in one picture ---------- */
/** Room around each part, so that they don't run into each other when they are seen small. */
const ROOM = 6;
export function pack(sizes: { w: number; h: number }[], room = ROOM): { at: P2[]; w: number; h: number } {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || a - b);
  const widest = Math.max(...sizes.map((s) => s.w)) + room;
  const area = sizes.reduce((s, q) => s + (q.w + room) * (q.h + room), 0);
  let best: { at: P2[]; w: number; h: number } | null = null;
  for (let t = 0; t < 14; t++) {
    const W = Math.ceil(Math.max(widest, Math.sqrt(area) * (0.9 + t * 0.09)));
    const at: P2[] = [];
    // Shelves; a part may also lie on a shorter one below another.
    const shelves: { y: number; h: number; x: number }[] = [];
    let y = 0;
    let right = 0;
    for (const i of order) {
      const [w, h] = [sizes[i].w + room, sizes[i].h + room];
      let s = shelves.find((q) => q.h >= h && q.x + w <= W);
      if (!s) { shelves.push((s = { y, h, x: 0 })); y += h; }
      at[i] = [s.x, s.y];
      s.x += w;
      right = Math.max(right, s.x);
    }
    if (!best || right * y < best.w * best.h) best = { at, w: right, h: y };
  }
  return { at: best!.at, w: Math.ceil(best!.w / 4) * 4, h: Math.ceil(best!.h / 4) * 4 };
}

const picture = (data: Uint8Array, w: number, h: number, color: boolean) => {
  const t = new T.DataTexture(data, w, h);
  t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
};

/** `fine`: 1 = lights as sharp as the rest, 0.5 = half as sharp. */
export function* bake(layers: Layer[], extras: Extra[] = [], fine: 1 | 0.5 = 1): Work<Baked> {
  const glow = Math.max(0, ...layers.map((l) => l.glow ?? 0), ...extras.map((e) => e.glow));
  const parts = layers.map((l) => {
    const P = l.px;
    // (Broken edges reach a little further.)
    const more = 4 + Math.ceil((l.rough ?? 0) * P * 1.85);
    const X = Math.floor((l.box[0] + l.w / 2) * P) - more;
    const Y = Math.floor((l.box[1] + l.h / 2) * P) - more;
    return { X, Y, w: Math.ceil((l.box[2] + l.w / 2) * P) + more - X, h: Math.ceil((l.box[3] + l.h / 2) * P) + more - Y };
  });
  // (One plain patch for plain sides and one for each extra.)
  const atlas = pack([...parts, { w: 8, h: 8 }, ...extras.map(() => ({ w: 8, h: 8 }))]);
  const { w: AW, h: AH } = atlas;
  const col = new Uint8Array(AW * AH * 4);
  const form = new Uint8Array(AW * AH * 4);
  const [LW, LH] = [AW * fine, AH * fine];
  const light = glow ? new Uint8Array(LW * LH * 4) : null;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const tint: number[] = [];
  const idx: number[] = [];
  const ways: P2[][] = [];
  const faces: Baked["faces"] = [];

  const patch = (n: number, c: P3, rough: number, metal: number, e: P3): P2 => {
    const [x, y] = atlas.at[parts.length + n];
    for (let b = 0; b < 8; b++) for (let a = 0; a < 8; a++) {
      const k = ((y + b) * AW + x + a) * 4;
      col.set([srgb(c[0]), srgb(c[1]), srgb(c[2]), 255], k);
      form.set([128, 128, 255 * rough, 255 * metal], k);
      if (light) light.set([srgb(e[0]), srgb(e[1]), srgb(e[2]), 255], ((((y + b) * fine) | 0) * LW + (((x + a) * fine) | 0)) * 4);
    }
    return [(x + 4) / AW, (y + 4) / AH];
  };
  const white = patch(0, [1, 1, 1], 1, 1, [0, 0, 0]);

  yield;
  for (const [n, o] of layers.entries()) {
    const { X, Y, w, h } = parts[n];
    const P = o.px;
    const c = context(w, h);
    c.translate((o.w / 2) * P - X, (o.h / 2) * P - Y);
    c.scale(P, P);
    c.fillStyle = c.strokeStyle = "#fff";
    c.lineJoin = "round";
    o.draw(c);
    yield;
    const drawn = c.getImageData(0, 0, w, h).data;
    // (Its memory is free at once, not some time later.)
    c.canvas.width = c.canvas.height = 0;
    let alpha: Uint8Array = opacity(drawn);
    yield;
    if (o.rough) alpha = yield* chip(alpha, w, h, P, X, Y, o.rough, o.seed ?? 1);
    const d = yield* distances(alpha, w, h);

    const hi = new Float32Array(w * h);
    const near = new Uint8Array(w * h);
    const spot: Spot = { r: 0, g: 0, b: 0, rough: 0.5, metal: 0, er: 0, eg: 0, eb: 0, up: 0 };
    const paint = o.paint(w);
    const [x0, dx] = [(X + 0.5) / P - o.w / 2, 1 / P];
    const [ax, ay] = atlas.at[n];
    const power = glow ? (o.glow ?? 0) / glow : 0;
    const part = fine * fine;
    const mean = new Float64Array(6);
    const { rise, top, pictures } = o;
    const inPicture = (u: number, v: number) => !!pictures?.some((q) => u >= q[0] && u <= q[2] && v >= q[1] && v <= q[3]);
    /** Height, colour and light of a row; a little over the edge too. */
    const colours = (y: number) => {
      const r = y * w;
      let first = -1;
      let last = -1;
      for (let x = 3, i = r + 3; x < w - 3; x++, i++)
        if (d[i] > 0 || d[i - 3] > 0 || d[i + 3] > 0 || d[i - 3 * w] > 0 || d[i + 3 * w] > 0) {
          near[i] = 1;
          if (first < 0) first = x;
          last = x;
        }
      if (first < 0) return;
      const v = o.h / 2 - (Y + y + 0.5) / P;
      const line = ((ay + h - 1 - y) * AW + ax) * 4;
      const glowLine = (((ay + h - 1 - y) * fine) | 0) * LW;
      // In stretches: between two letters there is nothing to do.
      for (let a = first; a <= last; ) {
        let b = a;
        for (let x = a; x <= last && x - b < 24; x++) if (near[r + x]) b = x;
        paint.row?.(a, b + 1, x0, dx, v);
        for (let x = a; x <= b; x++) {
          const i = r + x;
          if (!near[i]) continue;
          const u = x0 + x * dx;
          const far = d[i] * dx;
          const k = line + x * 4;
          spot.rough = 0.5;
          spot.metal = spot.er = spot.eg = spot.eb = spot.up = 0;
          if (pictures && drawn[i * 4 + 3] > 0 && inPicture(u, -v)) {
            hi[i] = Math.min(far, 0.035) * 0.9;
            spot.r = LINEAR[drawn[i * 4]];
            spot.g = LINEAR[drawn[i * 4 + 1]];
            spot.b = LINEAR[drawn[i * 4 + 2]];
            spot.rough = 0.36;
          } else {
            const up = rise(far);
            paint.at(x, u, v, far, clamp(up / top), spot);
            hi[i] = up + spot.up;
          }
          mean[0] += col[k] = srgb(spot.r);
          mean[1] += col[k + 1] = srgb(spot.g);
          mean[2] += col[k + 2] = srgb(spot.b);
          mean[3] += form[k + 2] = 255 * clamp(spot.rough, 0.03);
          mean[4] += form[k + 3] = 255 * clamp(spot.metal);
          mean[5]++;
          if (power && light && spot.er + spot.eg + spot.eb > 0) {
            const q = (glowLine + (((ax + x) * fine) | 0)) * 4;
            light[q] += srgb(spot.er * power) * part;
            light[q + 1] += srgb(spot.eg * power) * part;
            light[q + 2] += srgb(spot.eb * power) * part;
          }
        }
        a = b + 1;
        while (a <= last && !near[r + a]) a++;
      }
    };
    for (let y = 3; y < h - 3; y++) {
      colours(y);
      if (y % 8 === 7) yield;
    }

    const rest = mean.map((s) => s / (mean[5] || 1));
    /** Which way a row leans. Beside it: its own middle colour, so that no light line appears around it when it is seen small. */
    const leans = (y: number) => {
      for (let x = 0, i = y * w, k = ((ay + h - 1 - y) * AW + ax) * 4; x < w; x++, i++, k += 4) {
        col[k + 3] = 255;
        if (!near[i]) {
          col[k] = rest[0]; col[k + 1] = rest[1]; col[k + 2] = rest[2];
          form[k] = form[k + 1] = 128; form[k + 2] = rest[3]; form[k + 3] = rest[4];
          continue;
        }
        let gx = 0;
        let gy = 0;
        if (d[i] > 0) {
          // (Over the edge there is nothing to lean to.)
          const own = hi[i];
          gx = (((d[i + 1] > 0 ? hi[i + 1] : own) - (d[i - 1] > 0 ? hi[i - 1] : own)) * P) / 2;
          gy = (((d[i - w] > 0 ? hi[i - w] : own) - (d[i + w] > 0 ? hi[i + w] : own)) * P) / 2;
        }
        const l = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
        form[k] = 128 - gx * l;
        form[k + 1] = 128 - gy * l;
      }
    };
    for (let y = 0; y < h; y++) {
      leans(y);
      if (y % 48 === 47) yield;
    }
    yield;

    // Its body: the front is the outline itself (moved inwards, a rough outline would cross itself), the sides go straight back.
    const loops = yield* outlines(alpha, w, h);
    yield;
    const outer = loops.filter((q) => areaOf(q) > 0).map((q) => ({ q, holes: [] as P2[][], size: areaOf(q) }));
    for (const q of loops) if (areaOf(q) < 0) outer.filter((a) => holds(a.q, q[0])).sort((a, b) => a.size - b.size)[0]?.holes.push(q);
    const side = rgb(o.side);
    const [low, high] = [o.z, o.z + o.thick];
    const lift = o.up ?? 0;
    const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, t: P3, u: number, v: number) => {
      pos.push(x, y + lift, z); nrm.push(nx, ny, nz); tint.push(t[0], t[1], t[2]); uv.push(u, v);
      return pos.length / 3 - 1;
    };
    const ONE: P3 = [1, 1, 1];
    // From points of the drawing to units and to the place in the picture.
    const ux = (x: number) => (x + 0.5 + X) / P - o.w / 2;
    const uy = (y: number) => o.h / 2 - (Y + 0.5 - y) / P;
    const tx = (x: number) => (ax + (x + o.w / 2) * P - X) / AW;
    const ty = (y: number) => (ay + h - ((o.h / 2 - y) * P - Y)) / AH;
    for (const a of outer) {
      const flat: P2[] = [];
      const v2: T.Vector2[][] = [];
      for (const pts of [a.q, ...a.holes]) {
        const q = pts.map(([x, y]): P2 => [ux(x), uy(y)]);
        ways.push(lift ? q.map(([x, y]): P2 => [x, y + lift]) : q);
        flat.push(...q);
        v2.push(q.map(([x, y]) => new T.Vector2(x, y)));
        // The sides take their colour from just inside the edge.
        const post = (p: P2, f: P2) => {
          const t: P2 = o.plain ? white : [tx(p[0] - f[0] * 0.01), ty(p[1] - f[1] * 0.01)];
          const first = put(p[0], p[1], low, f[0], f[1], 0, side, t[0], t[1]);
          put(p[0], p[1], high, f[0], f[1], 0, side, t[0], t[1]);
          return first;
        };
        const posts = corners(q, 0.72).map((e, i) => { const before = post(q[i], e.before); return [before, e.before === e.after ? before : post(q[i], e.after)]; });
        posts.forEach((e, i) => { const [A, B] = [e[1], posts[(i + 1) % posts.length][0]]; idx.push(A, B, B + 1, A, B + 1, A + 1); });
      }
      const first = pos.length / 3;
      for (const [x, y] of flat) put(x, y, high, 0, 0, 1, ONE, tx(x), ty(y));
      let got = 0;
      for (const [i, j, k] of T.ShapeUtils.triangulateShape(v2[0], v2.slice(1))) {
        idx.push(first + i, first + j, first + k);
        got += ((flat[j][0] - flat[i][0]) * (flat[k][1] - flat[i][1]) - (flat[k][0] - flat[i][0]) * (flat[j][1] - flat[i][1])) / 2;
      }
      faces.push({ want: [a.q, ...a.holes].reduce((s, q) => s + areaOf(q), 0) / P / P, got });
      yield;
    }
  }

  for (const [n, e] of extras.entries()) {
    const at = patch(n + 1, [1, 1, 1], e.rough, e.metal, rgb(e.light).map((v) => (glow ? (v * e.glow) / glow : 0)) as P3);
    const [p, q, i] = [e.shape.attributes.position, e.shape.attributes.normal, e.shape.index!];
    const c = rgb(e.color);
    const first = pos.length / 3;
    for (let k = 0; k < p.count; k++) { pos.push(p.getX(k), p.getY(k), p.getZ(k)); nrm.push(q.getX(k), q.getY(k), q.getZ(k)); tint.push(...c); uv.push(...at); }
    for (let k = 0; k < i.count; k++) idx.push(first + i.getX(k));
    e.shape.dispose();
  }
  const body = new T.BufferGeometry();
  body.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  body.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3));
  body.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  body.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
  body.setIndex(idx);
  if (pos.length) body.computeBoundingSphere();
  return { body, map: picture(col, AW, AH, true), form: picture(form, AW, AH, false), light: light && picture(light, LW, LH, true), glow, ways, faces };
}

/* ---------- its material ---------- */
let mirrored: T.DataTexture | null = null;
/** A dark hall with soft white lamps, for metal to mirror: gold stays gold, whatever colours the reel has. */
export function* hall(): Work<T.DataTexture> {
  const [w, h] = [256, 128];
  const lamps: [number, number, number, number, number, P3][] = [[0.3, 0.72, 0.1, 0.09, 9, [1, 0.97, 0.92]], [0.62, 0.66, 0.05, 0.16, 6, [0.92, 0.96, 1]], [0.44, 0.3, 0.16, 0.04, 1.6, [1, 0.9, 0.78]], [0.95, 0.6, 0.08, 0.2, 4, [1, 1, 1]], [0.1, 0.5, 0.03, 0.2, 4, [1, 0.96, 0.9]]];
  // (Half numbers: many phones can't blend between whole ones.)
  const d = new Uint16Array(w * h * 4);
  const row = (y: number) => {
    const v = (y + 0.5) / h;
    const sky = v > 0.5 ? 0.1 + 0.75 * ((v - 0.5) * 2) ** 1.2 : 0.1 + 0.28 * (0.5 - v);
    const here = lamps.filter(([, b, , ry]) => Math.abs(v - b) / ry < 1.1);
    const c = [0, 0, 0];
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      c[0] = c[1] = sky;
      c[2] = sky * 1.03;
      for (const [a, b, rx, ry, p, k] of here) {
        const side = Math.min(Math.abs(u - a), 1 - Math.abs(u - a)) / rx;
        if (side < 1.1) for (let i = 0; i < 3; i++) c[i] += p * (1 - step(0.6, 1.1, Math.max(side, Math.abs(v - b) / ry))) * k[i];
      }
      const at = (y * w + x) * 4;
      for (let i = 0; i < 3; i++) d[at + i] = T.DataUtils.toHalfFloat(c[i]);
      d[at + 3] = 15360;
    }
  };
  for (let y = 0; y < h && !mirrored; y++) {
    row(y);
    if (y % 16 === 15) yield;
  }
  if (!mirrored) {
    mirrored = new T.DataTexture(d, w, h, T.RGBAFormat, T.HalfFloatType);
    mirrored.mapping = T.EquirectangularReflectionMapping;
    mirrored.magFilter = mirrored.minFilter = T.LinearFilter;
    mirrored.needsUpdate = true;
  }
  return mirrored;
}
const dark = (() => {
  let t: T.DataTexture | null = null;
  return () => {
    if (!t) { t = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; }
    return t;
  };
})();

const FREE: T.MeshStandardMaterial[] = [];
/** Always the same shader, and used again and again: only the first title has to wait for it. Give it back with `freeMaterial`. */
export function bakedMaterial(b: Baked): T.MeshStandardMaterial {
  const old = FREE.pop();
  if (old) return Object.assign(old, { roughnessMap: b.map, normalMap: b.form, emissiveMap: b.light ?? dark() });
  // (The colours are in the place for roughness: three's shadow pass would hold on to a `map` and load it again after it is freed.)
  const m = new T.MeshStandardMaterial({ roughnessMap: b.map, normalMap: b.form, emissiveMap: b.light ?? dark(), emissive: 0xffffff, roughness: 1, metalness: 1, vertexColors: true, shadowSide: T.FrontSide, envMap: finish(hall()), envMapIntensity: 1.25 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace("#include <map_fragment>", "diffuseColor.rgb *= texture2D(roughnessMap, vNormalMapUv).rgb;")
      .replace("#include <roughnessmap_fragment>", "vec4 form = texture2D(normalMap, vNormalMapUv);\nfloat roughnessFactor = roughness * form.b;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * form.a;")
      .replace("#include <normal_fragment_maps>", "vec3 lean = vec3(form.rg * 2.0 - 1.0, 0.0);\nlean.z = sqrt(saturate(1.0 - dot(lean.xy, lean.xy)));\nnormal = normalize(tbn * lean);");
  };
  m.customProgramCacheKey = () => "wall-title";
  return m;
}
export function freeMaterial(m: T.MeshStandardMaterial) {
  m.roughnessMap = m.normalMap = m.emissiveMap = dark();
  FREE.push(m);
}
