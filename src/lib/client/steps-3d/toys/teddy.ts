import type { Character, Clay, Paint } from "./toy";
import { belt, dome, egg, fist, lerp, onto, patch, put, shoe, SIDES, skin, smile, smooth, TAU, turned } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** An old sewn teddy bear: curly plush with seams, button eyes, dungarees with a patch. */
const PLUSH: Paint = { slot: 1, stuff: "plush" };
const LIGHT: Paint = { slot: 2, stuff: "plush" };
const DENIM: Paint = { slot: 2, stuff: "cloth" };
const THREAD: Paint = { c: "#4a3026" };
const head = egg([0.246, 0.225, 0.218], [0, -0.03, 0]);
const body = turned([[0.001, -0.118], [0.11, -0.112], [0.185, -0.07], [0.213, 0.0], [0.22, 0.08], [0.213, 0.17], [0.197, 0.27], [0.17, 0.36], [0.12, 0.43], [0.07, 0.47]], 0.84, ([x, y, z]) => [x, y, z * (1 - 0.13 * smooth(0.14, 0.32, y))]);

/** Stitches across a seam. */
function seam(c: Clay, n: number, at: (k: number) => ReturnType<typeof put>, paint: Paint = THREAD) {
  for (let i = 0; i < n; i++) c.within(at((i + 0.5) / n), () => void c.bar([[-0.011, 0, 0], [0, 0, 0.004], [0.011, 0, 0]], 0.0036, 2, 3, paint));
}
/** A sewn-on button with four holes. */
function button(c: Clay, r: number, paint: Paint) {
  c.grid(16, 4, (u, v) => { const k = [1, 1.02, 0.86, 0.74, 0.0001][Math.round(v * 4)]; const z = [-0.006, 0.008, 0.013, 0.008, 0.008][Math.round(v * 4)]; return [Math.cos(u * TAU) * r * k, Math.sin(u * TAU) * r * k, z]; }, paint, { round: true, exact: true });
  for (const x of [-1, 1]) for (const y of [-1, 1]) dome(c, [x * r * 0.25, y * r * 0.25, 0.0085], [r * 0.14, r * 0.14, 0.001], 5, { c: "#080606" });
}
function face(c: Clay, hat: boolean) {
  const shade = (_x: number, y: number) => lerp(0.74, 1, smooth(-0.24, -0.1, y));
  c.grid(24, 12, skin(head, -Math.PI / 2, hat ? 0.75 : Math.PI / 2), { ...PLUSH, shade }, { round: true });
  c.hairs(hat ? 210 : 300, skin(head), { ...PLUSH, shade }, { long: 0.02, wide: 0.02, lift: 0.55, skip: (x, y, z) => (hat && y > 0.09) || (z > 0.13 && Math.abs(x) < 0.14) });
  for (const s of SIDES) {
    c.within(hat ? put([s * 0.225, 0.075, -0.01], s * 0.4, 0, -s * 1.15) : put([s * 0.18, 0.148, -0.005], s * 0.3, 0, -s * 0.62), () => {
      c.ball([0, 0, 0], [0.082, 0.08, 0.04], 14, 8, PLUSH);
      c.ball([0, -0.005, 0.02], [0.054, 0.052, 0.027], 11, 6, LIGHT);
    });
    c.within(onto(head, s * 0.38, 0.09, 1.005), () => {
      button(c, 0.036, { c: "#2a1a14", gloss: 0.95 });
      dome(c, [0.013, 0.017, 0.011], [0.0085, 0.0085, 0.003], 7, { c: "#ffffff", light: 0.35 });
    });
    c.bar([0.27, 0.38, 0.5].map((a, i) => head(s * a, [0.36, 0.41, 0.37][i], 1.012)), 0.0075, 3, 4, THREAD);
    patch(c, head, [s * 0.72, -0.24], [0.15, 0.13], 0.006, { slot: 1, c: [1.15, 0.8, 0.74], stuff: "plush" }, { seg: 12 });
  }
  // The muzzle is its own piece, with a seam down the middle and a nose of thread.
  const snout = egg([0.108, 0.082, 0.072], [0, -0.1, 0.178]);
  c.grid(18, 9, skin(snout), LIGHT, { round: true });
  c.grid(12, 4, (u, v) => { const [a, r] = [u * TAU, 1 - v]; const w = 1 - 0.3 * Math.max(0, -Math.sin(a)); return snout(Math.cos(a) * r * 0.37 * w, 0.52 + Math.sin(a) * r * 0.29, 1.0 + 0.1 * Math.sqrt(1 - r * r) + 0.01); }, { c: "#3a231c", gloss: 0.35, stuff: "knit" }, { round: true, exact: true });
  c.bar([snout(0, 0.3, 1.02), snout(0, 0.05, 1.02), snout(0, -0.22, 1.02)], 0.0065, 3, 4, THREAD);
  smile(c, snout, -0.24, 0.5, 0.3, 0.007, THREAD, 1.015);
  if (!hat) seam(c, 6, (k) => onto(head, 0, lerp(0.5, 1.35, k), 1.006));
}
/** A knitted winter hat with a bobble. */
function bobble(c: Clay) {
  const wool: Paint = { slot: 3, stuff: "knit" };
  c.grid(24, 6, (u, v) => { const a = u * TAU; const p = (v * Math.PI) / 2; const rib = 1 + 0.018 * Math.cos(a * 12) * (1 - v); return [Math.sin(a) * Math.cos(p) ** 0.8 * 0.236 * rib, 0.085 + Math.sin(p) * 0.155, Math.cos(a) * Math.cos(p) ** 0.8 * 0.215 * rib]; }, wool, { round: true });
  c.grid(24, 5, (u, v) => { const [a, b] = [u * TAU, v * TAU]; const q = 0.242 - Math.cos(b) * 0.017; return [Math.sin(a) * q, 0.088 - Math.sin(b) * 0.034, Math.cos(a) * q * 0.92]; }, { c: "#f0e6d3", stuff: "knit" }, { round: true, exact: true });
  const ball = egg([0.043, 0.04, 0.043], [0, 0.268, 0]);
  c.grid(10, 6, skin(ball), { c: "#f0e6d3", stuff: "plush" }, { round: true });
  c.hairs(70, skin(ball), { c: "#f0e6d3", stuff: "plush" }, { long: 0.024, wide: 0.015, lift: 0.8 });
}

