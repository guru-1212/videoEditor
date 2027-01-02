/**
 * The little batters of a "Beat Steps" reel, drawn in the 3D scene: figures on round stands that hit the
 * ball with a bat. How they move is in toy-pose.ts. Here is what they look like: a CHARACTER (head, body,
 * clothes, hands, its own colours) is hung on the shared bones; the bat and the stand are the same for all.
 *
 * All figures of a reel are drawn together: every part is one InstancedMesh, however many figures there are.
 * A figure that faces left is a mirror picture: its parts are the same on both sides, so each part only
 * moves and turns, and nothing is ever drawn inside out.
 */
import * as T from "three";
import { finish, type Work } from "../names/work";
import { batAt, bonesAt, inScene, onBone, RIG, type Bone, type BoneName, type Bones, type Toy, type V3 } from "@/lib/engine/beat-steps-toy-pose";
import { glass, KINDS, patternWork, soft, TILE, type Stuff } from "./stuff";
import { softDot } from "@/lib/client/steps-3d/textures";
import { WALL3 } from "@/lib/engine/beat-steps-3d";
import type { Rgb } from "@/lib/engine/beat-steps-ball";
import { figureOf, SHARED_SLOTS, type Choice, type Slots } from "@/lib/engine/beat-steps-figures";

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/* ------------------------------------------------------------------ */
/* Colours                                                              */
/* ------------------------------------------------------------------ */

/** The colours of the n-th figure. `theme`: the reel's own colour, one more of the mixed clothes. */
export function coloursOf(slots: Slots, choice: Choice, n: number, theme?: string): Record<string, T.Color> {
  const made: Record<string, T.Color> = {};
  const get = (id: string): T.Color => {
    if (made[id]) return made[id];
    const s = slots[id];
    const v = choice[id] ?? s.value;
    const c = (made[id] = new T.Color());
    if (v.startsWith("like ") && slots[v.slice(5)]) return c.copy(get(v.slice(5))).multiplyScalar(s.dark ?? 1);
    if (v !== "mixed") return c.set(v);
    const list = [...(s.mixed ?? ["#c9b79c"]), ...(theme && id === "shirt" ? [theme] : [])];
    // All others come before one comes again: neighbours never look the same.
    const step = list.length % 2 ? 2 : 1;
    return c.set(list[(n * step + id.length) % list.length]);
  };
  Object.keys(slots).forEach(get);
  return made;
}

/* ------------------------------------------------------------------ */
/* Modelling                                                            */
/* ------------------------------------------------------------------ */

/** How a piece is painted. */
export interface Paint {
  /** Which of the part's three colours it takes (see Part.slots): 1, 2 or 3; 0 = only its own. */
  slot?: 0 | 1 | 2 | 3;
  /** Its own colour; it is multiplied with the slot's. */
  c?: string | readonly [number, number, number];
  /** 0..1: how much of the wood's grain is seen, and how shiny it is. */
  grain?: number;
  gloss?: number;
  /** What it feels like (see toy-stuff.ts); missing = smooth. Only for characters with `soft`. */
  stuff?: Stuff;
  /** It shines by itself, 0..1. In a part of glass: how solid it is. */
  light?: number | ((x: number, y: number, z: number) => number);
  /** 0..1 at a place of the part: soft shade in corners, baked in. */
  shade?(x: number, y: number, z: number): number;
}
type Point = readonly [number, number, number];

/** One part, built up piece by piece. */
export class Clay {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private how: number[] = [];
  private feel: number[] = [];
  private idx: number[] = [];
  private base: T.Matrix4 | null = null;

  /** `q`: how fine it is, 1 = normal. */
  constructor(private q = 1) {}

  /** Everything made in `f` has so many times as many points to each side. */
  finer(k: number, f: () => void): this {
    this.q *= k;
    f();
    this.q /= k;
    return this;
  }

  /** Everything made in `f` is moved, turned or made larger by `m`. */
  within(m: T.Matrix4, f: () => void): this {
    const was = this.base;
    this.base = was ? was.clone().multiply(m) : m;
    f();
    this.base = was;
    return this;
  }

