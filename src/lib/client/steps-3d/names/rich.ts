/** Richer letters for the wall: show bulbs, diamonds, liquid chrome, light from behind, crystal, retro layers, graffiti, bricks, music bars. */
import * as T from "three";
import { balloonWork, blend, EDGE, FACE, geometry, grid, Kit, slab, tube, type Area, type P2, type Rgb, type Surf } from "./kit";
import { done, fitName, lights, pointsFor, shine, Shine, traceWork, type Draw, type TextOptions, type Way, type WallText } from "./text";
import { finish, type Work } from "./work";

export type RichStyle = "bulbs" | "diamonds" | "liquid" | "halo" | "crystal" | "retro" | "graffiti" | "bricks" | "music";
export const RICH_STYLES: { id: RichStyle; name: string }[] = [
  { id: "bulbs", name: "Show lights" }, { id: "diamonds", name: "Diamonds" }, { id: "liquid", name: "Liquid chrome" }, { id: "halo", name: "Light behind" },
  { id: "crystal", name: "Crystal" }, { id: "retro", name: "Retro" }, { id: "graffiti", name: "Graffiti" }, { id: "bricks", name: "Bricks" }, { id: "music", name: "Music bars" },
];
const HOW: Record<RichStyle, { weight: number; space: number } & Draw> = {
  bulbs: { family: "Anton", weight: 400, space: 0.07, lead: 1.3 },
  diamonds: { family: "Anton", weight: 400, space: 0.05, lead: 1.25 },
  liquid: { family: "Dancing Script", weight: 700, space: 0, joined: true, lead: 0.92, grow: 0.022 },
  halo: { family: "Bebas Neue", weight: 400, space: 0.06, lead: 0.95 },
  crystal: { family: "Montserrat", weight: 900, space: 0.04 },
  retro: { family: "Anton", weight: 400, space: 0.13, lead: 1.42 },
  graffiti: { family: "Montserrat", weight: 900, space: -0.005, tilt: 0.1, lead: 1.1 },
  bricks: { family: "Inter", weight: 900, space: 0.06, lead: 1.15 },
  music: { family: "Anton", weight: 400, space: 0.06, lead: 1.25 },
};
const rand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const flatten = (g: T.BufferGeometry): T.BufferGeometry => { const q = g.index ? g.toNonIndexed() : g; q.computeVertexNormals(); q.setIndex([...Array(q.attributes.position.count).keys()]); return q; };
const move = (x: number, y: number, z: number) => new T.Matrix4().makeTranslation(x, y, z);

/** Points inside a letter with room around them. */
function inside(a: Area, cell: number, need: number): P2[] {
  const g = grid([a], cell);
  const out: P2[] = [];
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.inside[j * g.w + i] * cell >= need) out.push([g.x + (i - (g.w - 1) / 2) * cell, g.y + ((g.h - 1) / 2 - j) * cell]);
  return out;
}
/** Along the middle of the strokes, at even distances. */
function middles(a: Area, space: number): P2[] {
  const cell = 0.014;
  const g = grid([a], cell, 16);
  const d = (i: number, j: number) => (i < 0 || j < 0 || i >= g.w || j >= g.h ? 0 : Math.max(0, g.inside[j * g.w + i]));
  // A ridge: nowhere near is it deeper, seen across the stroke.
  const left: P2[] = [];
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
    const own = d(i, j);
    if (own * cell <= 0.045) continue;
    if ([[2, 0], [0, 2], [2, 2], [2, -2]].some(([x, y]) => d(i + x, j + y) < own && d(i - x, j - y) < own)) left.push([g.x + (i - (g.w - 1) / 2) * cell, g.y + ((g.h - 1) / 2 - j) * cell]);
  }
  const out: P2[] = [];
  // From one bulb to the next nearest free place, so that they stand in rows.
  for (let p: P2 | null = left[0] ?? null; p; ) {
    const [x, y]: P2 = p;
    out.push(p);
    let best = Infinity;
    let keep = 0;
    p = null;
    for (const q of left) {
      const far = Math.hypot(q[0] - x, q[1] - y);
      if (far < space) continue;
      left[keep++] = q;
      if (far < best) [best, p] = [far, q];
    }
    left.length = keep;
  }
  return out;
}
const diamond = (r: number, seed: number): T.BufferGeometry => {
  const pos: number[] = [], idx: number[] = [];
  const n = 6;
  for (let i = 0; i < n; i++) { const w = (i / n) * Math.PI * 2; pos.push(Math.cos(w) * r, Math.sin(w) * r, 0); }
  for (let i = 0; i < n; i++) { const w = ((i + 0.5) / n) * Math.PI * 2; pos.push(Math.cos(w) * r * 0.52, Math.sin(w) * r * 0.52, r * 0.62); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, n + i, j, n + j, n + i); }
  for (let i = 1; i + 1 < n; i++) idx.push(n, n + i, n + i + 1);
  const g = geometry(pos, pos.map(() => 0), idx);
  g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler((rand(seed) - 0.5) * 0.7, (rand(seed + 9) - 0.5) * 0.7, rand(seed + 5) * 6)));
  return flatten(g);
};

