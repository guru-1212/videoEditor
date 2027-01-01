/** Real 3D things for the wall of the "Beat Steps" scene: made in code, one draw call each, the longer side is 1. */
import * as T from "three";
import { finish, type Work } from "./work";
import { arc, at, Kit, puck, roundCorners, roundRect, puff, slab, soften, thingMaterial, tube, turned, type P2, type Surf } from "./kit";

const TAU = Math.PI * 2;
// Few, quiet colours, so any of them fit together.
const CREAM: Surf = { c: "#dccfb9", rough: 0.42 };
const DARK: Surf = { c: "#262b3b", rough: 0.4 };
const SOFTDARK: Surf = { c: "#30364a", rough: 0.75 };
const GOLD: Surf = { c: "#e2b878", rough: 0.2, metal: 1 };
const STEEL: Surf = { c: "#c9d0de", rough: 0.22, metal: 1 };
const CORAL: Surf = { c: "#d3705f", rough: 0.4 };
const BLUE: Surf = { c: "#6f93cf", rough: 0.4 };
const LILAC: Surf = { c: "#9a86d6", rough: 0.24 };
const GLASS: Surf = { c: "#141a2c", rough: 0.06, metal: 0.35 };
const ball = (n = 16, m = 11) => new T.SphereGeometry(1, n, m);
/** Its axis towards the viewer. */
const FRONT = Math.PI / 2;

function headphones() {
  const k = new Kit();
  const bow: P2[] = arc(0.4, Math.PI * 0.97, Math.PI * 0.03, 24).map(([x, y]) => [x, y * 1.08 + 0.02]);
  k.add(tube(bow, 0.026, 0.075, { sides: 8 }), CREAM);
  k.add(tube(arc(0.366, Math.PI * 0.82, Math.PI * 0.18, 16).map(([x, y]) => [x, y * 1.08 + 0.02]), 0.026, 0.06, { sides: 7 }), SOFTDARK);
  for (const s of [-1, 1]) {
    const m = (x: number, y: number, z = 0) => at(s * x, y, z, 0, 0, (-s * Math.PI) / 2 + s * 0.1);
    k.add(slab(roundRect(0.05, 0.2, 0.024, 3), 0.06, 0.012, 1, { back: true }), GOLD, at(s * 0.413, -0.03, -0.03, 0, 0, s * 0.06));
    k.add(puck(0.2, 0.1, 0.04, 26), CREAM, m(0.43, -0.17));
    k.add(puck(0.135, 0.03, 0.012, 24, 1), GOLD, m(0.487, -0.176));
    k.add(puck(0.112, 0.03, 0.012, 22, 1), CREAM, m(0.494, -0.177));
    k.add(new T.TorusGeometry(0.145, 0.058, 8, 24).rotateX(Math.PI / 2), SOFTDARK, m(0.35, -0.162));
    k.add(puck(0.13, 0.04, 0.01, 16, 1), DARK, m(0.365, -0.164));
  }
  return k.build([0.16, -0.62, 0.06]);
}

const WIRE: Surf = { c: "#aab2c4", rough: 0.35, metal: 1 };
function microphone() {
  const k = new Kit();
  k.add(turned([[0, -0.62], [0.05, -0.62], [0.062, -0.61], [0.066, -0.59], [0.082, -0.1], [0.1, 0.12], [0.104, 0.15]], 26), DARK);
  k.add(turned([[0.1, 0.13], [0.118, 0.14], [0.124, 0.155], [0.124, 0.185], [0.118, 0.2], [0.1, 0.21]], 26), GOLD);
  k.add(turned([[0.1, 0.2], [0.13, 0.235], [0.15, 0.27]], 26), DARK);
  // The head: fine wires over a dark ball.
  const head = at(0, 0.385, 0, 0, 0, 0, 0.168, 0.175, 0.168);
  k.add(ball(22, 14), { c: "#7a8297", rough: 0.42, metal: 0.9 }, head);
  for (let i = -4; i <= 4; i++) {
    if (!i) continue;
    const a = (i / 5) * (Math.PI / 2);
    k.add(new T.TorusGeometry(0.17 * Math.cos(a), 0.0045, 3, 20).rotateX(Math.PI / 2), WIRE, at(0, 0.385 + 0.177 * Math.sin(a), 0));
  }
  for (let i = 0; i < 9; i++) k.add(new T.TorusGeometry(0.172, 0.0042, 3, 22), WIRE, at(0, 0.385, 0, 0, (i / 9) * Math.PI, 0));
  k.add(new T.TorusGeometry(0.172, 0.019, 7, 26).rotateX(Math.PI / 2), STEEL, at(0, 0.385, 0));
  k.add(slab(roundRect(0.034, 0.1, 0.017), 0.02, 0.008, 2), CORAL, at(0, -0.02, 0.078, -0.06));
  return k.build([-0.35, 0, -0.62]);
}