  /** A surface from a formula. `round`: its left and right side meet. */
  grid(nu: number, nv: number, f: (u: number, v: number) => Point, paint: Paint, o: { round?: boolean; move?: T.Matrix4; tone?: (u: number, v: number) => Point; lie?: boolean; exact?: boolean } = {}): this {
    if (!o.exact) [nu, nv] = [Math.max(3, Math.round(nu * this.q)), Math.max(1, Math.round(nv * this.q))];
    const g = new T.BufferGeometry();
    const p: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        p.push(...f(i / nu, j / nv));
        if (i < nu && j < nv) {
          const a = j * (nu + 1) + i;
          idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
        }
      }
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    if (o.round)
      for (let j = 0; j <= nv; j++) {
        const [a, b] = [j * (nu + 1), j * (nu + 1) + nu];
        const v = new T.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
        n.setXYZ(a, v.x, v.y, v.z);
        n.setXYZ(b, v.x, v.y, v.z);
      }
    // Cloth and fur: the pattern goes round in whole pieces, as large everywhere as its tile.
    const tile = paint.stuff ? TILE[paint.stuff] : 0;
    const way = (n: number, a: (i: number) => number, b: (i: number) => number) => {
      let l = 0;
      for (let i = 0; i < n; i++) l += Math.hypot(p[a(i)] - p[b(i)], p[a(i) + 1] - p[b(i) + 1], p[a(i) + 2] - p[b(i) + 2]);
      return l;
    };
    const mid = Math.round(nv * 0.55) * (nu + 1);
    const wide = tile && Math.max(1, Math.round(way(nu, (i) => (mid + i) * 3, (i) => (mid + i + 1) * 3) / tile));
    const long = tile && way(nv, (j) => j * (nu + 1) * 3, (j) => (j + 1) * (nu + 1) * 3) / tile;
    if (o.move) g.applyMatrix4(o.move);
    if (this.base) g.applyMatrix4(this.base);
    const first = this.pos.length / 3;
    const at = g.attributes.position;
    const c = new T.Color();
    if (typeof paint.c === "string") c.set(paint.c);
    else if (paint.c) c.setRGB(...paint.c);
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      this.pos.push(x, y, z);
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      // The grain runs up, or from left to right through something that lies.
      if (tile) this.uv.push(((i % (nu + 1)) / nu) * wide, (Math.floor(i / (nu + 1)) / nv) * long);
      else if (o.lie) this.uv.push(z * 1.3 + y * 0.8 + 0.37, x * 0.55 + 0.5);
      else this.uv.push(0.5 + x * 1.15 + z * 0.55, 0.5 + y * 0.9);
      const s = paint.shade?.(x, y, z) ?? 1;
      const own = o.tone?.((i % (nu + 1)) / nu, Math.floor(i / (nu + 1)) / nv) ?? [1, 1, 1];
      this.col.push(c.r * s * own[0], c.g * s * own[1], c.b * s * own[2]);
      this.how.push(paint.slot ?? 0, paint.grain ?? 0, paint.gloss ?? 0);
      this.feel.push(paint.stuff ? KINDS[paint.stuff] : 0, typeof paint.light === "function" ? paint.light(x, y, z) : (paint.light ?? 0));
    }
    for (const i of idx) this.idx.push(first + i);
    g.dispose();
    return this;
  }
  /** Turned on a lathe: [radius, height] from below to above. */
  lathe(pts: readonly (readonly [number, number])[], seg: number, paint: Paint, o: { flat?: number; rows?: number; move?: T.Matrix4; lie?: boolean } = {}): this {
    // With `rows` a soft curve goes through the points, otherwise every point is a ring.
    const curve = o.rows ? new T.CatmullRomCurve3(pts.map(([r, y]) => new T.Vector3(r, y, 0)), false, "centripetal").getPoints(Math.max(3, Math.round(o.rows * this.q))).map((v) => [v.x, v.y] as const) : pts;
    const n = curve.length - 1;
    return this.grid(Math.max(5, Math.round(seg * this.q)), n, (u, v) => {
      const [r, y] = curve[Math.round(v * n)];
      const k = Math.max(0.0004, r);
      return [Math.sin(u * TAU) * k, y, Math.cos(u * TAU) * k * (o.flat ?? 1)];
    }, paint, { round: true, move: o.move, lie: o.lie, exact: true });
  }
  ball(at: Point, size: Point, seg: number, rows: number, paint: Paint, turn?: T.Euler): this {
    const move = new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(turn ?? new T.Euler()), new T.Vector3(1, 1, 1));
    return this.grid(seg, rows, (u, v) => {
      const b = v * Math.PI;
      return [Math.sin(u * TAU) * Math.sin(b) * size[0], -Math.cos(b) * size[1], Math.cos(u * TAU) * Math.sin(b) * size[2]];
    }, paint, { round: true, move });
  }
  /** A ring that lies flat round the y axis. */
  ring(r: number, thick: number, y: number, seg: number, sides: number, paint: Paint, flat = 1): this {
    return this.grid(seg, sides, (u, v) => {
      const a = v * TAU;
      const k = r - Math.cos(a) * thick;
      return [Math.sin(u * TAU) * k, y - Math.sin(a) * thick, Math.cos(u * TAU) * k * flat];
    }, paint, { round: true });
  }
  /** A round bar along a line. */
  bar(pts: readonly Point[], r: number, seg: number, sides: number, paint: Paint, closed = false): this {
    const c = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)), closed, "centripetal");
    const n = Math.max(2, Math.round(seg * this.q));
    const frames = c.computeFrenetFrames(n, closed);
    const at = Array.from({ length: n + 1 }, (_, i) => c.getPointAt(i / n));
    return this.grid(Math.max(4, sides), n, (u, v) => {
      const i = Math.round(v * n);
      const [s, k] = [Math.sin(u * TAU) * r, Math.cos(u * TAU) * r];
      const [a, b] = [frames.normals[i], frames.binormals[i]];
      return [at[i].x + a.x * k + b.x * s, at[i].y + a.y * k + b.y * s, at[i].z + a.z * k + b.z * s];
    }, paint, { round: true, exact: true });
  }
  /**
   * Hairs on a surface from a formula (the same as for `grid`): each is one pointed triangle that lies along
   * the surface, downwards. They make the soft edge of fur. Always the same ones: nothing is left to chance.
   */
  hairs(n: number, f: (u: number, v: number) => Point, paint: Paint, o: { long?: number; wide?: number; lift?: number; part?: readonly [number, number]; skip?(x: number, y: number, z: number): boolean; tone?(x: number, y: number, z: number): Point } = {}): this {
    const { long = 0.05, wide = 0.022, lift = 0.5 } = o;
    const [from, to] = o.part ?? [0.02, 0.98];
    const c = new T.Color(1, 1, 1);
    if (typeof paint.c === "string") c.set(paint.c);
    else if (paint.c) c.setRGB(...paint.c);
    const [P, U, V, N, D, S, Q] = Array.from({ length: 7 }, () => new T.Vector3());
    const chance = (i: number, k: number) => {
      const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const look = (i: number) => {
      // Spread evenly, without rows.
      const u = (i * 0.7548776662 + 0.13) % 1;
      const v = from + ((i * 0.569840291 + 0.37) % 1) * (to - from);
      P.set(...f(u, v));
      U.set(...f(u + 0.004, v)).sub(P);
      V.set(...f(u, v + 0.004)).sub(P);
      return N.crossVectors(U, V).length();
    };
    let most = 0;
    for (let i = 0; i < 60; i++) most = Math.max(most, look(i));
    const turn = this.base && new T.Matrix3().getNormalMatrix(this.base);
    for (let i = 0, made = 0; made < n && i < n * 12; i++) {
      // Fewer where the surface is small, so they are as close everywhere.
      if (look(i) < chance(i, 1) * most * 0.85 || o.skip?.(P.x, P.y, P.z)) continue;
      made++;
      N.normalize();
      D.copy(V).normalize().multiplyScalar(-1).addScaledVector(U.normalize(), (chance(i, 2) - 0.5) * 0.9).multiplyScalar(1 - lift).addScaledVector(N, lift).normalize();
      // Turned about its own length, so some are seen from every side.
      S.crossVectors(D, N).normalize().multiplyScalar(Math.cos((chance(i, 3) - 0.5) * 2.2)).addScaledVector(Q.crossVectors(D, S).normalize(), Math.sin((chance(i, 3) - 0.5) * 2.2));
      const l = long * (0.7 + 0.6 * chance(i, 4));
      const t = o.tone?.(P.x, P.y, P.z) ?? [1, 1, 1];
      const s = (paint.shade?.(P.x, P.y, P.z) ?? 1) * (0.95 + 0.1 * chance(i, 5));
      const shine = typeof paint.light === "function" ? paint.light(P.x, P.y, P.z) : (paint.light ?? 0);
      const first = this.pos.length / 3;
      for (const [side, up] of [[-1, 0], [1, 0], [0, 1]]) {
        Q.copy(P).addScaledVector(N, -0.004).addScaledVector(S, (side * wide) / 2).addScaledVector(D, up * l);
        if (this.base) Q.applyMatrix4(this.base);
        this.pos.push(Q.x, Q.y, Q.z);
        Q.copy(N).addScaledVector(D, up * 0.15);
        if (turn) Q.applyMatrix3(turn);
        Q.normalize();
        this.nor.push(Q.x, Q.y, Q.z);
        this.uv.push(0.5 + side * 0.05 + chance(i, 6), up * 0.2);
        const k = s * (up ? 1.08 : 0.9);
        this.col.push(c.r * t[0] * k, c.g * t[1] * k, c.b * t[2] * k);
        this.how.push(paint.slot ?? 0, 0, 0);
        this.feel.push(KINDS.fur, shine);
      }
      this.idx.push(first, first + 1, first + 2);
    }
    return this;
  }
  get triangles(): number {
    return this.idx.length / 3;
  }
  done(): T.BufferGeometry {
    const g = new T.BufferGeometry();
    for (const [name, list, n] of [["position", this.pos, 3], ["normal", this.nor, 3], ["uv", this.uv, 2], ["color", this.col, 3], ["how", this.how, 3], ["feel", this.feel, 2]] as const) g.setAttribute(name, new T.Float32BufferAttribute(list, n));
    g.setIndex(this.idx);
    return g;
  }
}

