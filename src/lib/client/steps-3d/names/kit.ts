/**
 * Tools for real 3D things on the wall of the "Beat Steps" scene. Everything of one thing is merged into one
 * geometry with its colours AND its surface (rough / metal / glow) at the vertices, and all things share one
 * material: one draw call each, one shader for all. Pure geometry, no files.
 */
import * as T from "three";
import { ADDS } from "@/lib/client/steps-3d/ball";
import { finish, type Work } from "./work";

export type Rgb = readonly [number, number, number];
/** What a part is made of. `glow` >= 1: a neon tube (white-hot in the middle). */
export interface Surf {
  /** "#rrggbb", or already as light (linear 0..1). */
  c: string | Rgb;
  rough?: number;
  metal?: number;
  glow?: number;
  /** > 0: lit when the sound is louder than this. < 0: a bulb of the running light, number -1, -2 or -3. */
  live?: number;
}
/** Parts of a slab: its face, its rounded edge, its side. */
export const FACE = 0;
export const EDGE = 1;
export const SIDE = 2;
export type Paint = Surf | ((part: number, p: T.Vector3) => Surf);

const KNOWN = new Map<string, Rgb>();
/** A colour as light. */
export function lit(c: string | Rgb): Rgb {
  if (typeof c !== "string") return c;
  let v = KNOWN.get(c);
  if (!v) {
    const q = new T.Color(c);
    if (KNOWN.size > 500) KNOWN.clear();
    KNOWN.set(c, (v = [q.r, q.g, q.b]));
  }
  return v;
}
export function blend(a: string | Rgb, b: string | Rgb, t: number): Rgb {
  const [p, q] = [lit(a), lit(b)];
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
}

/** A list of numbers that grows. */
class Numbers {
  n = 0;
  private a = new Float32Array(3072);
  push3(x: number, y: number, z: number) {
    if (this.n + 3 > this.a.length) this.more(this.n + 3);
    this.a[this.n++] = x;
    this.a[this.n++] = y;
    this.a[this.n++] = z;
  }
  push1(x: number) {
    if (this.n === this.a.length) this.more(this.n + 1);
    this.a[this.n++] = x;
  }
  private more(n: number) {
    const b = new Float32Array(Math.max(n, this.a.length * 2));
    b.set(this.a);
    this.a = b;
  }
  done = () => this.a.slice(0, this.n);
}

export class Kit {
  private pos = new Numbers();
  private nor = new Numbers();
  private col = new Numbers();
  private sur = new Numbers();
  private idx: number[] = [];

  add(g: T.BufferGeometry, paint: Paint, m = new T.Matrix4()): this {
    const base = this.pos.n / 3;
    const [p, n, i] = [g.attributes.position, g.attributes.normal, g.index];
    const part = g.userData.part as number[] | undefined;
    const nm = new T.Matrix3().getNormalMatrix(m);
    const v = new T.Vector3();
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k);
      const s = typeof paint === "function" ? paint(part?.[k] ?? 0, v) : paint;
      v.applyMatrix4(m);
      this.pos.push3(v.x, v.y, v.z);
      v.fromBufferAttribute(n, k).applyMatrix3(nm).normalize();
      this.nor.push3(v.x, v.y, v.z);
      this.surface(s);
    }
    const flip = m.determinant() < 0;
    const count = i ? i.count : p.count;
    for (let k = 0; k < count; k += 3) {
      const [a, b, d] = i ? [i.getX(k), i.getX(k + 1), i.getX(k + 2)] : [k, k + 1, k + 2];
      if (flip) this.idx.push(base + a, base + d, base + b);
      else this.idx.push(base + a, base + b, base + d);
    }
    g.dispose();
    return this;
  }

  /** The same small shape once more at another place (it can be used again). */
  stamp(g: T.BufferGeometry, s: Surf, x: number, y: number, z: number): this {
    const base = this.pos.n / 3;
    const [p, n, i] = [g.attributes.position.array, g.attributes.normal.array, g.index!.array];
    for (let k = 0; k < p.length; k += 3) {
      this.pos.push3(p[k] + x, p[k + 1] + y, p[k + 2] + z);
      this.nor.push3(n[k], n[k + 1], n[k + 2]);
      this.surface(s);
    }
    for (let k = 0; k < i.length; k++) this.idx.push(base + i[k]);
    return this;
  }

  private surface(s: Surf) {
    const c = lit(s.c);
    this.col.push3(c[0], c[1], c[2]);
    this.sur.push3(s.rough ?? 0.5, s.metal ?? 0, s.glow ?? 0);
    this.sur.push1(s.live ?? 0);
  }

  /** Turns everything as it should hang, makes its longer side 1 and its back stand `off` from the wall. */
  build(turn: [number, number, number] = [0, 0, 0], off = 0.07, longest: number | null = 1): T.BufferGeometry {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos.done(), 3));
    g.setAttribute("normal", new T.BufferAttribute(this.nor.done(), 3));
    g.setAttribute("color", new T.BufferAttribute(this.col.done(), 3));
    g.setAttribute("surface", new T.BufferAttribute(this.sur.done(), 4));
    g.setIndex(this.idx);
    if (turn.some(Boolean)) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...turn)));
    if (longest) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const s = longest / Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
      g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z).scale(s, s, s);
      g.translate(0, 0, off);
    }
    if (this.pos.n) {
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    return g;
  }
}