export const TEDDY: Character = {
  ...figureOf("teddy"),
  soft: true,
  grip: "denim",
  handSlots: ["plush", "light"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["plush", "denim", "buttons"],
      build(c) {
        c.grid(22, 8, (u, v) => body.at(u * TAU, lerp(0.14, 0.468, v)), { ...PLUSH, shade: (_x, y) => lerp(1, 0.7, smooth(0.38, 0.46, y)) }, { round: true, exact: true });
        // The trousers reach over the belly; a bib, two straps, a pocket, a patch on one... on both hips.
        c.grid(22, 7, (u, v) => { const y = lerp(-0.117, 0.17, v); return body.at(u * TAU, y, 1 + 0.035 * smooth(-0.08, 0, y)); }, { ...DENIM, shade: (_x, y) => lerp(0.62, 1, smooth(-0.1, -0.02, y)) }, { round: true, exact: true });
        belt(c, body, 0.168, 0.0125, { ...DENIM, c: [1.25, 1.25, 1.25] }, 22, 3, 1.04);
        c.grid(10, 6, (u, v) => { const k = u * 2 - 1; const q = Math.max(0.002, 1 - Math.max(Math.abs(k), 0) ** 10); return body.at(k * 0.62, lerp(0.15, 0.345, v), 1.02 + 0.028 * q); }, DENIM, { exact: true });
        c.bar([[-0.62, 0.17], [-0.62, 0.34], [-0.55, 0.35], [0, 0.352], [0.55, 0.35], [0.62, 0.34], [0.62, 0.17]].map(([a, y]) => body.at(a, y, 1.042)), 0.0075, 16, 4, { ...DENIM, c: [1.25, 1.25, 1.25] });
        c.grid(8, 4, (u, v) => { const k = u * 2 - 1; return body.at(k * 0.27 * (1 - 0.12 * (1 - v)), lerp(0.215, 0.3, v), 1.065 - 0.02 * Math.abs(k) ** 8); }, { ...DENIM, c: [0.84, 0.84, 0.84] }, { exact: true });
        for (const s of SIDES) {
          // A strap from the bib over the shoulder to the back.
          c.grid(2, 10, (u, v) => { const t = lerp(-0.12, 1.1, v); const a = t * Math.PI; const x = s * (0.108 + (u - 0.5) * 0.044 * (Math.cos(a) > -0.2 ? 1 : 1)); const y = 0.3 + 0.165 * Math.sin(Math.min(Math.PI, Math.max(0, a))) ** 0.7 - Math.max(0, t - 1) * 1.6 - Math.max(0, -t) * 0.3; return [x, y, Math.cos(Math.min(Math.PI, Math.max(0, a))) * (Math.cos(a) > 0 ? 0.15 : 0.15)]; }, { ...DENIM, c: [1.1, 1.1, 1.1] }, { exact: true });
          c.within(put([s * 0.108, 0.318, 0.153], s * 0.5, -0.2), () => button(c, 0.0195, { slot: 3, stuff: "metal", gloss: 0.7 }));
        }
        c.ball([0, -0.01, -0.195], [0.045, 0.045, 0.036], 9, 6, PLUSH);
      },
    },
    { name: "head", bones: ["head"], slots: ["plush", "light"], only: "ears", build: (c) => face(c, false) },
    { name: "head with hat", bones: ["head"], slots: ["plush", "light", "hat"], only: "winter hat", build: (c) => (face(c, true), bobble(c)) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["plush"],
      build(c) {
        const a = turned([[0.001, -0.07], [0.05, -0.052], [0.071, -0.005], [0.069, 0.08], [0.063, 0.18], [0.058, 0.27], [0.001, 0.34]]);
        c.grid(12, 8, a.skin, PLUSH, { round: true, exact: true });
        c.hairs(40, a.skin, PLUSH, { long: 0.018, wide: 0.02, lift: 0.55, part: [0.1, 0.9] });
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["plush", "light"],
      build(c) {
        c.lathe([[0.001, -0.057], [0.039, -0.043], [0.055, 0], [0.053, 0.1], [0.055, 0.19], [0.048, 0.24], [0.03, 0.262]], 12, PLUSH);
        seam(c, 4, (k) => put([0, lerp(0.03, 0.17, k), 0.0555]));
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["denim"], build: (c) => void c.lathe([[0.001, -0.08], [0.064, -0.064], [0.094, -0.005], [0.096, 0.1], [0.092, 0.2], [0.082, 0.27], [0.001, 0.33]], 13, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.66, 1, smooth(0, 0.1, y)) }) },
    {
      name: "shin",
      bones: ["shinL", "shinR"],
      slots: ["denim", "plush"],
      build(c) {
        c.lathe([[0.001, -0.08], [0.06, -0.064], [0.083, -0.01], [0.084, 0.08], [0.09, 0.12]], 13, { slot: 1, stuff: "cloth" });
        // Turned-up ends.
        c.lathe([[0.086, 0.112], [0.1, 0.116], [0.102, 0.155], [0.088, 0.16]], 13, { slot: 1, c: [1.35, 1.35, 1.35], stuff: "cloth" });
        c.lathe([[0.07, 0.13], [0.072, 0.2], [0.07, 0.26]], 12, { ...PLUSH, slot: 2 });
      },
    },
    {
      name: "paw",
      bones: ["shoeL", "shoeR"],
      slots: ["plush", "light"],
      build(c) {
        shoe(c, PLUSH, { w: 0.084, h: 0.09, l: 0.125, seg: 14 });
        // The light sole turns up in front.
        c.within(put([0, -0.056, 0.157], 0, -0.25), () => { dome(c, [0, 0, 0], [0.056, 0.032, 0.014], 14, LIGHT); });
      },
    },
  ],
  hand(c, move) {
    fist(c, move, PLUSH, { rolls: 0.1 });
  },
};