/** One part of a character: it goes along with these bones (both arms are the same part, twice). */
export interface Part {
  name: string;
  bones: readonly BoneName[];
  /** The colours of its pieces with slot 1, 2 and 3. */
  slots: readonly string[];
  /** Only for figures of this variant (see Character.variants). */
  only?: string;
  /** Glass, or wings: one can look through it, and it throws no shadow. */
  glass?: boolean;
  /** Always wood, whatever the figure is made of. */
  wood?: boolean;
  build(clay: Clay): void;
}

/**
 * What is different from one figure to another. Everything must be the same on its left and its right side
 * (x and -x), keep to the limits in notes.md, and be built in the space of its bones:
 * chest and hips: 0 is the middle of the hips, y up, z to the front. Head: 0 is its middle.
 * Arm, fore, thigh, shin: 0 is the upper joint, y goes on to the next one. Shoe: 0 is the ankle, z to the toes.
 */
export interface Character {
  id: string;
  name: string;
  slots: Slots;
  /** For example two kinds of hat; `choice.variant` may name one of them, otherwise they are mixed. */
  variants?: readonly string[];
  parts: readonly Part[];
  /** A hand closed round the handle: the handle is the y axis, the hand's middle 0. Its part has the slots `handSlots`. */
  hand(clay: Clay, at: T.Matrix4): void;
  /** Slots 1 and 2 of the hand; 3 is the grip of the bat. */
  handSlots: readonly [string, string];
  /** The slot of the bat's rubber grip. */
  grip: string;
  /** Cloth, fur, metal ...: its pieces may have `stuff` and `light`. */
  soft?: boolean;
  /** Light that it throws on the wall behind it: the colour of this slot, how high above its feet, how strong (0.05 = soft). */
  halo?: { slot: string; y: number; power: number };
  /** The box of head, body and stand, if it is larger than usual (metres of the figure): to each side, and up. */
  room?: { side: number; high: number };
}

/* ------------------------------------------------------------------ */
/* The wooden cricketer                                                  */
/* ------------------------------------------------------------------ */

const WOOD = { grain: 1, gloss: 0.35 } as const;
const PAINTED = { grain: 0.3, gloss: 0.45 } as const;
const HEAD = 0.252;

/** A place on the face: x and y from -1 to 1. */
const onFace = (x: number, y: number, k = 1): Point => [x * HEAD * k, y * HEAD * k, Math.sqrt(Math.max(0, 1 - x * x - y * y)) * HEAD * k * 0.97];

function face(c: Clay, brows: boolean) {
  // (What is under the hat isn't built.)
  c.lathe(Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - 0.64 * (i / 10)); return [Math.sin(a) * HEAD, Math.cos(a) * HEAD * 0.98] as const; }), 26, { slot: 1, ...WOOD, shade: (_x, y, z) => lerp(1, 0.62, smooth(0.02, 0.11, y)) * lerp(0.72, 1, smooth(-0.26, -0.17, y)) * (z > 0 ? 1 : 0.94) }, { flat: 0.97 });
  for (const s of [-1, 1]) {
    c.ball(onFace(s * 0.33, -0.02), [0.026, 0.034, 0.012], 9, 5, { c: "#1d1310", gloss: 1 }, new T.Euler(0.02, s * 0.33, 0));
    c.ball(onFace(s * 0.33 + 0.032, 0.035, 1.045), [0.0075, 0.0075, 0.004], 5, 3, { c: "#fffaf2", gloss: 0.5 });
    c.ball([s * HEAD * 0.98, -0.02, 0], [0.028, 0.05, 0.05], 8, 5, { slot: 1, ...WOOD });
    // A soft red cheek: it fades out into the wood.
    c.grid(12, 2, (u, v) => {
      const [a, r] = [u * TAU, (1 - v) * 0.19 + 0.001];
      return onFace(s * 0.56 + Math.cos(a) * r * 0.85, -0.27 + Math.sin(a) * r * 0.78, 1.002 + 0.01 * v);
    }, { slot: 1, grain: 0.7, gloss: 0.3 }, { round: true, exact: true, tone: (_u, v) => [1, lerp(0.97, 0.5, smooth(0, 0.6, v)), lerp(0.95, 0.42, smooth(0, 0.6, v))] });
    if (brows) c.bar([onFace(s * 0.43, 0.17, 1.005), onFace(s * 0.33, 0.215, 1.005), onFace(s * 0.23, 0.18, 1.005)], 0.0075, 4, 4, { c: "#3a241b", gloss: 0.3 });
  }
  c.ball(onFace(0, -0.12, 1.03), [0.027, 0.026, 0.026], 9, 5, { slot: 1, c: [1, 0.86, 0.78], ...WOOD });
  c.bar(Array.from({ length: 7 }, (_, i) => { const k = (i / 6) * 2 - 1; return onFace(k * 0.25, -0.375 + 0.095 * k * k, 1.004); }), 0.009, 8, 5, { c: "#8a3a2c", gloss: 0.5 });
}
function cap(c: Clay) {
  const [rx, ry, rz, cy] = [0.276, 0.242, 0.272, 0.1];
  c.grid(26, 9, (u, v) => {
    const a = u * TAU;
    // The last ring goes back inside, so there is no open edge.
    const p = Math.max(0.001, Math.min(1, v / 0.88) * Math.PI * 0.53);
    const seam = (1 - 0.02 * Math.exp(-((Math.sin(a * 3) / 0.22) ** 2)) * Math.sin(p)) * (v > 0.95 ? 0.9 : 1);
    const puff = 1 + 0.05 * Math.sin(p * 1.7);
    // From the top down the left and right sides change places.
    return [-Math.sin(a) * Math.sin(p) * rx * seam * puff, cy + Math.cos(p) * ry * seam, Math.cos(a) * Math.sin(p) * rz * seam * puff];
  }, { slot: 2, ...PAINTED }, { round: true });
  c.grid(12, 7, (u, v) => {
    const a = u * 2 - 1;
    const t = v * TAU;
    const d = (0.5 - 0.5 * Math.cos(t)) * 0.185 * Math.pow(Math.max(0, 1 - Math.abs(a) ** 2.4), 0.6);
    return [Math.sin(a) * (rx * 0.99 + d * 0.25), cy - 0.018 - d * 0.24 - (1 - Math.cos(a)) * 0.012 - Math.sin(t) * 0.008, Math.cos(a) * rz * 0.97 + d];
  }, { slot: 2, c: [0.86, 0.86, 0.86], ...PAINTED });
  c.ball([0, cy + ry, 0], [0.026, 0.014, 0.026], 8, 4, { slot: 3, ...PAINTED });
}
export function helmet(c: Clay) {
  const [rx, ry, rz, cy] = [0.29, 0.28, 0.287, 0.015];
  // How far down the shell goes: up at the brow, down over the ears and the neck.
  const low = (a: number) => {
    const k = Math.cos(a);
    return lerp(lerp(Math.PI * 0.69, Math.PI * 0.64, smooth(0.1, 0.9, -k)), Math.PI * 0.43, smooth(0.3, 0.66, k));
  };
  const at = (a: number, p: number, k = 1): Point => [Math.sin(a) * Math.sin(p) * rx * k, cy + Math.cos(p) * ry * k, Math.cos(a) * Math.sin(p) * rz * k];
  c.grid(26, 10, (u, v) => {
    const q = Math.min(1, v / 0.9);
    const [x, y, z] = at(-u * TAU, Math.max(0.001, q * low(u * TAU) - (v > 0.95 ? 0.12 : 0)), v > 0.95 ? 0.9 : 1);
    return [x, y, z];
  }, { slot: 2, ...PAINTED }, { round: true });
  c.bar(Array.from({ length: 26 }, (_, i) => { const a = (i / 26) * TAU; return at(a, low(a), 1.002); }), 0.0085, 26, 4, { slot: 3, ...PAINTED }, true);
  c.grid(12, 6, (u, v) => {
    const a = (u * 2 - 1) * 0.93;
    const t = v * TAU;
    const d = (0.5 - 0.5 * Math.cos(t)) * 0.15 * Math.pow(Math.max(0, 1 - Math.abs(a / 0.93) ** 2.6), 0.55);
    const b = at(a, low(a) - 0.02);
    return [b[0] + Math.sin(a) * d * 0.35, b[1] - d * 0.2 - 0.013 * (1 - Math.cos(a)) - Math.sin(t) * 0.006, b[2] + d];
  }, { slot: 2, c: [0.86, 0.86, 0.86], ...PAINTED });
  c.ball([0, cy + ry * 1.012, 0], [0.024, 0.012, 0.024], 8, 4, { slot: 3, ...PAINTED });
  for (const s of [-1, 1])
    for (const [a, p] of [[0.45, 0.9], [0.9, 1.0], [1.4, 1.02]]) {
      const q = at(s * a, p, 1.001);
      c.ball(q, [0.008, 0.03, 0.005], 5, 3, { c: "#15121a" }, new T.Euler(p - Math.PI / 2 + 0.15, s * a, 0, "YXZ"));
    }
  // The grille.
  const wire: Paint = { c: "#c9ad80", gloss: 0.7 };
  const bow = (y: number, x: number, z: number) => c.bar(Array.from({ length: 9 }, (_, i) => { const a = ((i / 8) * 2 - 1) * 1.42; return [Math.sin(a) * rx * x, y, Math.cos(a) * rz * z] as const; }), 0.0068, 9, 4, wire);
  bow(-0.1, 1.02, 1.22);
  bow(-0.17, 1, 1.23);
  bow(-0.235, 0.91, 1.15);
  for (const a of [-0.62, 0.62, -1.4, 1.4]) c.bar([[Math.sin(a) * rx * 1.02, -0.1 + (Math.abs(a) > 1 ? 0.08 : 0), Math.cos(a) * rz * 1.21], [Math.sin(a) * rx, -0.17, Math.cos(a) * rz * 1.23], [Math.sin(a) * rx * 0.91, -0.238, Math.cos(a) * rz * 1.15]], 0.0066, 3, 4, wire);
}