/** What the lights of all things follow: how loud it is (0..1) and the time in seconds. */
export const LIVE = { wallLevel: { value: 0.5 }, wallTime: { value: 0 } };
/** How bright bulb number 1, 2 or 3 of a running light is: one of them is always out. */
const BULB = `float bulb(float n, float t) {
  float k = abs(fract(n / 3.0 + 0.1667 + t * 0.7) * 3.0 - 0.5);
  return smoothstep(0.35, 0.65, min(k, 3.0 - k));
}`;

/** One material for everything on the wall. */
export function thingMaterial(): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ vertexColors: true, shadowSide: T.FrontSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, LIVE);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 surface;\nvarying vec4 vSurface;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vSurface;\nuniform float wallLevel;\nuniform float wallTime;\n${BULB}`)
      // A bar that is not reached and a bulb that is out are dark.
      .replace("#include <color_fragment>", `#include <color_fragment>
vec3 made = vSurface.xyz;
vec3 own = vColor.rgb;
if (vSurface.w > 0.0) {
  float on = smoothstep(-0.015, 0.015, wallLevel - vSurface.w);
  own = mix(vec3(0.07, 0.085, 0.17), own, on);
  made = mix(vec3(0.35, 0.3, 0.0), made, on);
  diffuseColor.rgb = own;
} else if (vSurface.w < 0.0) {
  float on = bulb(-vSurface.w, wallTime);
  own = mix(vec3(0.254, 0.089, 0.019), own, on);
  made.z *= mix(0.3, 1.0, on);
  diffuseColor.rgb = own;
}`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = made.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = made.y;")
      .replace("#include <emissivemap_fragment>", "float facing = abs(dot(normal, normalize(vViewPosition)));\ntotalEmissiveRadiance += mix(own, vec3(1.0), step(1.0, made.z) * smoothstep(0.55, 1.0, facing) * 0.5) * made.z;");
  };
  m.customProgramCacheKey = () => "wall-thing";
  return m;
}

/** Light that is only added. "bars": its see-through part says how loud it must be there; "bulbs": red, green and blue are the three turns of a running light. */
export type GlowKind = "plain" | "bars" | "bulbs";
const FREE: Record<GlowKind, T.MeshBasicMaterial[]> = { plain: [], bars: [], bulbs: [] };
/** Used again and again, so that its shader is only made once. Give it back with `freeGlow`. */
export function glowMaterial(map: T.Texture, kind: GlowKind = "plain"): T.MeshBasicMaterial {
  const old = FREE[kind].pop();
  if (old) return Object.assign(old, { map });
  const m = new T.MeshBasicMaterial({ map, vertexColors: true, ...ADDS, toneMapped: false });
  if (kind === "plain") return m;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, LIVE);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float wallLevel;\nuniform float wallTime;\n${BULB}`)
      .replace("#include <map_fragment>", kind === "bars"
        ? "vec4 seen = texture2D(map, vMapUv);\ndiffuseColor.rgb *= seen.rgb * smoothstep(-0.12, 0.0, wallLevel - seen.a);"
        : "vec3 seen = texture2D(map, vMapUv).rgb;\ndiffuseColor.rgb *= vec3(1.0, 0.323, 0.045) * dot(seen, vec3(bulb(1.0, wallTime), bulb(2.0, wallTime), bulb(3.0, wallTime)));");
  };
  m.customProgramCacheKey = () => `wall-glow-${kind}`;
  return m;
}
export const freeGlow = (m: T.MeshBasicMaterial, kind: GlowKind) => void FREE[kind].push(m);