function note() {
  const k = new Kit();
  for (const [x, y] of [[-0.3, -0.36], [0.22, -0.26]]) {
    k.add(ball(24, 16), LILAC, at(x, y, 0.08, 0, 0, 0.42, 0.172, 0.125, 0.1));
    k.add(turned([[0, 0.03], [0.033, 0.03], [0.033, 0.03], [0.033, 0.64], [0.033, 0.64], [0, 0.64]], 14), LILAC, at(x + 0.13, y, 0.08));
  }
  k.add(slab(roundCorners([[-0.2, 0.18], [0.392, 0.296], [0.392, 0.49], [-0.2, 0.374]], 0.035, 3), 0.13, 0.034, 4, { back: true }), LILAC, at(0, 0, 0.015));
  return k.build([0.1, -0.32, 0.04]);
}

function boombox() {
  const k = new Kit();
  k.add(slab(roundRect(1, 0.56, 0.09, 6), 0.26, 0.035, 3, { back: true }), { ...BLUE, rough: 0.5 });
  k.add(slab(roundRect(0.93, 0.49, 0.06, 5), 0.02, 0.01, 1), CREAM, at(0, 0, 0.25));
  for (const s of [-1, 1]) {
    const m = at(s * 0.295, -0.035, 0.269, FRONT);
    k.add(turned([[0.18, 0], [0.178, 0.026], [0.165, 0.036], [0.15, 0.032], [0.145, 0.016], [0.145, 0.016], [0.135, 0.022], [0.122, 0.02], [0.06, 0.005], [0.06, 0.005], [0.048, 0.016], [0.03, 0.024], [0, 0.027]], 32), (_, p) => (Math.hypot(p.x, p.z) > 0.143 ? STEEL : Math.hypot(p.x, p.z) < 0.055 ? GOLD : SOFTDARK), m);
  }
  k.add(slab(roundRect(0.2, 0.13, 0.022), 0.016, 0.007, 2), DARK, at(0, -0.06, 0.268));
  for (const s of [-1, 1]) k.add(puck(0.026, 0.012, 0.004, 14, 1), CREAM, at(s * 0.046, -0.06, 0.287, FRONT));
  k.add(slab(roundRect(0.56, 0.055, 0.02), 0.014, 0.006, 2), GLASS, at(-0.14, 0.175, 0.268));
  k.add(slab(roundRect(0.008, 0.045, 0.003, 2), 0.004, 0.002, 1), { ...CORAL, glow: 0.6 }, at(-0.22, 0.175, 0.281));
  for (const x of [0.235, 0.34]) k.add(puck(0.034, 0.04, 0.008, 18, 2), GOLD, at(x, 0.175, 0.28, FRONT));
  for (let i = 0; i < 4; i++) k.add(slab(roundRect(0.036, 0.022, 0.006, 2), 0.014, 0.005, 1), i ? CREAM : CORAL, at(-0.067 + i * 0.045, 0.045, 0.268));
  k.add(tube(roundCorners([[-0.34, 0.2], [-0.34, 0.43], [0.34, 0.43], [0.34, 0.2]], 0.08, 5).filter((p) => p[1] > 0.22).sort((a, b) => a[0] - b[0] || (a[0] < 0 ? a[1] - b[1] : b[1] - a[1])), 0.026, 0.035, { sides: 10, z: 0.13 }), DARK);
  return k.build([0.14, -0.36, 0.03]);
}