const ARM: Paint = { slot: 2, ...WOOD };
/** From a knee down, built standing on its ankle and then turned over. */
const DOWN = new T.Matrix4().makeRotationZ(Math.PI).setPosition(0, RIG.shin[1], 0);

export const WOODEN_CRICKETER: Character = {
  ...figureOf("wooden"),
  grip: "shoes",
  handSlots: ["trousers", "shoes"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["shirt", "trousers", "skin"],
      build(c) {
        c.lathe([[0.001, -0.1], [0.12, -0.095], [0.185, -0.06], [0.205, 0], [0.207, 0.03]], 22, { slot: 2, ...PAINTED, shade: (_x, y) => lerp(0.6, 1, smooth(-0.1, -0.03, y)) * lerp(1, 0.72, smooth(0, 0.03, y)) }, { flat: 0.84 });
        c.lathe([[0.19, 0.022], [0.215, 0.028], [0.2225, 0.045], [0.2225, 0.1], [0.215, 0.2], [0.198, 0.3], [0.168, 0.385], [0.12, 0.44], [0.07, 0.462]], 22, { slot: 1, ...PAINTED, shade: (_x, y) => lerp(1, 0.55, smooth(0.36, 0.46, y)) }, { flat: 0.84, rows: 9 });
        for (const y of [0.064, 0.092]) c.lathe([[0.222, y - 0.0085], [0.2285, y], [0.2215, y + 0.0085]], 22, { slot: 2, ...PAINTED }, { flat: 0.84 });
        c.ring(0.078, 0.02, 0.452, 18, 5, { slot: 2, ...PAINTED, shade: () => 0.9 });
        c.lathe([[0.06, 0.43], [0.06, 0.53]], 12, { slot: 3, ...WOOD, shade: () => 0.6 });
        for (const [y, r] of [[0.3, 0.198], [0.36, 0.179]]) c.ball([0, y, 0.84 * r + 0.002], [0.0125, 0.0125, 0.007], 6, 3, { slot: 2, ...PAINTED });
      },
    },
    { name: "head with cap", bones: ["head"], slots: ["skin", "hat", "trousers"], only: "cap", build: (c) => (face(c, false), cap(c)) },
    { name: "head with helmet", bones: ["head"], slots: ["skin", "hat", "trousers"], only: "helmet", build: (c) => (face(c, true), helmet(c)) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["shirt", "skin", "trousers"],
      build(c) {
        c.lathe([[0.001, -0.07], [0.046, -0.053], [0.068, -0.015], [0.068, 0.04], [0.066, 0.13], [0.062, 0.18], [0.045, 0.184]], 12, { slot: 1, ...PAINTED });
        c.ring(0.0595, 0.0085, 0.18, 12, 3, { slot: 3, ...PAINTED });
        c.lathe([[0.045, 0.17], [0.046, 0.23], [0.044, 0.285]], 10, { ...ARM, shade: (_x, y) => lerp(0.7, 1, smooth(0.18, 0.22, y)) });
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["shoes", "skin", "trousers"],
      build(c) {
        c.lathe([[0.001, -0.05], [0.034, -0.037], [0.05, -0.002], [0.044, 0.032], [0.042, 0.05], [0.045, 0.16]], 12, ARM);
        c.lathe([[0.042, 0.148], [0.053, 0.15], [0.057, 0.162], [0.057, 0.225], [0.052, 0.245], [0.03, 0.262]], 12, { slot: 1, ...PAINTED });
        c.ring(0.0555, 0.006, 0.157, 12, 3, { slot: 3, ...PAINTED });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["trousers"], build: (c) => void c.lathe([[0.001, -0.07], [0.06, -0.055], [0.086, 0], [0.088, 0.1], [0.08, 0.19], [0.066, 0.27], [0.03, 0.31]], 12, { slot: 1, ...PAINTED, shade: (_x, y) => lerp(0.62, 1, smooth(-0.02, 0.1, y)) }) },
    {
      name: "pad",
      bones: ["shinL", "shinR"],
      slots: ["trousers", "shoes"],
      build(c) {
        const len = RIG.shin[1];
        c.lathe([[0.045, -0.03], [0.064, 0.01], [0.078, len], [0.001, len + 0.05]], 10, { slot: 1, c: [0.9, 0.9, 0.9], ...PAINTED }, { move: DOWN });
        // The pad: ribs below, rolls at the knee.
        const rows = [0, 0.02, 0.06, 0.57, 0.605, 0.635, 0.69, 0.72, 0.75, 0.805, 0.835, 0.87, 0.95, 0.985, 1];
        c.grid(20, rows.length - 1, (u, j) => {
          const v = rows[Math.round(j * (rows.length - 1))];
          const a = (u * 2 - 1) * 1.6;
          // Its top is round: it goes down to the sides and leans on the knee.
          const top = smooth(0.8, 1, v);
          const fall = 0.2 * top * Math.abs(u * 2 - 1) ** 2.4;
          const ends = Math.sqrt(1 - (1 - Math.min(1, Math.min(v, 1 - v) / 0.06)) ** 2) * Math.sqrt(1 - (1 - Math.min(1, (Math.min(u, 1 - u) * 2) / 0.12)) ** 2);
          const knee = smooth(0.59, 0.61, v) * (1 - smooth(0.83, 0.86, v));
          const rib = lerp(0.62 + 0.38 * Math.abs(Math.cos(u * 5 * Math.PI)) ** 0.5, 0.66 + 0.5 * Math.abs(Math.sin(((v - 0.605) / 0.23) * 2 * Math.PI)) ** 0.7, knee);
          const k = lerp(0.064, 0.092, smooth(0, 0.7, v)) + 0.03 * ends * rib - 0.012 * top;
          return [Math.sin(a) * k, (v - fall) * len * 1.4, Math.cos(a) * k];
        }, { slot: 1, c: [1.05, 1.05, 1.05], ...PAINTED }, { move: DOWN, exact: true, tone: (u, j) => {
          const v = rows[Math.round(j * (rows.length - 1))];
          // The grooves are a little darker, as if light didn't reach them.
          const g = v < 0.59 ? lerp(0.72, 1, Math.abs(Math.cos(u * 5 * Math.PI)) ** 0.6) : v < 0.84 ? lerp(0.74, 1, Math.abs(Math.sin(((v - 0.605) / 0.23) * 2 * Math.PI)) ** 0.6) : 1;
          return [g, g, g * 0.99];
        } });
        c.grid(12, 3, (u, v) => {
          const [a, k] = [v * TAU, 0.083];
          const r = k - Math.cos(a) * 0.009;
          return [Math.sin(u * TAU) * r, len * 0.72 - Math.sin(a) * 0.014, Math.cos(u * TAU) * r];
        }, { slot: 2, ...PAINTED }, { round: true, move: DOWN });
      },
    },
    {
      name: "shoe",
      bones: ["shoeL", "shoeR"],
      slots: ["shoes"],
      build: (c) => void c.grid(14, 7, (u, v) => {
        const b = v * Math.PI;
        const y = -Math.cos(b);
        return [Math.sin(u * TAU) * Math.sin(b) * 0.078, -0.077 + 0.085 * (y < -0.25 ? -0.25 - (y + 0.25) * 0.04 : y), 0.045 + Math.cos(u * TAU) * Math.sin(b) * 0.13];
      }, { slot: 1, ...PAINTED, gloss: 0.6 }, { round: true }),
    },
  ],
  hand(c, move) {
    // A turned ball with a groove for each finger.
    c.grid(12, 12, (u, v) => {
      const y = v * 2 - 1;
      const r = 0.06 * Math.pow(Math.max(0.0001, 1 - Math.abs(y) ** 3.2), 0.42) * (1 - 0.13 * Math.abs(Math.cos(v * 4 * Math.PI)) ** 6 * smooth(0.02, 0.1, Math.min(v, 1 - v)));
      return [Math.sin(u * TAU) * r, y * 0.058, Math.cos(u * TAU) * r];
    }, { slot: 1, c: [1.05, 1.05, 1.05], ...PAINTED }, { round: true, move, exact: true, tone: (_u, v) => {
      const g = lerp(1, 0.74, Math.abs(Math.cos(v * 4 * Math.PI)) ** 6 * smooth(0.02, 0.1, Math.min(v, 1 - v)));
      return [g, g, g];
    } });
  },
};
/** All characters there are. */

/* ------------------------------------------------------------------ */
/* Bat and stand, the same for all                                      */
/* ------------------------------------------------------------------ */

const B = RIG.bat;
const handle = (who: Character): Part => ({
  name: "hands and handle",
  bones: ["bat"],
  slots: [...who.handSlots, who.grip],
  build(c) {
    c.lathe([[0.0165, -0.02], [0.017, 0.05]], 8, { c: "#b98a52", grain: 0.6, gloss: 0.3 });
    c.lathe([[0.016, 0.03], [0.021, 0.034], [0.021, B.top - 0.008], [0.016, B.top], [0.001, B.top + 0.002]], 8, { slot: 3, c: [1.3, 1.3, 1.3], gloss: 0.2 });
    for (const y of B.hands) who.hand(c, new T.Matrix4().makeTranslation(0, y, 0));
  },
});
/** The blade: 0 is where the handle goes in, the toe is at -RIG.bat.toe, and its face looks to +z. */
const BLADE: Part = {
  name: "blade",
  bones: ["bat"],
  slots: ["bat"],
  build(c) {
    const rows = [0, 0.012, 0.04, 0.1, 0.25, 0.42, 0.6, 0.76, 0.88, 0.94, 0.975, 1];
    // (More points where it is bent.)
    const round = [0.03, 0.18, 0.5, 0.82, 0.97, 1.03, 1.2, 1.5, 1.8, 1.97].map((v) => v * Math.PI);
    c.grid(round.length, rows.length - 1, (u, j) => {
      const v = rows[Math.round(j * (rows.length - 1))];
      const i = Math.round(u * round.length) % round.length;
      const a = round[i];
      const end = v < 0.05 ? Math.sqrt(Math.max(0, 1 - ((0.05 - v) / 0.05) ** 2)) : v > 0.94 ? Math.sqrt(Math.max(0, 1 - ((v - 0.94) / 0.06) ** 2)) : 1;
      const w = B.half * lerp(1, 0.34, smooth(0.9, 1, v)) * (v < 0.05 ? 0.72 + 0.28 * end : 1);
      const [k, s] = [Math.cos(a), Math.sin(a)];
      const x = -Math.sign(k) * Math.abs(k) ** 0.4 * w;
      const back = lerp(0.03, B.back, smooth(0, 0.35, v) * (1 - smooth(0.6, 1, v)));
      const e = Math.min(1, Math.abs(x) / w);
      const z = s > 0 ? B.face * Math.abs(s) ** 0.3 : -lerp(back, 0.014, e ** 1.3) * Math.abs(s) ** 0.3;
      return [x, lerp(-B.toe, 0.012, v), z * (0.3 + 0.7 * end)];
    }, { slot: 1, grain: 0.9, gloss: 0.3 }, { round: true, exact: true });
  },
};
const STAND: Part = {
  name: "stand",
  bones: ["stand"],
  slots: ["stand"],
  wood: true,
  build(c) {
    const S = RIG.stand;
    const flat = S.z / S.x;
    const feet = (x: number, _y: number, z: number) => RIG.feet.reduce((k, [fx, fz, deg]) => {
      const a = (deg * Math.PI) / 180;
      const [dx, dz] = [x - fx - Math.sin(a) * 0.045, z - fz - Math.cos(a) * 0.045];
      return k * (1 - 0.5 * Math.exp(-(dx * dx + dz * dz) / 0.011));
    }, 1);
    c.lathe([[0.001, -S.h], [S.x * 0.9, -S.h], [S.x * 0.975, -S.h * 0.88], [S.x, -S.h * 0.66], [S.x, -S.h * 0.34], [S.x * 0.972, -S.h * 0.1], [S.x * 0.91, 0], [S.x * 0.74, 0], [S.x * 0.56, 0], [S.x * 0.36, 0], [S.x * 0.16, 0], [0.001, 0]], 30, { slot: 1, grain: 1, gloss: 0.5, shade: (x, y, z) => (y > -0.005 ? feet(x, y, z) : y < -S.h * 0.8 ? 0.6 : 1) }, { flat, lie: true });
  },
};
/** It holds the stand: it goes down to the wall and ends in a round foot, so it stays behind the stand. 0 is where it begins. Built for a wall one metre (of the figure) behind, and stretched to where the wall is, see pinOf. */
const PIN: Part = {
  name: "pin",
  bones: ["stand"],
  slots: ["stand"],
  wood: true,
  build(c) {
    const drop = 0.34;
    const lay = new T.Matrix4().makeRotationX(-Math.PI / 2 - Math.atan2(drop, 1));
    c.lathe([[0.001, -0.06], [0.05, -0.05], [0.055, 0], [0.055, Math.hypot(1, drop)]], 10, { slot: 1, c: [0.8, 0.8, 0.8], grain: 0.8, gloss: 0.4, shade: (_x, _y, z) => (z > -0.25 ? 0.6 : 1) }, { move: lay, lie: true });
    c.lathe([[0.001, -0.05], [0.1, -0.05], [0.13, -0.045], [0.15, -0.025], [0.15, 0.02]], 14, { slot: 1, c: [0.8, 0.8, 0.8], grain: 0.8, gloss: 0.4 }, { move: new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -drop, -1), lie: true });
  },
};
const pinOf = (toy: Toy): Bone => ({ at: [0, -RIG.stand.h - 0.02, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, (toy.at[2] - WALL3) / toy.scale] });