/* ---------- shapes ---------- */
export type P2 = [number, number];
/** A filled area: its outline (counter-clockwise) and its holes (clockwise). */
export interface Area {
  outer: P2[];
  holes: P2[][];
}
export const areaOf = (q: P2[]) => q.reduce((s, a, i) => s + a[0] * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * a[1], 0) / 2;
export const ccw = (q: P2[]) => (areaOf(q) < 0 ? [...q].reverse() : q);

export function roundRect(w: number, h: number, r: number, n = 5): P2[] {
  const out: P2[] = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
    for (let i = 0; i <= n; i++) {
      const a = ((from + i / n) * Math.PI) / 2;
      out.push([sx * (w / 2 - r) + r * Math.cos(a), sy * (h / 2 - r) + r * Math.sin(a)]);
    }
  return out;
}
/** Corners made round, each with its own radius. */
export function roundCorners(q: P2[], r: number | number[], n = 4): P2[] {
  const out: P2[] = [];
  q.forEach((b, i) => {
    const [a, c] = [q[(i + q.length - 1) % q.length], q[(i + 1) % q.length]];
    const [ab, cb] = [Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    const [u, v]: P2[] = [[(a[0] - b[0]) / ab, (a[1] - b[1]) / ab], [(c[0] - b[0]) / cb, (c[1] - b[1]) / cb]];
    const k = Math.min(typeof r === "number" ? r : r[i], ab * 0.48, cb * 0.48);
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const [x, y, z] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      out.push([(b[0] + u[0] * k) * x + b[0] * y + (b[0] + v[0] * k) * z, (b[1] + u[1] * k) * x + b[1] * y + (b[1] + v[1] * k) * z]);
    }
  });
  return ccw(out);
}

/** The same outline with even steps and no hard corners. */
export function soften(q: P2[], n: number, turns: number): P2[] {
  const long = q.map((p, i) => Math.hypot(q[(i + 1) % q.length][0] - p[0], q[(i + 1) % q.length][1] - p[1]));
  const all = long.reduce((a, b) => a + b, 0);
  let out: P2[] = [];
  let [i, gone] = [0, 0];
  for (let k = 0; k < n; k++) {
    const want = (k / n) * all;
    while (gone + long[i] < want) gone += long[i++];
    const t = (want - gone) / (long[i] || 1);
    const [a, b] = [q[i], q[(i + 1) % q.length]];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  for (let t = 0; t < turns; t++) out = out.map((p, j) => { const [a, b] = [out[(j + n - 1) % n], out[(j + 1) % n]]; return [p[0] * 0.5 + (a[0] + b[0]) * 0.25, p[1] * 0.5 + (a[1] + b[1]) * 0.25]; });
  return out;
}

/** For each corner: where it moves when the outline moves inwards, and the directions its edge faces (two at a sharp corner). */
export function corners(q: P2[], sharp: number) {
  const n = q.length;
  const face = q.map((a, i) => {
    const b = q[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, (a[0] - b[0]) / l] as P2;
  });
  return q.map((_, i) => {
    const [a, b] = [face[(i + n - 1) % n], face[i]];
    const dot = a[0] * b[0] + a[1] * b[1];
    const k = 1 / Math.max(0.35, 1 + dot);
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    const mid: P2 = [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    return { out: [(a[0] + b[0]) * k, (a[1] + b[1]) * k] as P2, before: dot < sharp ? a : mid, after: dot < sharp ? b : mid };
  });
}

/** A thick plate with a rounded edge in front, from z = 0 to `depth`; `back`: rounded behind too. */
export function slab(area: Area | P2[], depth: number, bevel: number, steps = 3, o: { sharp?: number; back?: boolean; flat?: boolean } = {}): T.BufferGeometry {
  const a: Area = Array.isArray(area) ? { outer: ccw(area), holes: [] } : area;
  const [pos, nor, idx, part]: number[][] = [[], [], [], []];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, k: number) => (pos.push(x, y, z), nor.push(nx, ny, nz), part.push(k), pos.length / 3 - 1);
  /** From the back to the front: how far in, how high, how much it faces sideways and forwards. */
  const rows: { in: number; z: number; s: number; f: number; k: number }[] = [];
  if (o.back) for (let j = 0; j < steps; j++) { const w = (j / steps) * Math.PI * 0.5; rows.push({ in: bevel * (1 - Math.sin(w)), z: bevel * (1 - Math.cos(w)), s: Math.sin(w), f: -Math.cos(w), k: EDGE }); }
  rows.push({ in: 0, z: o.back ? bevel : 0, s: 1, f: 0, k: SIDE }, { in: 0, z: depth - bevel, s: 1, f: 0, k: SIDE });
  if (o.flat) {
    // A cut edge, as on a sign of metal.
    rows.push({ in: 0, z: depth - bevel, s: Math.SQRT1_2, f: Math.SQRT1_2, k: EDGE }, { in: bevel, z: depth, s: Math.SQRT1_2, f: Math.SQRT1_2, k: EDGE });
  } else for (let j = 0; j <= steps; j++) { const w = (j / steps) * Math.PI * 0.5; rows.push({ in: bevel * (1 - Math.cos(w)), z: depth - bevel + bevel * Math.sin(w), s: Math.cos(w), f: Math.sin(w), k: EDGE }); }
  const caps: P2[][] = [];
  for (const q of [a.outer, ...a.holes]) {
    const cs = corners(q, o.sharp ?? 0.72);
    const ring = rows.map((r) => q.map((p, i) => {
      const [x, y] = [p[0] - cs[i].out[0] * r.in, p[1] - cs[i].out[1] * r.in];
      const { before: u, after: v } = cs[i];
      return [put(x, y, r.z, u[0] * r.s, u[1] * r.s, r.f, r.k), put(x, y, r.z, v[0] * r.s, v[1] * r.s, r.f, r.k)];
    }));
    for (let j = 0; j + 1 < rows.length; j++) {
      if (rows[j].z === rows[j + 1].z && rows[j].in === rows[j + 1].in) continue;
      for (let i = 0; i < q.length; i++) {
        const e = (i + 1) % q.length;
        const [A, B, C, D] = [ring[j][i][1], ring[j][e][0], ring[j + 1][e][0], ring[j + 1][i][1]];
        idx.push(A, B, C, A, C, D);
      }
    }
    caps.push(q.map((p, i) => [p[0] - cs[i].out[0] * bevel, p[1] - cs[i].out[1] * bevel]));
  }
  const v2 = caps.map((q) => q.map((p) => new T.Vector2(...p)));
  const tris = T.ShapeUtils.triangulateShape(v2[0], v2.slice(1));
  const flat = caps.flat();
  if (o.back) {
    const first = pos.length / 3;
    for (const p of flat) put(p[0], p[1], 0, 0, 0, -1, FACE);
    for (const t of tris) idx.push(first + t[0], first + t[2], first + t[1]);
  }
  const first = pos.length / 3;
  for (const p of flat) put(p[0], p[1], depth, 0, 0, 1, FACE);
  for (const t of tris) idx.push(first + t[0], first + t[1], first + t[2]);
  return geometry(pos, nor, idx, part);
}

export function geometry(pos: number[], nor: number[], idx: number[], part?: number[]): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  if (part) g.userData.part = part;
  return g;
}