function vinyl() {
  const k = new Kit();
  const sleeve = slab(roundRect(0.8, 0.8, 0.02, 3), 0.05, 0.012, 2);
  k.add(sleeve, { ...CREAM, rough: 0.7 });
  // Its cover: a quiet sun over two hills.
  k.add(slab(arc(0.2, 0, TAU, 32).slice(0, -1), 0.012, 0.004, 1), { ...CORAL, rough: 0.6 }, at(-0.06, 0.08, 0.05));
  const hill = (r: number, c: string, y: number, z: number, x: number) => k.add(slab([[-0.36, -0.36], [0.36, -0.36], ...Array.from({ length: 17 }, (_, i): P2 => { const u = 0.36 - (i / 16) * 0.72; return [u, y + r * Math.cos((u - x) * 4.2)]; })], 0.01, 0.003, 1), { c, rough: 0.65 }, at(0, 0, z));
  hill(0.11, "#6f86b8", -0.13, 0.054, 0.16);
  hill(0.09, "#39456a", -0.24, 0.062, -0.18);
  const groove: P2[] = [[0, 0.016], [0.013, 0.016], [0.0145, 0.016]];
  groove.push([0.13, 0.016], [0.13, 0.016], [0.135, 0.012], [0.15, 0.012]);
  for (let i = 0; i < 11; i++) { const r = 0.15 + i * 0.0185; groove.push([r, 0.011], [r + 0.009, 0.0145], [r + 0.0185, 0.011]); }
  groove.push([0.36, 0.014], [0.368, 0.01], [0.37, 0], [0.366, -0.008]);
  k.add(turned(groove.reverse(), 48), (_, p) => { const r = Math.hypot(p.x, p.z); return r < 0.014 ? DARK : r < 0.131 ? { ...CORAL, rough: 0.5 } : { c: "#1b1d27", rough: 0.26, metal: 0.3 }; }, at(0.44, 0, 0.022, FRONT));
  return k.build([0.12, -0.34, 0.1]);
}

function camera() {
  const k = new Kit();
  k.add(slab(roundRect(1, 0.62, 0.11, 6), 0.27, 0.035, 3, { back: true }), CREAM);
  k.add(slab(roundRect(1.006, 0.33, 0.01, 1), 0.24, 0.004, 1), { ...SOFTDARK, c: "#39415a" }, at(0, -0.055, 0.034));
  k.add(slab(roundRect(1.0, 0.33, 0.02, 2), 0.012, 0.004, 1), { ...SOFTDARK, c: "#39415a" }, at(0, -0.055, 0.265));
  // The hump with its little window.
  k.add(slab(roundCorners([[-0.17, 0.28], [0.17, 0.28], [0.12, 0.41], [-0.12, 0.41]], [0.01, 0.01, 0.04, 0.04], 3), 0.22, 0.025, 3, { back: true }), CREAM, at(0.02, 0, 0.05));
  k.add(slab(roundRect(0.15, 0.062, 0.016), 0.014, 0.006, 1), GLASS, at(0.02, 0.335, 0.262));
  const lens = at(0.02, -0.045, 0.27, FRONT);
  k.add(turned([[0.262, -0.02], [0.262, 0.03], [0.255, 0.04], [0.235, 0.045], [0.235, 0.045], [0.232, 0.1], [0.224, 0.112], [0.205, 0.116]], 40), STEEL, lens);
  k.add(turned([[0.208, 0.114], [0.205, 0.17], [0.196, 0.182], [0.176, 0.184], [0.168, 0.176], [0.168, 0.176], [0.13, 0.13], [0.13, 0.13], [0.128, 0.126]], 40), DARK, lens);
  k.add(turned([[0.208, 0.14], [0.2095, 0.142], [0.2095, 0.15], [0.208, 0.152]], 40), GOLD, lens);
  k.add(turned([[0.132, 0.128], [0.11, 0.146], [0.07, 0.16], [0, 0.166]], 30), { c: "#2b3f78", rough: 0.05, metal: 0.55 }, lens);
  k.add(puck(0.05, 0.05, 0.012, 20, 2), GOLD, at(0.34, 0.325, 0.14));
  k.add(puck(0.075, 0.04, 0.012, 24, 2), STEEL, at(-0.34, 0.32, 0.14));
  k.add(puck(0.03, 0.02, 0.008, 16, 2), { ...CORAL, rough: 0.25 }, at(0.39, 0.19, 0.272, FRONT));
  k.add(slab(roundRect(0.15, 0.075, 0.02), 0.016, 0.007, 2), { c: "#f2ead8", rough: 0.15, glow: 0.12 }, at(-0.34, 0.2, 0.268));
  return k.build([0.16, -0.4, 0.04]);
}