const DARK = "#1b1d2c";

export const richText = (text: string, style: RichStyle, o: TextOptions = {}): WallText => finish(richTextWork(text, style, o));
export function* richTextWork(text: string, style: RichStyle, o: TextOptions = {}): Work<WallText> {
  const more = style === "liquid" ? 2 : 1.15;
  const how = HOW[style];
  const fit = fitName(text.trim(), how, o, more);
  const px = pointsFor(fit.size);
  const draw = (grow = 0) => traceWork(fit.rows, how.weight, how.space, { ...how, px, grow: grow || how.grow });
  const t = yield* draw();
  const s = Math.min((o.width ?? 4.4) / t.w, (o.letter ?? 1.15) * more);
  /** Small letters get larger stones and bricks. */
  const large = (most: number) => Math.max(1, Math.min(most, 0.62 / s));
  const kit = new Kit();
  let sheets: Shine | null = null;

  if (style === "bulbs") {
    const dots: Way[] = [];
    const bulb = new T.SphereGeometry(0.029, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.6).rotateX(Math.PI / 2);
    const socket = new T.CylinderGeometry(0.022, 0.026, 0.03, 8, 1, true).rotateX(Math.PI / 2);
    const turns: Rgb[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    let n = 0;
    for (const a of t.areas) {
      kit.add(slab(a, 0.1, 0.01, 1, { flat: true }), (part, p): Surf => (part === FACE ? { c: blend("#4d0f1c", "#7d1a2a", p.y / t.h + 0.5), rough: 0.5 } : { c: "#c98f3d", metal: 1, rough: 0.3 }), move(0, 0, 0.06));
      // The raised edge of the sign.
      for (const q of [a.outer, ...a.holes]) kit.add(tube(q, 0.014, 0.085, { closed: true, sides: 6, z: 0.17 }), { c: "#e0a24c", metal: 1, rough: 0.24 });
      yield;
      for (const [x, y] of middles(a, 0.108)) {
        // A running light: one of three is out.
        const turn = n++ % 3;
        kit.stamp(bulb, { c: "#ff9d3a", rough: 0.25, glow: 0.98, live: -1 - turn }, x, y, 0.2);
        kit.stamp(socket, { c: "#d8a557", metal: 1, rough: 0.3 }, x, y, 0.175);
        dots.push({ q: [[x - 0.01, y], [x + 0.01, y], [x, y + 0.01]], c: turns[turn] });
      }
      yield;
    }
    const close = yield* shine(dots, t.w, t.h, 0.2, 0.05, 0.05);
    yield;
    sheets = new Shine(lights([{ s: close, z: 0.235, power: 1.1 }, { s: yield* shine(dots, t.w, t.h, 0.8, 0.12, 0.34), z: 0.012, power: 0.75 }]), "bulbs");
  } else if (style === "diamonds") {
    const k = large(1.3);
    const cuts = Array.from({ length: 24 }, (_, i) => diamond(0.0262 * k, i * 3 + 1));
    let n = 0;
    for (const a of t.areas) {
      kit.add(slab(a, 0.2, 0.012, 1, { flat: true }), (part): Surf => (part === FACE ? { c: "#8b919c", metal: 1, rough: 0.35 } : { c: part === EDGE ? "#ffdf9a" : "#b57c30", metal: 1, rough: 0.2 }), move(0, 0, 0.06));
      for (const q of [a.outer, ...a.holes]) kit.add(tube(q, 0.017, 0.03, { closed: true, sides: 6, z: 0.27 }), { c: "#f3bd62", metal: 1, rough: 0.16 });
      yield;
      for (const [x, y] of inside(a, 0.047 * k, 0.03)) {
        n++;
        const c = ["#ffffff", "#f2f7ff", "#dfeaff", "#fff6ee", "#e9e2ff"][Math.floor(rand(n * 3.3) * 5)];
        kit.stamp(cuts[Math.floor(rand(n * 2.3 + 5) * cuts.length)], { c, metal: 1, rough: 0.03, glow: rand(n * 1.7) > 0.93 ? 0.9 : 0.05 }, x, y, 0.262);
      }
      yield;
    }
  } else if (style === "liquid") {
    // Each stroke on its own grid: what is joined is one body anyway.
    const cell = 0.018 * large(1.5);
    for (const a of t.areas) {
      kit.add(yield* balloonWork([a], cell, 1.15, 0.05), (_, p) => { const w = Math.sin(p.x * 3.1 + p.y * 5.3) * 0.5 + 0.5; const q = Math.sin(p.x * 1.7 - p.y * 7 + 1.4) * 0.5 + 0.5; return { c: blend(blend("#eef3ff", "#c3a8ff", w * 0.75), "#8fd8ff", q * 0.55), metal: 1, rough: 0.07 }; }, move(0, 0, 0.13));
      yield;
    }
  } else if (style === "halo") {
    for (const a of t.areas) { kit.add(slab(a, 0.09, 0.014, 2), (part): Surf => (part === FACE ? { c: "#15171f", metal: 0.6, rough: 0.34 } : { c: "#8d93a5", metal: 1, rough: 0.25 }), move(0, 0, 0.24)); yield; }
    const ways = t.areas.flatMap((a) => [a.outer, ...a.holes].map((q) => ({ q, c: a.line % 2 ? "#ff8f5a" : "#ffb46b" })));
    const close = yield* shine(ways, t.w, t.h, 0.3, 0.09, 0.09);
    yield;
    sheets = new Shine(lights([{ s: close, z: 0.012, power: 1.25 }, { s: yield* shine(ways, t.w, t.h, 1.0, 0.14, 0.42), z: 0.014, power: 1.0 }]));
  } else if (style === "crystal") {
    let n = 0;
    const hues = ["#3fb4f5", "#7b68f0", "#e566bd", "#43d9bd"];
    for (const a of t.areas) {
      const g = flatten(yield* balloonWork([a], 0.075, 1.15, 0.06));
      const p = g.attributes.position as T.BufferAttribute;
      // The same push for the same point, so the facets stay closed.
      for (let i = 0; i < p.count; i++) { const k = Math.round(p.getX(i) * 500) * 7.3 + Math.round(p.getY(i) * 500) * 3.1; if (p.getZ(i) > 0.03) p.setZ(i, p.getZ(i) * (0.62 + rand(k) * 0.8)); }
      g.computeVertexNormals();
      const first = n;
      n += p.count / 3;
      let v = 0;
      kit.add(g, (_, q) => { const f = first + Math.floor(v++ / 3); const h = Math.max(0, Math.min(2.99, (q.x / t.w + 0.5) * 2.99)); const c = blend(hues[Math.floor(h)], hues[Math.floor(h) + 1], h % 1); return { c: blend(c, rand(f) > 0.5 ? "#ffffff" : "#3d4a9a", rand(f + 77) * 0.45), metal: 0.62, rough: 0.06, glow: 0.04 + rand(f + 33) * 0.24 }; }, move(0, 0, 0.13));
      yield;
    }
  } else if (style === "retro") {
    const layers: [number, string, number][] = [[0.15, "#1f6f78", 0.05], [0.1, "#c8452f", 0.13], [0.05, "#ee9a3a", 0.21], [0, "#fbe9c8", 0.29]];
    for (const [grow, c, z] of layers) {
      const [front, side]: Surf[] = [{ c, rough: 0.42 }, { c: blend(c, DARK, 0.35), rough: 0.42 }];
      for (const a of (grow ? yield* draw(grow) : t).areas) {
        kit.add(slab({ outer: a.outer, holes: grow > 0.06 ? [] : a.holes }, 0.075, 0.016, 2), (part) => (part === FACE || part === EDGE ? front : side), move(0, 0, z));
        yield;
      }
    }
  } else if (style === "graffiti") {
    const fill = ["#ffd23f", "#ff7a3d", "#ff3f7f"];
    for (const a of (yield* draw(0.105)).areas) { kit.add(slab({ outer: a.outer, holes: [] }, 0.05, 0.014, 2), { c: "#f4f5fa", rough: 0.4 }, move(0, 0, 0.05)); yield; }
    for (const a of (yield* draw(0.055)).areas) { kit.add(slab(a, 0.1, 0.02, 2), { c: "#1a1430", rough: 0.35 }, move(0, 0, 0.1)); yield; }
    const two = fit.rows.length > 1;
    for (const a of t.areas) kit.add(yield* balloonWork([a], 0.04, 0.95, 0.03), (_, p) => { const h = Math.max(0, Math.min(1.99, (0.5 - (p.y - (two ? (a.line ? -t.h / 4 : t.h / 4) : 0)) / (two ? t.h / 2 : t.h)) * 2)); return { c: blend(fill[Math.floor(h)], fill[Math.floor(h) + 1], h % 1), rough: 0.14 }; }, move(0, 0, 0.19));
  } else if (style === "bricks") {
    const cell = 0.078 * large(1.2);
    const b = cell * 0.31;
    const colors = ["#e04b3c", "#f2b632", "#3f8fd8", "#4fae62", "#f0f0ea"];
    // (Without their backs: nobody sees the wall side.)
    const brick = new T.BoxGeometry(cell * 0.94, cell * 0.94, 0.16);
    brick.setIndex([...brick.index!.array].slice(0, 30));
    const knob = new T.CylinderGeometry(b, b, 0.04, 10).rotateX(Math.PI / 2);
    knob.setIndex([...knob.index!.array].slice(0, 90));
    for (const a of t.areas) {
      const c = colors[a.letter % colors.length];
      const top = blend(c, "#ffffff", 0.22);
      for (const [x, y] of inside(a, cell, cell * 0.12)) {
        kit.stamp(brick, { c, rough: 0.24 }, x, y, 0.14);
        kit.stamp(knob, { c: top, rough: 0.18 }, x, y, 0.24);
      }
      yield;
    }
  } else {
    // Each letter is a meter of its own: its bars are lit up to how loud its part of the sound is (`live`, see thingMaterial).
    const ways: Way[] = [];
    const row = 0.05;
    for (const a of (yield* draw(0.03)).areas) { kit.add(slab(a, 0.09, 0.012, 2), { c: "#10131f", rough: 0.4, metal: 0.3 }, move(0, 0, 0.05)); yield; }
    const [low, high] = fit.rows.length > 1 ? [t.h / 2, t.h / 2] : [0, t.h];
    for (const a of t.areas) {
      const own = 0.55 + 0.75 * rand(a.letter * 2.7 + 4);
      const ys = a.outer.map((p) => p[1]);
      const from = -t.h / 2 + (a.line ? 0 : low);
      for (let y = Math.ceil(Math.min(...ys) / row) * row; y < Math.max(...ys); y += row) {
        const cuts: number[] = [];
        for (const q of [a.outer, ...a.holes]) for (let e = 0, f = q.length - 1; e < q.length; f = e++) if (q[e][1] > y !== q[f][1] > y) cuts.push(((q[f][0] - q[e][0]) * (y - q[e][1])) / (q[f][1] - q[e][1]) + q[e][0]);
        cuts.sort((p, q) => p - q);
        const up = Math.max(0, Math.min(1, (y - from) / high));
        // The lower half is always on, so that the name can be read in a quiet part too.
        const need = up <= 0.12 ? 0 : Math.max(0, (up / own - 0.5) / 0.5);
        const c = blend(up < 0.5 ? blend("#2fd6c3", "#5d8bff", up * 2) : blend("#5d8bff", "#f05fb0", up * 2 - 1), "#0a1030", 0.12);
        for (let i = 0; i + 1 < cuts.length; i += 2) {
          const w = cuts[i + 1] - cuts[i];
          if (w < 0.03) continue;
          const x = (cuts[i] + cuts[i + 1]) / 2;
          const q: P2[] = [[-w / 2, -row * 0.34], [w / 2, -row * 0.34], [w / 2, row * 0.34], [-w / 2, row * 0.34]];
          kit.stamp(slab(q, 0.05, 0.006, 1, { flat: true }), { c, rough: 0.4, glow: 0.6, live: need }, x, y, 0.13);
          ways.push({ q: [[x - w / 2, y], [x + w / 2, y]], c, n: need });
        }
      }
      yield;
    }
    const close = yield* shine(ways, t.w, t.h, 0.2, 0.05, 0.07);
    yield;
    sheets = new Shine(lights([{ s: close, z: 0.215, power: 0.14 }, { s: yield* shine(ways, t.w, t.h, 0.85, 0.06, 0.36), z: 0.012, power: 0.5 }]), "bars");
  }
  yield;
  return done(kit, sheets, t, s, style !== "halo");
}