/** Turned on a lathe around the y axis: [radius, height] from the bottom up. Sharp where two points are the same. */
export function turned(q: P2[], around = 28): T.BufferGeometry {
  const [pos, nor, idx]: number[][] = [[], [], []];
  const n = q.length;
  const dir = q.slice(0, -1).map((a, i) => { const b = q[i + 1]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l < 1e-9 ? null : ([(b[1] - a[1]) / l, (a[0] - b[0]) / l] as P2); });
  q.forEach((p, i) => {
    const [a, b] = [dir[i - 1] ?? null, dir[i] ?? null];
    const [x, y] = [(a?.[0] ?? 0) + (b?.[0] ?? 0), (a?.[1] ?? 0) + (b?.[1] ?? 0)];
    const l = Math.hypot(x, y) || 1;
    for (let k = 0; k <= around; k++) {
      const w = (k / around) * Math.PI * 2;
      pos.push(p[0] * Math.sin(w), p[1], p[0] * Math.cos(w));
      nor.push((x / l) * Math.sin(w), y / l, (x / l) * Math.cos(w));
    }
  });
  const r = around + 1;
  for (let i = 0; i + 1 < n; i++) {
    if (!dir[i]) continue;
    for (let k = 0; k < around; k++) {
      const [A, B, C, D] = [i * r + k, i * r + k + 1, (i + 1) * r + k + 1, (i + 1) * r + k];
      if (q[i][0] > 1e-6) idx.push(A, B, C);
      if (q[i + 1][0] > 1e-6) idx.push(A, C, D);
    }
  }
  return geometry(pos, nor, idx);
}
/** A round disc with soft edges, lying around the y axis from -h/2 to h/2. */
export function puck(r: number, h: number, b: number, around = 28, n = 3): T.BufferGeometry {
  const q: P2[] = [[0, -h / 2]];
  for (let i = 0; i <= n; i++) { const w = (i / n) * Math.PI * 0.5; q.push([r - b + b * Math.sin(w), -h / 2 + b - b * Math.cos(w)]); }
  for (let i = 0; i <= n; i++) { const w = (i / n) * Math.PI * 0.5; q.push([r - b + b * Math.cos(w), h / 2 - b + b * Math.sin(w)]); }
  q.push([0, h / 2]);
  // (Its flat ends stay flat.)
  q.splice(1, 0, q[1]); q.splice(q.length - 1, 0, q[q.length - 2]);
  return turned(q, around);
}