function* heart() {
  const q: P2[] = Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * TAU; return [(16 * Math.sin(t) ** 3) / 33, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 33]; });
  const k = new Kit();
  k.add(yield* puff(soften(q, 76, 5), 0.66, 0.1, 0.34, 9, [0, -0.02]), (_, p) => ({ c: p.z < 0 ? "#8a324c" : "#c8506c", rough: 0.2 }));
  return k.build([0.1, -0.22, 0.14]);
}

const starPoints = (n: number, a: number, b: number): P2[] => Array.from({ length: n * 2 }, (_, i) => { const w = Math.PI / 2 + (i / (n * 2)) * TAU; const r = i % 2 ? b : a; return [r * Math.cos(w), r * Math.sin(w)]; });
function* star() {
  const k = new Kit();
  const q = roundCorners(starPoints(5, 0.58, 0.315), Array.from({ length: 10 }, (_, i) => (i % 2 ? 0.05 : 0.16)), 6);
  k.add(yield* puff(q, 0.72, 0.09, 0.32), (_, p) => ({ c: p.z < 0 ? "#a87838" : "#e9be79", rough: 0.24, metal: 0.55 }));
  return k.build([0.08, -0.2, -0.16]);
}

function* bolt() {
  const k = new Kit();
  const q = roundCorners([[0.1, 0.56], [-0.3, -0.06], [-0.05, -0.06], [-0.13, -0.56], [0.3, 0.12], [0.05, 0.12], [0.22, 0.56]], [0.07, 0.09, 0.03, 0.16, 0.09, 0.03, 0.09], 5);
  k.add(yield* puff(soften(q, 84, 2), 0.95, 0.09, 0.17, 8, [0, 0.03]), (_, p) => ({ c: p.z < 0 ? "#b5742f" : "#f2b84c", rough: 0.22 }));
  return k.build([0.1, -0.4, 0]);
}