/* ------------------------------------------------------------------ */
/* Materials                                                             */
/* ------------------------------------------------------------------ */

let grainMap: T.DataTexture | null = null;
const grain = () => finish(grainWork());
/** The grain of wood, grey: fine fibres and a few wider rings. Small, and seamless on all sides. */
function* grainWork(): Work<T.DataTexture> {
  if (grainMap) return grainMap;
  const [W, H] = [128, 256];
  const noise = (w: number, h: number, s: number) => {
    const at = (i: number, j: number) => {
      const v = Math.sin(((i + w) % w) * 127.1 + ((j + h) % h) * 311.7 + s * 74.7) * 43758.5453;
      return v - Math.floor(v);
    };
    return (x: number, y: number) => {
      const [i, j] = [Math.floor(x * w), Math.floor(y * h)];
      const [a, b] = [x * w - i, y * h - j].map((k) => k * k * (3 - 2 * k));
      return lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), b);
    };
  };
  const [bend, big, fine, hair] = [noise(3, 2, 1), noise(4, 3, 2), noise(48, 6, 3), noise(128, 10, 4)];
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    if (y % 32 === 31) yield;
    for (let x = 0; x < W; x++) {
      const [u, v] = [x / W, y / H];
      const ring = (0.5 + 0.5 * Math.cos(TAU * (5 * u + 0.9 * bend(u, v)))) ** 3;
      const k = clamp(1 - 0.34 * ring - 0.5 * (fine(u, v) - 0.35) - 0.28 * (hair(u, v) - 0.5) - 0.3 * (big(u, v) - 0.5), 0, 1);
      d.fill(k * 255, (y * W + x) * 4, (y * W + x) * 4 + 3);
      d[(y * W + x) * 4 + 3] = 255;
    }
  }
  grainMap = new T.DataTexture(d, W, H);
  grainMap.wrapS = grainMap.wrapT = T.RepeatWrapping;
  grainMap.magFilter = T.LinearFilter;
  grainMap.minFilter = T.LinearMipmapLinearFilter;
  grainMap.generateMipmaps = true;
  grainMap.anisotropy = 4;
  grainMap.needsUpdate = true;
  return grainMap;
}