/** A soft ring or bow of any cross-section: a closed or open way in the x-y plane, with an oval cross-section. */
export function tube(way: P2[], rx: number, rz: number, o: { closed?: boolean; sides?: number; z?: number } = {}): T.BufferGeometry {
  const [pos, nor, idx]: number[][] = [[], [], []];
  const n = way.length;
  const sides = o.sides ?? 8;
  for (let i = 0; i < n; i++) {
    const [a, b] = o.closed ? [way[(i + n - 1) % n], way[(i + 1) % n]] : [way[Math.max(0, i - 1)], way[Math.min(n - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
    for (let k = 0; k <= sides; k++) {
      const w = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(w), Math.sin(w)];
      pos.push(way[i][0] + nx * c * rx, way[i][1] + ny * c * rx, (o.z ?? 0) + s * rz);
      const q = Math.hypot(c / rx, s / rz);
      nor.push((nx * c) / rx / q, (ny * c) / rx / q, s / rz / q);
    }
  }
  const r = sides + 1;
  for (let i = 0; i < (o.closed ? n : n - 1); i++)
    for (let k = 0; k < sides; k++) {
      const [A, B] = [i * r + k, ((i + 1) % n) * r + k];
      idx.push(A, B, B + 1, A, B + 1, A + 1);
    }
  return geometry(pos, nor, idx);
}
export const arc = (r: number, from: number, to: number, n: number, x = 0, y = 0): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a)]; });

/** Where things go. */
export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));

/* ---------- blown up like a balloon ---------- */
const NEAR = 0.34;
/**
 * A drawn area as a soft, blown-up body. `inside` is > 0 in it, on a grid of w x h points (row 0 at the top), `cell`
 * is the size of a grid step. Its height solves a small heat equation, so it is round everywhere, without ridges.
 */