function crown() {
  const k = new Kit();
  const [n, per, R, r] = [5, 10, 0.4, 0.355];
  const N = n * per;
  /** Its upper edge: soft points. */
  const top = (i: number) => { const u = Math.abs((((i / per) % 1) + 1) % 1 - 0.5) * 2; return 0.15 + 0.27 * u ** 1.35; };
  const lean = (y: number) => 1 + 0.34 * y;
  const [pos, nor, idx]: number[][] = [[], [], []];
  const rows = 3;
  for (const [rad, s] of [[R, 1], [r, -1]])
    for (let i = 0; i <= N; i++) {
      const w = (i / N) * TAU;
      for (let j = 0; j <= rows; j++) { const y = (top(i) * j) / rows; pos.push(rad * lean(y) * Math.sin(w), y, rad * lean(y) * Math.cos(w)); nor.push(s * Math.sin(w) * 0.95, -s * 0.31, s * Math.cos(w) * 0.95); }
    }
  const c = rows + 1;
  const half = (N + 1) * c;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < rows; j++) {
      const [a, b] = [i * c + j, (i + 1) * c + j];
      idx.push(a, b, b + 1, a, b + 1, a + 1, half + a, half + b + 1, half + b, half + a, half + a + 1, half + b + 1);
    }
  const rim = pos.length / 3;
  for (let i = 0; i <= N; i++) { const w = (i / N) * TAU; const y = top(i); for (const rad of [R, r]) { const s = rad === R ? 0.7 : -0.5; pos.push(rad * lean(y) * Math.sin(w), y, rad * lean(y) * Math.cos(w)); nor.push(Math.sin(w) * s, 0.6, Math.cos(w) * s); } }
  for (let i = 0; i < N; i++) { const a = rim + i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  k.add(g, { ...GOLD, rough: 0.24 });
  k.add(new T.TorusGeometry(0.392, 0.03, 7, 34).rotateX(Math.PI / 2), GOLD, at(0, 0.005, 0));
  k.add(new T.TorusGeometry(0.42, 0.016, 5, 34).rotateX(Math.PI / 2), GOLD, at(0, 0.105, 0));
  for (let i = 0; i < n; i++) {
    const w = (i / n) * TAU;
    const y = 0.445;
    k.add(ball(12, 8), { ...GOLD, rough: 0.14 }, at(0.385 * lean(y) * Math.sin(w), y, 0.385 * lean(y) * Math.cos(w), 0, 0, 0, 0.046));
    const v = ((i + 0.5) / n) * TAU;
    k.add(ball(10, 7), i % 2 ? { c: "#a8405c", rough: 0.08, metal: 0.25 } : { c: "#4a67b8", rough: 0.08, metal: 0.25 }, at(0.41 * Math.sin(v), 0.062, 0.41 * Math.cos(v), 0, v, 0, 0.042, 0.036, 0.024));
  }
  k.add(ball(22, 10), { c: "#7a3350", rough: 0.8 }, at(0, 0.04, 0, 0, 0, 0, 0.35, 0.13, 0.35));
  return k.build([0.12, 0.16, 0.12]);
}

function cricket() {
  const k = new Kit();
  const wood: Surf = { c: "#dcb987", rough: 0.5 };
  const bat = at(0.02, 0.06, 0.06, 0, 0, -0.7);
  const blade = roundCorners([[-0.118, -0.54], [0.118, -0.54], [0.122, -0.1], [0.12, 0.1], [0.034, 0.2], [-0.034, 0.2], [-0.12, 0.1], [-0.122, -0.1]], [0.06, 0.06, 0.1, 0.05, 0.03, 0.03, 0.05, 0.1], 4);
  k.add(slab(blade, 0.085, 0.022, 3, { back: true }), (part, p) => (part === SIDE_ ? { c: "#c39a66", rough: 0.55 } : p.y < -0.5 ? { c: "#cda873", rough: 0.5 } : wood), bat);
  // A plain sticker: no brand.
  k.add(slab(roundRect(0.17, 0.2, 0.018), 0.006, 0.002, 1), { ...BLUE, rough: 0.35 }, bat.clone().multiply(at(0, -0.14, 0.084)));
  // Where the handle goes into the wood.
  k.add(slab([[-0.034, 0.19], [0, 0.03], [0.034, 0.19]], 0.004, 0.001, 1), { c: "#b98a52", rough: 0.55 }, bat.clone().multiply(at(0, 0, 0.084)));
  k.add(slab(roundRect(0.17, 0.03, 0.006, 2), 0.006, 0.002, 1), { ...CREAM }, bat.clone().multiply(at(0, -0.27, 0.084)));
  const grip: P2[] = [[0.03, 0.17]];
  for (let i = 0; i < 9; i++) grip.push([0.037, 0.2 + i * 0.034], [0.031, 0.217 + i * 0.034]);
  grip.push([0.036, 0.51], [0.04, 0.53], [0.03, 0.55], [0, 0.552]);
  k.add(turned(grip, 16), { ...DARK, rough: 0.6 }, bat.clone().multiply(at(0, 0, 0.042)));
  const b = at(0.235, -0.255, 0.15, 0.25, -0.35, 0.5);
  k.add(ball(28, 20), { c: "#a63333", rough: 0.24 }, b.clone().multiply(at(0, 0, 0, 0, 0, 0, 0.165)));
  for (const [x, w] of [[0, 0.008], [0.027, 0.004], [-0.027, 0.004]]) k.add(new T.TorusGeometry(Math.sqrt(0.1655 ** 2 - x * x), w, 4, 36).rotateY(Math.PI / 2), { c: "#efe2c8", rough: 0.6 }, b.clone().multiply(at(x, 0, 0)));
  return k.build([0.14, -0.28, 0]);
}
const SIDE_ = 2;

