import type { Character, Clay, Paint } from "./toy";
import { dome, cap, cheek, egg, fist, lerp, onto, pad, patch, put, shoe, SIDES, skin, smile, smooth, TAU, turned } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A plush panda in a knitted vest. */
const WHITE: Paint = { slot: 1, stuff: "plush" };
const BLACK: Paint = { slot: 2, stuff: "plush" };
const head = egg([0.252, 0.228, 0.222], [0, -0.032, 0], ([x, y, z], _a, p) => [x * (1 + 0.05 * Math.max(0, -Math.sin(p))), y, z]);
const body = turned([[0.001, -0.115], [0.1, -0.108], [0.175, -0.065], [0.21, 0.0], [0.221, 0.08], [0.218, 0.17], [0.2, 0.27], [0.172, 0.36], [0.12, 0.43], [0.06, 0.465]], 0.84);

function face(c: Clay, capped: boolean) {
  const shade = (_x: number, y: number) => lerp(0.74, 1, smooth(-0.24, -0.1, y));
  c.grid(22, 11, skin(head, -Math.PI / 2, capped ? 0.75 : Math.PI / 2), { ...WHITE, shade }, { round: true });
  c.hairs(capped ? 330 : 440, skin(head), { ...WHITE, shade }, { long: 0.026, wide: 0.016, lift: 0.42, skip: (x, y, z) => (capped && y > 0.1) || (z > 0.12 && Math.abs(x) < 0.15) });
  for (const s of SIDES) {
    c.within(capped ? put([s * 0.215, 0.13, -0.03], s * 0.5, 0, -s * 0.85) : put([s * 0.172, 0.168, -0.01], s * 0.35, 0, -s * 0.5), () => {
      c.ball([0, 0, 0], [0.075, 0.075, 0.042], 11, 6, BLACK);
      c.ball([0, -0.004, 0.022], [0.046, 0.046, 0.026], 8, 4, { ...BLACK, c: [1.7, 1.55, 1.55] });
      c.hairs(44, (u, v) => { const b = v * Math.PI; return [Math.sin(u * TAU) * Math.sin(b) * 0.075, -Math.cos(b) * 0.075, Math.cos(u * TAU) * Math.sin(b) * 0.042]; }, BLACK, { long: 0.02, wide: 0.014, lift: 0.5 });
    });
    patch(c, head, [s * 0.44, -0.01], [0.235, 0.33], 0.012, BLACK, { tilt: -s * 0.55, seg: 16, rings: 2 });
    cheek(c, head, [s * 0.74, -0.38], 0.17, WHITE, 0.42);
  }
  // Brown eyes with a pale ring: they are seen on the dark fur.
  for (const s of SIDES)
    c.within(onto(head, s * 0.4, 0.02, 1.022), () => {
      dome(c, [0, 0, -0.002], [0.039, 0.043, 0.012], 18, { c: "#e9dfd0", gloss: 0.5 });
      dome(c, [0, 0, 0.003], [0.0335, 0.0375, 0.0125], 18, { c: "#2b150d", gloss: 1 });
      dome(c, [0.011, 0.015, 0.0142], [0.0115, 0.0115, 0.004], 8, { c: "#ffffff", light: 0.4 });
      dome(c, [-0.011, -0.015, 0.0135], [0.0055, 0.0055, 0.003], 6, { c: "#ffffff", light: 0.3 });
    });
  const snout = egg([0.094, 0.068, 0.06], [0, -0.112, 0.19]);
  c.grid(14, 7, skin(snout), { ...WHITE, c: [1.04, 1.04, 1.04] }, { round: true });
  c.ball(snout(0, 0.5, 1.0), [0.033, 0.022, 0.017], 9, 5, { c: "#1c1517", gloss: 0.85 });
  smile(c, snout, -0.2, 0.4, 0.3, 0.0065, { c: "#3a2422" }, 1.01);
  c.bar([snout(0, 0.3, 1.01), snout(0, 0, 1.015), snout(0, -0.2, 1.01)], 0.006, 2, 4, { c: "#3a2422" });
}