export function* inflateWork(inside: Float32Array, w: number, h: number, cell: number, k: number, skirt: number, flat = 0): Work<T.BufferGeometry> {
  const u = new Float32Array(w * h);
  // A point almost on the edge becomes the edge: no slivers, so the outline stays smooth.
  const isIn = (i: number) => inside[i] > NEAR;
  // How far it is to the edge towards each neighbour, in grid steps.
  const arm = (i: number, j: number) => (isIn(j) ? 1 : inside[j] > 0 ? 1 + inside[j] : Math.max(0.08, inside[i] / (inside[i] - inside[j])));
  const list: number[] = [];
  const arms: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!isIn(i)) continue;
      list.push(i);
      arms.push(arm(i, i + 1), arm(i, i - 1), arm(i, i - w), arm(i, i + w));
    }
  // (How much each neighbour counts never changes, so that is worked out once.)
  const n4 = list.length;
  const where = Int32Array.from(list);
  const part = new Float32Array(n4 * 5);
  for (let q = 0; q < n4; q++) {
    const [e, l, n, s] = [arms[q * 4], arms[q * 4 + 1], arms[q * 4 + 2], arms[q * 4 + 3]];
    const [a, b] = [2 / (e + l), 2 / (n + s)];
    const all = a * (1 / e + 1 / l) + b * (1 / n + 1 / s);
    part.set([a / e / all, a / l / all, b / n / all, b / s / all, 4 / all], q * 5);
  }
  const rest = Math.max(1, Math.round(60000 / (n4 || 1)));
  const settle = () => {
    for (let q = 0, c = 0; q < n4; q++, c += 5) {
      const i = where[q];
      u[i] += (part[c] * u[i + 1] + part[c + 1] * u[i - 1] + part[c + 2] * u[i - w] + part[c + 3] * u[i + w] + part[c + 4] - u[i]) * 1.6;
    }
  };
  for (let turn = 0; turn < 160; turn++) {
    settle();
    if (turn % rest === rest - 1) yield;
  }
  const [pos, nor, idx]: number[][] = [[], [], []];
  const [ox, oy] = [(w - 1) / 2, (h - 1) / 2];
  /** Flat on top where it would get too thick (in grid steps). */
  const lid = flat > 0 ? (z: number): P2 => { const t = Math.tanh(z / flat); return [flat * t, 1 - t * t]; } : (z: number): P2 => [z, 1];
  const point = new Map<number, number>();
  const node = (i: number) => {
    let p = point.get(i);
    if (p != null) return p;
    const q = at4.get(i)!;
    const [e, l, n, s] = [arms[q], arms[q + 1], arms[q + 2], arms[q + 3]];
    const [ue, ul, un, us] = [u[i + 1], u[i - 1], u[i - w], u[i + w]];
    const slope = (p1: number, h1: number, p0: number, h0: number) => (h0 * h0 * (p1 - u[i]) + h1 * h1 * (u[i] - p0)) / (h0 * h1 * (h0 + h1));
    const [gx, gy] = [slope(ue, e, ul, l), slope(un, n, us, s)];
    const [z, dz] = lid(k * Math.sqrt(Math.max(0, u[i])));
    const r = k * Math.sqrt(Math.max(1e-6, u[i]));
    const v = new T.Vector3(-gx * k * k * dz, -gy * k * k * dz, 2 * r).normalize();
    pos.push(((i % w) - ox) * cell, (oy - Math.floor(i / w)) * cell, z * cell);
    nor.push(v.x, v.y, v.z);
    point.set(i, (p = pos.length / 3 - 1));
    return p;
  };
  const at4 = new Map(list.map((i, q) => [i, q * 4]));
  const rim = new Map<string, number>();
  const edge = (i: number, j: number) => {
    if (!isIn(i)) [i, j] = [j, i];
    const close = inside[j] > 0;
    const key = close ? `${j}` : `${i}|${j}`;
    let p = rim.get(key);
    if (p != null) return p;
    const t = close ? 1 : inside[i] / (inside[i] - inside[j]);
    const [x0, y0, x1, y1] = [i % w, Math.floor(i / w), j % w, Math.floor(j / w)];
    const [x, y] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    const g = (c: number): P2 => [inside[c + 1] - inside[c - 1], inside[c - w] - inside[c + w]];
    const [a, b] = [g(i), g(j)];
    const [gx, gy] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const l = Math.hypot(gx, gy) || 1;
    const more = close ? inside[j] / l : 0;
    pos.push((x - ox - gx * more) * cell, (oy - y - gy * more) * cell, 0);
    nor.push(-gx / l, -gy / l, 0);
    rim.set(key, (p = pos.length / 3 - 1));
    return p;
  };
  const sides: P2[] = [];
  for (let y = 1; y < h - 2; y++)
    for (let x = 1; x < w - 2; x++) {
      // Around the cell, counter-clockwise as it is seen.
      const c = [(y + 1) * w + x, (y + 1) * w + x + 1, y * w + x + 1, y * w + x];
      const on = c.map(isIn);
      const many = on.filter(Boolean).length;
      if (!many) continue;
      if (many === 4) {
        const [a, b, d, e] = c.map(node);
        // Cut along the flatter way.
        if (Math.abs(u[c[0]] - u[c[2]]) < Math.abs(u[c[1]] - u[c[3]])) idx.push(a, b, d, a, d, e);
        else idx.push(a, b, e, b, d, e);
        continue;
      }
      if (many === 2 && on[0] === on[2]) {
        // Two corners opposite each other: two small pieces.
        for (let i = 0; i < 4; i++) if (on[i]) { const [p, q] = [edge(c[i], c[(i + 1) % 4]), edge(c[i], c[(i + 3) % 4])]; idx.push(node(c[i]), p, q); sides.push([p, q]); }
        continue;
      }
      const ring: number[] = [];
      let from = -1;
      let to = -1;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        if (on[i]) ring.push(node(c[i]));
        if (on[i] !== on[j]) { const p = edge(c[i], c[j]); ring.push(p); if (on[i]) from = p; else to = p; }
      }
      for (let i = 1; i + 1 < ring.length; i++) idx.push(ring[0], ring[i], ring[i + 1]);
      sides.push([from, to]);
    }
  if (skirt > 0) {
    // Behind, it goes in again a little.
    const low = new Map<number, number[]>();
    const down = (p: number) => {
      let r = low.get(p);
      if (!r) {
        r = [];
        for (const [dz, dn, f] of [[0.5, 0.1, 0.35], [1, 0.45, 0.75]]) {
          const [nx, ny] = [nor[p * 3], nor[p * 3 + 1]];
          pos.push(pos[p * 3] - nx * skirt * dn, pos[p * 3 + 1] - ny * skirt * dn, -skirt * dz);
          const s = Math.sqrt(1 - f * f);
          nor.push(nx * s, ny * s, -f);
          r.push(pos.length / 3 - 1);
        }
        low.set(p, r);
      }
      return r;
    };
    for (const [a, b] of sides) {
      const [p, q] = [down(a), down(b)];
      idx.push(a, p[0], q[0], a, q[0], b, p[0], p[1], q[1], p[0], q[1], q[0]);
    }
  }
  return geometry(pos, nor, idx);
}

