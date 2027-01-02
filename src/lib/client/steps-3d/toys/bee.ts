import type { Character, Clay, Paint } from "./toy";
import { cap, cheek, egg, eyes, fist, leaf, lerp, pad, patch, put, SIDES, shoe, skin, smile, smooth, TAU, turned } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A round fluffy bee in the dark: a light in its belly, wings on its back. */
const FUR: Paint = { slot: 1, stuff: "fur" };
const DARK: Paint = { slot: 2, stuff: "plush" };
const body = turned([[0.001, -0.115], [0.08, -0.11], [0.15, -0.08], [0.195, -0.02], [0.214, 0.06], [0.208, 0.15], [0.182, 0.225], [0.168, 0.275], [0.164, 0.33], [0.155, 0.4], [0.138, 0.455], [0.11, 0.5], [0.07, 0.525]], 0.8);
const head = egg([0.232, 0.218, 0.214], [0, -0.02, 0]);
const face0 = egg([0.232 * 1.034, 0.218 * 1.034, 0.214 * 1.034], [0, -0.02, 0]);
/** Warm light from inside, strongest low in the belly. */
const warm = (_x: number, y: number) => 0.8 * smooth(0.25, 0.06, y);

/** One stripe of the body with its hair. */
function band(c: Clay, from: number, to: number, paint: Paint, hairs: number, long: number) {
  const f = (u: number, v: number) => body.at(u * TAU, lerp(from, to, v));
  c.grid(22, Math.max(1, Math.round((to - from) / 0.035)), f, paint, { round: true, exact: true });
  c.hairs(hairs, f, paint, { long, wide: 0.03, lift: 0.26, part: [0, 1] });
}
function face(c: Clay, capped: boolean) {
  const shade = (_x: number, y: number) => lerp(0.72, 1, smooth(-0.23, -0.1, y));
  c.grid(20, 10, skin(head, -Math.PI / 2, capped ? 0.7 : Math.PI / 2), { ...FUR, shade }, { round: true });
  // No hair on the face, and none under the cap.
  const bare = (x: number, y: number, z: number) => (z > 0.1 && (x / 0.195) ** 2 + ((y + 0.015) / 0.155) ** 2 < 1) || (capped && y > 0.1);
  c.hairs(capped ? 360 : 560, skin(head), { ...FUR, shade }, { long: 0.05, wide: 0.026, lift: 0.34, skip: bare });
  patch(c, head, [0, -0.05], [0.84, 0.62], 0.036, { c: "#f4dcae", stuff: "plush" }, { seg: 20, rings: 3, fade: (k) => { const q = smooth(0.7, 1, k); return [1, lerp(1, 0.86, q), lerp(1, 0.62, q)]; } });
  eyes(c, head, { yaw: 0.37, pitch: 0.04, w: 0.044, h: 0.057, k: 1.028 });
  for (const s of SIDES) {
    cheek(c, face0, [s * 0.63, -0.3], 0.16, { c: "#f4cfa4", stuff: "plush" }, 0.5);
    // Feelers.
    c.bar([[s * 0.085, 0.17, 0.03], [s * 0.1, 0.24, 0.03], [s * 0.125, 0.285, 0.04], [s * 0.165, 0.31, 0.055]], 0.0085, 5, 4, { slot: 2, gloss: 0.3 });
    c.ball([s * 0.172, 0.314, 0.058], [0.026, 0.026, 0.026], 8, 5, { slot: 2, gloss: 0.5 });
  }
  smile(c, head, -0.31, 0.14, 0.09, 0.0072, { c: "#5a2c1c", gloss: 0.4 }, 1.036);
}