export const PANDA: Character = {
  ...figureOf("panda"),
  soft: true,
  grip: "shirt",
  handSlots: ["gloves", "shirt"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["fur", "shirt", "gloves"],
      build(c) {
        const low = (u: number, v: number) => body.at(u * TAU, lerp(-0.114, 0.05, v));
        c.grid(20, 5, low, { ...WHITE, shade: (_x, y) => lerp(0.62, 1, smooth(-0.11, -0.02, y)) }, { round: true, exact: true });
        c.hairs(170, low, WHITE, { long: 0.028, wide: 0.016, lift: 0.42, part: [0.1, 0.75] });
        // The vest: wool, with a thick edge below and at the neck.
        c.grid(22, 8, (u, v) => { const y = lerp(0.03, 0.43, v); return body.at(u * TAU, y, 1.0 + 0.045 * (1 - smooth(0.36, 0.44, y))); }, { slot: 2, stuff: "knit", shade: (_x, y) => lerp(1, 0.68, smooth(0.36, 0.44, y)) }, { round: true, exact: true });
        for (const [y, slot, r, k] of [[0.032, 3, 0.017, 1.02], [0.09, 3, 0.0115, 1.031]] as const)
          c.grid(22, 4, (u, v) => { const a = v * TAU; const p = body.at(u * TAU, y, k - (Math.cos(a) * r) / 0.22); return [p[0], y - Math.sin(a) * r, p[2]]; }, { slot, stuff: "knit" }, { round: true, exact: true });
        c.ring(0.102, 0.027, 0.452, 18, 5, { slot: 3, stuff: "knit", shade: () => 0.92 }, 0.9);
        // A stitched star, no team's sign.
        patch(c, (a, p, k = 1) => body.at(a, 0.27 + p * 0.2, 1.045 * k), [0, 0], [0.3, 0.3], 0.01, { slot: 3, stuff: "cloth" }, { seg: 20, rings: 2, form: (a) => 0.72 + 0.28 * Math.cos((a - Math.PI / 2) * 5), tilt: 0 });
        c.ball([0, -0.03, -0.185], [0.05, 0.05, 0.045], 8, 5, WHITE);
        c.lathe([[0.1, 0.42], [0.1, 0.56]], 14, { ...WHITE, shade: () => 0.66 });
      },
    },
    { name: "head", bones: ["head"], slots: ["fur", "dark"], only: "ears", build: (c) => face(c, false) },
    { name: "head with cap", bones: ["head"], slots: ["fur", "dark", "hat"], only: "cap", build: (c) => (face(c, true), cap(c, [0.24, 0.165, 0.226], 0.098, { cloth: { slot: 3, stuff: "cloth" }, button: { slot: 1, stuff: "cloth" }, peak: 0.085, drop: 0.04 })) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["dark"],
      build(c) {
        const a = turned([[0.001, -0.07], [0.05, -0.052], [0.071, -0.005], [0.069, 0.08], [0.062, 0.18], [0.056, 0.26], [0.035, 0.31]]);
        c.grid(12, 7, a.skin, { slot: 1, stuff: "plush" }, { round: true, exact: true });
        c.hairs(70, a.skin, { slot: 1, stuff: "plush" }, { long: 0.024, wide: 0.015, lift: 0.4, part: [0.1, 0.9] });
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["gloves", "dark", "shirt"],
      build(c) {
        c.lathe([[0.001, -0.055], [0.038, -0.042], [0.054, -0.002], [0.052, 0.06], [0.048, 0.16]], 12, BLACK);
        c.lathe([[0.045, 0.148], [0.055, 0.151], [0.058, 0.164], [0.055, 0.2], [0.051, 0.238], [0.03, 0.262]], 12, { slot: 1, stuff: "cloth" });
        c.ring(0.0555, 0.008, 0.18, 10, 3, { slot: 3, stuff: "knit" });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["dark"], build: (c) => void c.lathe([[0.001, -0.075], [0.06, -0.06], [0.088, 0], [0.09, 0.1], [0.083, 0.19], [0.07, 0.26], [0.03, 0.31]], 13, { slot: 1, stuff: "plush" }) },
    { name: "pad", bones: ["shinL", "shinR"], slots: ["gloves", "shirt", "dark"], build: (c) => pad(c, { slot: 1, c: [1.05, 1.05, 1.05], stuff: "cloth" }, { slot: 2, stuff: "cloth" }, { slot: 3, stuff: "plush" }) },
    { name: "shoe", bones: ["shoeL", "shoeR"], slots: ["shoes", "gloves"], build: (c) => shoe(c, { slot: 1, gloss: 0.3 }, { w: 0.08, sole: { slot: 2, gloss: 0.2 } }) },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, stuff: "cloth", c: [1.05, 1.05, 1.05] }, { rolls: 0.14 }),
};