export const inflate = (...a: Parameters<typeof inflateWork>) => finish(inflateWork(...a));

/** An outline as a grid for `inflate`: how far inside each point is (in grid steps, exact up to `reach`). */
export function grid(areas: Area[], cell: number, reach = 4): { inside: Float32Array; w: number; h: number; x: number; y: number } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const a of areas) for (const [x, y] of a.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const [w, h] = [Math.ceil((x1 - x0) / cell) + 5, Math.ceil((y1 - y0) / cell) + 5];
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const inside = new Float32Array(w * h).fill(-reach);
  // From here on everything is in grid steps.
  const gx = (x: number) => (x - cx) / cell + (w - 1) / 2;
  const gy = (y: number) => (h - 1) / 2 - (y - cy) / cell;
  const near = new Float32Array(w * h);
  const cuts: number[][] = [];
  for (const a of areas) {
    near.fill(reach);
    for (let j = 0; j < h; j++) cuts[j] = [];
    for (const q of [a.outer, ...a.holes])
      for (let e = 0, f = q.length - 1; e < q.length; f = e++) {
        const [px, py, qx, qy] = [gx(q[e][0]), gy(q[e][1]), gx(q[f][0]), gy(q[f][1])];
        const [dx, dy] = [qx - px, qy - py];
        const l = dx * dx + dy * dy || 1;
        // Where this edge crosses the rows, and how near it comes to the points around it.
        for (let j = Math.max(0, Math.ceil(Math.min(py, qy))); j < h && j < Math.max(py, qy); j++) if (py > j !== qy > j) cuts[j].push((dx * (j - py)) / dy + px);
        const [i0, i1] = [Math.max(0, Math.ceil(Math.min(px, qx) - reach)), Math.min(w - 1, Math.floor(Math.max(px, qx) + reach))];
        const [j0, j1] = [Math.max(0, Math.ceil(Math.min(py, qy) - reach)), Math.min(h - 1, Math.floor(Math.max(py, qy) + reach))];
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            let t = ((i - px) * dx + (j - py) * dy) / l;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const [vx, vy] = [px + dx * t - i, py + dy * t - j];
            const d = vx * vx + vy * vy;
            const at = j * w + i;
            if (d < near[at] * near[at]) near[at] = Math.sqrt(d);
          }
      }
    for (let j = 0; j < h; j++) {
      const c = cuts[j].sort((p, q) => p - q);
      for (let i = 0, n = 0, at = j * w; i < w; i++, at++) {
        while (n < c.length && c[n] <= i) n++;
        // (Exactly on the line counts as outside.)
        const v = n % 2 ? Math.max(1e-3, near[at]) : -Math.max(1e-3, near[at]);
        if (v > inside[at]) inside[at] = v;
      }
    }
  }
  return { inside, w, h, x: cx, y: cy };
}
/** A blown-up body from an outline. */
export function* balloonWork(areas: Area[], cell: number, k: number, skirt: number, flat = 0): Work<T.BufferGeometry> {
  if (!areas.length) return geometry([], [], []);
  const g = grid(areas, cell);
  yield;
  return (yield* inflateWork(g.inside, g.w, g.h, cell, k, skirt, flat && flat / cell)).translate(g.x, g.y, 0);
}
export const balloon = (...a: Parameters<typeof balloonWork>) => finish(balloonWork(...a));

/**
 * The same soft body for an outline that can be seen whole from its middle (heart, star): rings from the middle to
 * the edge, so the edge is perfectly smooth. `flat`: how thick it gets at most.
 */