function rocket() {
  const k = new Kit();
  const body: P2[] = [[0.1, -0.3], [0.12, -0.29], [0.15, -0.2], [0.168, -0.08], [0.17, 0.03], [0.158, 0.15], [0.135, 0.25]];
  k.add(turned(body, 32), CREAM);
  k.add(turned([[0.135, 0.25], [0.1, 0.345], [0.055, 0.425], [0.02, 0.462], [0, 0.47]], 32), CORAL);
  k.add(new T.TorusGeometry(0.137, 0.012, 6, 32).rotateX(Math.PI / 2), GOLD, at(0, 0.25, 0));
  k.add(turned([[0, -0.38], [0.075, -0.38], [0.095, -0.365], [0.1, -0.35], [0.09, -0.3], [0.1, -0.29]], 24), DARK);
  const fin = roundCorners([[0.1, -0.02], [0.3, -0.24], [0.3, -0.42], [0.1, -0.28]], [0.02, 0.08, 0.05, 0.02], 4);
  for (let i = 0; i < 3; i++) k.add(slab(fin, 0.06, 0.022, 3, { back: true }), CORAL, at(0, 0, 0, 0, (i / 3) * TAU + Math.PI / 6 + Math.PI, 0).multiply(at(0, 0, -0.03)));
  k.add(new T.TorusGeometry(0.068, 0.02, 10, 26), GOLD, at(0, 0.09, 0.163, -0.06));
  k.add(ball(18, 10), { c: "#31508f", rough: 0.06, metal: 0.4 }, at(0, 0.09, 0.152, 0, 0, 0, 0.066, 0.066, 0.03));
  k.add(turned([[0, -0.6], [0.03, -0.54], [0.062, -0.45], [0.066, -0.41], [0.05, -0.37]], 18), { c: "#f0a050", rough: 0.5, glow: 0.75 });
  return k.build([-0.3, 0.1, -0.62]);
}

const MAKE: Record<string, { name: string; make: () => T.BufferGeometry | Work<T.BufferGeometry> }> = {
  headphones: { name: "Headphones", make: headphones },
  microphone: { name: "Microphone", make: microphone },
  note: { name: "Music note", make: note },
  boombox: { name: "Boombox", make: boombox },
  vinyl: { name: "Record", make: vinyl },
  camera: { name: "Camera", make: camera },
  heart: { name: "Heart", make: heart },
  star: { name: "Star", make: star },
  bolt: { name: "Lightning", make: bolt },
  crown: { name: "Crown", make: crown },
  cricket: { name: "Cricket", make: cricket },
  rocket: { name: "Rocket", make: rocket },
};
export const WALL_OBJECTS = Object.entries(MAKE).map(([id, x]) => ({ id, name: x.name }));

const ready = new Map<string, T.BufferGeometry>();
let shared: T.MeshStandardMaterial | null = null;
export const isObject = (id: string) => id in MAKE;
/** Is its shape there already? */
export const objectReady = (id: string) => ready.has(id);
/** Makes its shape, in small pieces of work. */
export function* objectWork(id: string): Work<T.BufferGeometry> {
  const made = ready.get(id) ?? MAKE[id].make();
  const g = made instanceof T.BufferGeometry ? made : yield* made;
  // (The export may have been quicker.)
  const there = ready.get(id) ?? g;
  ready.set(id, there);
  return there;
}
/** One of them, 1 unit large, its back at z = 0. The same geometry and material are used again for each copy. */
export function wallObject(id: string): T.Mesh | null {
  if (!isObject(id)) return null;
  const mesh = new T.Mesh(ready.get(id) ?? finish(objectWork(id)), (shared ??= thingMaterial()));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