/** Painted or bare wood. Each figure brings its own three colours; the blade's third one is its light. */
function timber(blade: boolean): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ vertexColors: true, map: grain(), roughness: 0.62, metalness: 0, envMapIntensity: 0.72 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 how; attribute vec3 inkA; attribute vec3 inkB; attribute vec3 inkC; varying vec2 vHow; varying vec3 vShine; varying vec2 vOn;")
      .replace("#include <color_vertex>", `#include <color_vertex>
        vColor.rgb *= how.x < 0.5 ? vec3( 1.0 ) : how.x < 1.5 ? inkA : how.x < 2.5 ? inkB : inkC;
        vHow = how.yz; vShine = inkC; vOn = position.xy;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vHow; varying vec3 vShine; varying vec2 vOn;")
      // The map is only how dark the grain is.
      .replace("#include <map_fragment>", "float fibre = texture2D( map, vMapUv ).r; diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.5, 0.36, 0.25 ), vec3( 1.06 ), fibre ), vHow.x );")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness - 0.46 * vHow.y + 0.1 * vHow.x * ( 0.6 - fibre );");
    if (blade)
      s.fragmentShader = s.fragmentShader
        // Brightest where the ball was, darker along the grain.
        .replace("#include <emissivemap_fragment>", `vec2 off = vec2( vOn.x / ${(B.half * 1.9).toFixed(4)}, ( vOn.y + ${B.mid.toFixed(3)} ) / 0.21 );
        totalEmissiveRadiance += vShine * ( 0.34 + 0.66 * exp( -dot( off, off ) ) ) * ( 0.7 + 0.3 * fibre );`)
        // It is the light itself: the lamp that stands for it doesn't shine on it as well.
        .replace("#include <lights_fragment_begin>", T.ShaderChunk.lights_fragment_begin.replace("getPointLightInfo( pointLight, geometryPosition, directLight );", "getPointLightInfo( pointLight, geometryPosition, directLight ); directLight.color *= 0.06;"));
  };
  m.customProgramCacheKey = () => (blade ? "toy-blade" : "toy");
  return m;
}

/* ------------------------------------------------------------------ */
/* All figures of a reel                                                 */
/* ------------------------------------------------------------------ */

/** One figure as it is now. */
export interface Figure {
  toy: Toy;
  /** Where its bones are; missing = worked out here from `t` and `ball`. */
  bones?: Bones;
  ball?: { x: number; y: number } | null;
  /** The how-many-th one it is: for its colours. */
  n: number;
  /** The colour of its step: the blade glows in it. */
  c: Rgb;
  /** 0..1, see glowAt. */
  lit: number;
  /** 0..1: it grows out of its place, or goes away at the end. Missing = 1. */
  size?: number;
  /** Only its light is seen, see Toy3. */
  below?: boolean;
  /** (Worked out here: the colour of its own light, see Character.halo.) */
  glow?: T.Color;
}
export interface CrewLook {
  /** Colours by slot, and `variant`. */
  choice?: Choice;
  /** The reel's own colour. */
  theme?: string;
  /** The middle of all figures that are seen. */
  mid?: readonly [x: number, y: number];
}

interface Batch {
  part: Part;
  geometry: T.BufferGeometry;
  mesh: T.InstancedMesh | null;
  inks: T.InstancedBufferAttribute[];
  blade: boolean;
  used: number;
}

/** So many moments of the bat make its blur. */
const BLUR = 9;
const BLUR_LONG = 0.07;
const M = new Float32Array(16);
const MID = new T.Vector3();

let dot: T.Texture | null = null;
/** So many corners and triangles one figure needs at most: two lights on the wall, and the blur. */
const CORNERS = 8 + (BLUR + 1) * 5;
const FACES = 4 + BLUR * 8;
/** Light on the wall behind a lit blade, and the blur of fast bats: one mesh for all. Written anew for each picture, in buffers that are kept and only grow. */
class Lights {
  readonly mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private room = 0;
  private corners = 0;
  private count = 0;
  private list: T.BufferAttribute[] = [];

  constructor() {
    this.mesh = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ map: (dot ??= softDot()), vertexColors: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, transparent: true, depthWrite: false, toneMapped: false, side: T.DoubleSide }));
    this.mesh.frustumCulled = false;
  }
  begin(figures: number) {
    this.corners = this.count = 0;
    if (figures <= this.room) return;
    this.room = Math.max(8, Math.ceil(figures * 1.5));
    this.mesh.geometry.dispose();
    const g = (this.mesh.geometry = new T.BufferGeometry());
    this.list = [3, 2, 4].map((size) => new T.BufferAttribute(new Float32Array(this.room * CORNERS * size), size));
    this.list.forEach((a, i) => g.setAttribute(["position", "uv", "color"][i], a));
    const index = new T.BufferAttribute(new Uint16Array(this.room * FACES * 3), 1);
    g.setIndex(index);
    this.list.push(index);
    for (const a of this.list) a.setUsage(T.DynamicDrawUsage);
  }
  /** A corner in INK's colour, and which one it is. `cover` 0: it only adds light; otherwise it also hides so much of what is behind it. */
  corner(p: readonly number[], u: number, v: number, k: number, cover = 0): number {
    const [at, uv, colour] = this.list;
    at.setXYZ(this.corners, p[0], p[1], p[2]);
    uv.setXY(this.corners, u, v);
    colour.setXYZW(this.corners, INK.r * k, INK.g * k, INK.b * k, cover);
    return this.corners++;
  }
  face(a: number, b: number, c: number) {
    const { array } = this.list[3];
    array[this.count++] = a;
    array[this.count++] = b;
    array[this.count++] = c;
  }
  /** A round light on the wall. */
  spot(x: number, y: number, z: number, s: number, k: number) {
    const [a, b, c, d] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => this.corner([x + (u * 2 - 1) * s, y + (v * 2 - 1) * s, z], u, v, k));
    this.face(a, b, c);
    this.face(a, c, d);
  }
  end(mid: readonly [number, number]) {
    this.mesh.visible = this.count > 0;
    // (What one can look through is drawn from the back to the front, by the middle of its sphere: this is on the wall, behind the glass of every figure.)
    (this.mesh.geometry.boundingSphere ??= new T.Sphere()).set(MID.set(mid[0], mid[1], WALL3), 99);
    this.mesh.geometry.setDrawRange(0, this.count);
    this.list.forEach((a, i) => {
      a.clearUpdateRanges();
      a.addUpdateRange(0, i < 3 ? this.corners * a.itemSize : this.count);
      a.needsUpdate = true;
    });
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export class ToyCrew {
  readonly root = new T.Group();
  private batches: Batch[] = [];
  private mats: { wood: T.MeshStandardMaterial; blade: T.MeshStandardMaterial; body: T.MeshStandardMaterial; glass: T.MeshStandardMaterial | null };
  private room = 0;
  private slots: Slots;
  private kept = new Map<string, Record<string, T.Color>>();
  private light = new Lights();

  /** (Made by crewWork: its parts come one after the other.) */
  constructor(readonly who: Character = WOODEN_CRICKETER, private q = 1) {
    const wood = timber(false);
    this.mats = { wood, blade: timber(true), body: who.soft ? soft() : wood, glass: who.parts.some((p) => p.glass) ? glass() : null };
    this.slots = { ...SHARED_SLOTS, ...who.slots };
    this.root.add(this.light.mesh);
  }
  *build(): Work<void> {
    for (const part of [...this.who.parts, handle(this.who), BLADE, STAND, PIN]) {
      yield;
      this.add(part, part === BLADE);
    }
  }
  /** Everything is there as for these figures (or for one that isn't seen), so its shaders can be made. */
  ready(figures: readonly Figure[], t: number) {
    if (figures.length) this.set(figures, t);
    this.root.visible = true;
  }
  private add(part: Part, blade = false) {
    const clay = new Clay(this.q);
    part.build(clay);
    this.batches.push({ part, geometry: clay.done(), mesh: null, inks: [], blade, used: 0 });
  }

  /** For tests: how many triangles a figure of this variant has. */
  triangles(variant = this.who.variants?.[0]): number {
    return this.batches.reduce((n, b) => n + (b.part.only && b.part.only !== variant ? 0 : (b.geometry.index!.count / 3) * b.part.bones.length), 0);
  }
  /** Which variant the n-th figure is. */
  variantOf(n: number, look: CrewLook): string | undefined {
    const list = this.who.variants;
    if (!list) return undefined;
    const asked = look.choice?.variant;
    return asked && list.includes(asked) ? asked : list[(n * 2 + (n >> 1) + (n >> 2)) % list.length];
  }

  private grow(n: number) {
    if (n <= this.room) return;
    this.room = Math.max(8, Math.ceil(n * 1.5));
    for (const b of this.batches) {
      if (b.mesh) {
        this.root.remove(b.mesh);
        b.mesh.dispose();
      }
      const many = this.room * b.part.bones.length;
      b.inks = [0, 1, 2].map((i) => {
        const a = new T.InstancedBufferAttribute(new Float32Array(many * 3), 3);
        a.setUsage(T.DynamicDrawUsage);
        b.geometry.setAttribute(["inkA", "inkB", "inkC"][i], a);
        return a;
      });
      const m = (b.mesh = new T.InstancedMesh(b.geometry, b.blade ? this.mats.blade : b.part.glass ? this.mats.glass! : b.part.wood ? this.mats.wood : this.mats.body, many));
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.castShadow = m.receiveShadow = !b.part.glass;
      m.frustumCulled = false;
      this.root.add(m);
    }
  }

  /** Shows exactly these figures. */
  set(figures: readonly Figure[], t: number, look: CrewLook = {}) {
    this.root.visible = figures.length > 0;
    if (!figures.length) return;
    this.grow(figures.length);
    for (const b of this.batches) b.used = 0;
    const mid = look.mid ?? middle(figures);
    const key = JSON.stringify([look.choice, look.theme]);
    if (this.kept.size > 400) this.kept.clear();
    for (const f of figures) {
      const id = `${f.n % 1000}${key}`;
      let colours = this.kept.get(id);
      if (!colours) this.kept.set(id, (colours = coloursOf(this.slots, look.choice ?? {}, f.n % 1000, look.theme)));
      if (this.who.halo) f.glow = colours[this.who.halo.slot];
      if (f.below) continue;
      const bones = f.bones ?? bonesAt(f.toy, t, f.ball);
      const variant = this.variantOf(f.n, look);
      for (const b of this.batches) {
        if (b.part.only && b.part.only !== variant) continue;
        for (const name of b.part.bones) {
          b.mesh!.instanceMatrix.array.set(matrixOf(f.toy, b.part === PIN ? pinOf(f.toy) : bones[name], f.size ?? 1), b.used * 16);
          for (let i = 0; i < 3; i++) {
            const c = b.part.slots[i] ? colours[b.part.slots[i]] : WHITE;
            if (b.blade && i === 0) INK.setRGB(f.c[0] / 255, f.c[1] / 255, f.c[2] / 255, T.SRGBColorSpace).multiplyScalar(0.55).lerp(c, 1 - Math.min(1, f.lit * 3));
            else if (b.blade && i === 2) INK.setRGB(f.c[0] / 255, f.c[1] / 255, f.c[2] / 255, T.SRGBColorSpace).multiplyScalar(0.95 * f.lit);
            else INK.copy(c);
            b.inks[i].setXYZ(b.used, INK.r, INK.g, INK.b);
          }
          b.used++;
        }
      }
    }
    for (const b of this.batches) {
      const m = b.mesh!;
      m.count = b.used;
      m.visible = b.used > 0;
      if (b.part.glass) (m.boundingSphere ??= new T.Sphere()).set(MID.set(mid[0], mid[1], 0), 99);
      m.instanceMatrix.needsUpdate = true;
      for (const a of b.inks) a.needsUpdate = true;
    }
    this.lights(figures, t, mid);
  }

  private lights(figures: readonly Figure[], t: number, mid: readonly [number, number]) {
    const { light } = this;
    light.begin(figures.length);
    for (const f of figures) {
      const size = f.size ?? 1;
      const halo = this.who.halo;
      if (halo) {
        INK.copy(f.glow ?? WHITE);
        light.spot(f.toy.at[0], f.toy.at[1] + halo.y * f.toy.scale, WALL3 + 0.025, 1.9 * f.toy.scale, halo.power * size);
      }
      if (f.lit > 0.01) {
        const [x, y] = inScene(f.toy, onBone(batAt(f.toy, t), 0, -B.mid));
        INK.setRGB(f.c[0] / 255, f.c[1] / 255, f.c[2] / 255, T.SRGBColorSpace);
        light.spot(x, y, WALL3 + 0.03, 2.5 * f.toy.scale, 0.13 * f.lit * size);
      }
      // The blur: where the blade just was, only while it is fast.
      const now = batAt(f.toy, t);
      const was = batAt(f.toy, t - 0.02);
      const fast = Math.acos(clamp(now.y[0] * was.y[0] + now.y[1] * was.y[1] + now.y[2] * was.y[2], -1, 1)) / 0.02;
      const much = smooth(3.5, 11, fast);
      if (much < 0.01) continue;
      INK.setRGB(0.62, 0.45, 0.27).lerp(WARM.setRGB(f.c[0] / 255, f.c[1] / 255, f.c[2] / 255, T.SRGBColorSpace), Math.min(1, f.lit * 2));
      const across = [-0.1, -0.26, -0.43, -0.55, -B.toe - 0.03];
      const wide = across.length;
      for (let i = 0; i <= BLUR; i++) {
        const k = i / BLUR;
        const b = i ? batAt(f.toy, t - k * BLUR_LONG) : now;
        const row = across.map((y, j) => {
          const a = 0.85 * much * size * (1 - k) ** 1.2 * [0, 0.5, 0.9, 0.8, 0][j];
          // (The picture mixes colours as they are seen, not as light: so the part must be made smaller the same way.)
          return light.corner(inScene(f.toy, onBone(b, 0, y, -0.012)), 0.5, 0.5, a ** 2.2, a);
        });
        if (i < BLUR)
          for (let j = 0, a = row[0]; j < wide - 1; j++, a++) {
            light.face(a, a + 1, a + wide);
            light.face(a + 1, a + wide + 1, a + wide);
          }
      }
    }
    light.end(mid);
  }

  dispose() {
    for (const b of this.batches) {
      b.mesh?.dispose();
      b.geometry.dispose();
    }
    this.light.dispose();
    for (const m of Object.values(this.mats)) m?.dispose();
  }
}
/** All figures of a reel, built in small pieces of work. `q`: how finely they are made, 1 = as they are meant. */
export function* crewWork(who: Character, q = 1): Work<ToyCrew> {
  yield* grainWork();
  if (who.soft) yield* patternWork();
  const crew = new ToyCrew(who, q);
  yield* crew.build();
  return crew;
}
/** The middle of some figures. */
export const middle = (list: readonly { toy: Toy }[]): [number, number] => [0, 1].map((i) => list.reduce((v, f) => v + f.toy.at[i], 0) / Math.max(1, list.length)) as [number, number];
const WHITE = new T.Color(1, 1, 1);
const INK = new T.Color();
const WARM = new T.Color();

/** A bone in the scene. For a figure that faces left the part itself is mirrored too, which changes nothing about it: so the matrix only turns and moves. */
function matrixOf(toy: Toy, b: Bone, size: number): Float32Array {
  const f = toy.f;
  const s = toy.scale * size;
  const axes: V3[] = [b.x, b.y, b.z];
  for (let i = 0; i < 3; i++) {
    const k = i === 0 ? f * s : s;
    M[i * 4] = axes[i][0] * f * k;
    M[i * 4 + 1] = axes[i][1] * k;
    M[i * 4 + 2] = axes[i][2] * k;
    M[i * 4 + 3] = 0;
  }
  M[12] = toy.at[0] + f * s * b.at[0];
  M[13] = toy.at[1] + s * b.at[1];
  M[14] = toy.at[2] + s * b.at[2];
  M[15] = 1;
  return M;
}