export function* puff(outline: P2[], k: number, skirt: number, flat: number, rings = 8, middle: P2 = [0, 0]): Work<T.BufferGeometry> {
  const q = ccw(outline);
  const n = q.length;
  const pos: P2[] = [middle];
  for (let r = 1; r <= rings; r++) { const t = 1 - (1 - r / rings) ** 1.7; for (const p of q) pos.push([middle[0] + (p[0] - middle[0]) * t, middle[1] + (p[1] - middle[1]) * t]); }
  const idx: number[] = [];
  const at1 = (r: number, i: number) => 1 + (r - 1) * n + (i % n);
  for (let i = 0; i < n; i++) {
    idx.push(0, at1(1, i), at1(1, i + 1));
    for (let r = 1; r < rings; r++) idx.push(at1(r, i), at1(r + 1, i), at1(r + 1, i + 1), at1(r, i), at1(r + 1, i + 1), at1(r, i + 1));
  }
  // The heat equation on these triangles.
  const near: Map<number, number>[] = pos.map(() => new Map());
  const area = new Float32Array(pos.length);
  for (let e = 0; e < idx.length; e += 3) {
    const t = [idx[e], idx[e + 1], idx[e + 2]];
    const A = Math.abs((pos[t[1]][0] - pos[t[0]][0]) * (pos[t[2]][1] - pos[t[0]][1]) - (pos[t[2]][0] - pos[t[0]][0]) * (pos[t[1]][1] - pos[t[0]][1])) / 2 + 1e-9;
    for (let c = 0; c < 3; c++) {
      const [a, b, d] = [t[c], t[(c + 1) % 3], t[(c + 2) % 3]];
      area[a] += A / 3;
      const cot = ((pos[b][0] - pos[a][0]) * (pos[d][0] - pos[a][0]) + (pos[b][1] - pos[a][1]) * (pos[d][1] - pos[a][1])) / (4 * A);
      near[b].set(d, (near[b].get(d) ?? 0) + cot);
      near[d].set(b, (near[d].get(b) ?? 0) + cot);
    }
  }
  const rim = at1(rings, 0);
  // (All neighbours in one row of numbers: many times faster than going through the maps.)
  const first = new Uint32Array(rim + 1);
  for (let i = 0; i < rim; i++) first[i + 1] = first[i] + near[i].size;
  const [who, how, all] = [new Uint32Array(first[rim]), new Float64Array(first[rim]), new Float64Array(rim)];
  for (let i = 0, e = 0; i < rim; i++) for (const [j, c] of near[i]) { who[e] = j; how[e++] = c; all[i] += c; }
  const u = new Float32Array(pos.length);
  const turns = (n: number) => {
    for (; n > 0; n--)
      for (let i = 0; i < rim; i++) {
        let s = 4 * area[i];
        for (let e = first[i]; e < first[i + 1]; e++) s += how[e] * u[who[e]];
        u[i] += (s / all[i] - u[i]) * 1.8;
      }
  };
  yield;
  for (let n = 0; n < 900; n += 100) {
    turns(100);
    yield;
  }
  // How it rises, from the triangles around each point.
  const g = new Float32Array(pos.length * 2);
  for (let e = 0; e < idx.length; e += 3) {
    const [a, b, c] = [idx[e], idx[e + 1], idx[e + 2]];
    const [x1, y1, x2, y2] = [pos[b][0] - pos[a][0], pos[b][1] - pos[a][1], pos[c][0] - pos[a][0], pos[c][1] - pos[a][1]];
    const D = x1 * y2 - x2 * y1 || 1e-9;
    const [d1, d2] = [u[b] - u[a], u[c] - u[a]];
    for (const v of [a, b, c]) { g[v * 2] += (d1 * y2 - d2 * y1) / 2 / (area[v] * 3) * Math.sign(D) ; g[v * 2 + 1] += (d2 * x1 - d1 * x2) / 2 / (area[v] * 3) * Math.sign(D); }
  }
  const out: number[] = [];
  const nor: number[] = [];
  const cs = corners(q, -2);
  pos.forEach((p, i) => {
    const r = k * Math.sqrt(Math.max(0, u[i]));
    const t = Math.tanh(r / flat);
    out.push(p[0], p[1], flat * t);
    const e = i - rim;
    const v = e >= 0 ? new T.Vector3(cs[e].after[0], cs[e].after[1], 0) : new T.Vector3(-g[i * 2] * k * k * (1 - t * t), -g[i * 2 + 1] * k * k * (1 - t * t), 2 * r).normalize();
    nor.push(v.x, v.y, v.z);
  });
  // Behind, it goes in again.
  for (const [dz, dn, f] of [[0.5, 0.12, 0.35], [1, 0.5, 0.75]]) q.forEach((p, i) => { const [nx, ny] = cs[i].after; out.push(p[0] - nx * skirt * dn, p[1] - ny * skirt * dn, -skirt * dz); const s = Math.sqrt(1 - f * f); nor.push(nx * s, ny * s, -f); });
  for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) { const [a, b] = [rim + j * n + i, rim + j * n + ((i + 1) % n)]; idx.push(a + n, b + n, b, a + n, b, a); }
  return geometry(out, nor, idx);
}