export const BEE: Character = {
  ...figureOf("bee"),
  soft: true,
  grip: "stripes",
  handSlots: ["gloves", "hat"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["fur", "stripes", "light"],
      build(c) {
        const glow: Paint = { slot: 3, stuff: "fur", light: warm };
        band(c, -0.114, -0.03, { ...glow, shade: (_x, y) => lerp(0.75, 1, smooth(-0.11, -0.05, y)) }, 75, 0.036);
        band(c, -0.03, 0.03, { ...DARK, stuff: "fur" }, 84, 0.036);
        band(c, 0.03, 0.095, glow, 105, 0.036);
        band(c, 0.095, 0.155, { ...DARK, stuff: "fur" }, 100, 0.036);
        band(c, 0.155, 0.225, glow, 100, 0.036);
        // The collar: long light hair.
        const f = (u: number, v: number) => body.at(u * TAU, lerp(0.225, 0.515, v));
        c.grid(22, 7, f, { ...FUR, c: [1.1, 1.14, 1.3] }, { round: true, exact: true });
        c.hairs(340, f, { ...FUR, c: [1.1, 1.14, 1.3] }, { long: 0.07, wide: 0.029, lift: 0.42, part: [0, 0.97] });
        c.lathe([[0.001, 0.07], [0.016, 0.04], [0.024, 0]], 7, { slot: 2, gloss: 0.5 }, { move: put([0, -0.05, -0.145], 0, -1.9) });
      },
    },
    { name: "head with cap", bones: ["head"], slots: ["fur", "stripes", "hat"], only: "cap", build: (c) => (face(c, true), cap(c, [0.246, 0.165, 0.238], 0.1, { cloth: { slot: 3, stuff: "cloth" }, button: { slot: 3, c: [1.3, 1.3, 1.3], stuff: "cloth" }, peak: 0.085, drop: 0.04 })) },
    { name: "head", bones: ["head"], slots: ["fur", "stripes", "hat"], only: "bare", build: (c) => face(c, false) },
    {
      name: "wings",
      bones: ["chest"],
      slots: ["light"],
      glass: true,
      build(c) {
        for (const s of SIDES)
          for (const [w, h, roll, y, yaw] of [[0.135, 0.5, 0.8, 0.33, 0.25], [0.095, 0.34, 1.62, 0.28, 0.3]] as const)
            c.within(put([s * 0.045, y, -0.165], s * yaw, -0.12, -s * roll), () => {
              const wide = (v: number) => Math.sin(Math.PI * Math.min(1, v * 0.93 + 0.05) ** 0.72 * 0.99) ** 0.8;
              c.grid(6, 7, (u, v) => { const k = u * 2 - 1; return [k * w * wide(v), v * h, -0.02 * k * k * wide(v)]; }, { c: "#c3dcec", gloss: 0.9, light: 0.34 }, { exact: true });
              const vein: Paint = { c: "#f3f8ff", gloss: 0.3, light: 0.62 };
              c.bar(Array.from({ length: 13 }, (_, i) => { const a = -1 + (i / 12) * 2; const v = 1 - a * a * 0.97; const side = a < 0 ? -1 : 1; return [side * w * wide(v) * (v > 0.995 ? 0 : 1), v * h, -0.02 * wide(v)] as const; }), 0.0048, 13, 3, vein);
              for (const k of [-0.4, 0.3]) c.bar([0.04, 0.4, 0.86].map((v) => [k * w * wide(v) * 0.9, v * h, -0.01] as const), 0.0034, 4, 3, vein);
            });
      },
    },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["fur", "stripes"],
      build(c) {
        c.lathe([[0.001, -0.055], [0.036, -0.042], [0.05, -0.005], [0.046, 0.08], [0.043, 0.2], [0.04, 0.3]], 10, DARK);
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["gloves", "stripes", "hat"],
      build(c) {
        c.lathe([[0.001, -0.042], [0.03, -0.032], [0.041, -0.002], [0.039, 0.08], [0.037, 0.17]], 10, DARK);
        c.lathe([[0.036, 0.15], [0.05, 0.152], [0.056, 0.164], [0.052, 0.2], [0.049, 0.235], [0.03, 0.262]], 10, { slot: 1, stuff: "cloth" });
        c.ring(0.0535, 0.008, 0.178, 10, 3, { slot: 3, stuff: "cloth" });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["stripes"], build: (c) => void c.lathe([[0.001, -0.06], [0.045, -0.048], [0.064, 0], [0.062, 0.12], [0.056, 0.24], [0.03, 0.305]], 10, { slot: 1, stuff: "plush" }) },
    { name: "pad", bones: ["shinL", "shinR"], slots: ["gloves", "hat", "stripes"], build: (c) => pad(c, { slot: 1, c: [1.05, 1.05, 1.05], stuff: "cloth" }, { slot: 2, stuff: "cloth" }, { slot: 3, stuff: "plush" }) },
    { name: "shoe", bones: ["shoeL", "shoeR"], slots: ["shoes", "gloves"], build: (c) => shoe(c, { slot: 1, gloss: 0.3 }, { sole: { slot: 2, gloss: 0.2 } }) },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, stuff: "cloth", c: [1.05, 1.05, 1.05] }, { rolls: 0.15 }),
};
void leaf;
