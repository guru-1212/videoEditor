import type { Character, Clay, Paint } from "./toy";
import { dome, belt, box, cheek, egg, eyes, fist, lerp, put, shoe, SIDES, skin, smile, smooth, TAU, turned, type P3 } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A little astronaut: a padded suit, a round helmet with a clear visor and a happy face behind it. */
const SUIT: Paint = { slot: 1, stuff: "cloth" };
const METAL: Paint = { c: "#c9ccd2", stuff: "metal", gloss: 0.7 };
const R = 0.264;
const MID = -0.008;
/** How far from the front the window of the helmet reaches. */
const WINDOW = 1.02;
/** A place on the helmet: `out` from its front, `a` round it. */
const shell = (a: number, out: number, k = 1): P3 => [Math.cos(a) * Math.sin(out) * R * k, MID + Math.sin(a) * Math.sin(out) * R * k * (Math.sin(a) < 0 ? 0.93 : 1), Math.cos(out) * R * 0.97 * k];
const head = egg([0.18, 0.18, 0.172], [0, -0.012, 0.012]);
const body = turned([[0.001, -0.115], [0.11, -0.11], [0.18, -0.07], [0.205, -0.01], [0.205, 0.04], [0.212, 0.1], [0.206, 0.15], [0.214, 0.22], [0.208, 0.3], [0.185, 0.37], [0.135, 0.425], [0.12, 0.45]], 0.84);

function face(c: Clay) {
  c.grid(20, 10, skin(head), { slot: 3, gloss: 0.1, shade: (_x, y) => lerp(0.75, 1, smooth(-0.17, -0.08, y)) }, { round: true });
  eyes(c, head, { yaw: 0.37, pitch: 0.03, w: 0.029, h: 0.038, k: 1.005 });
  for (const s of SIDES) {
    cheek(c, head, [s * 0.62, -0.28], 0.2, { slot: 3 }, 0.45);
    c.bar([0.24, 0.36, 0.48].map((a, i) => head(s * a, [0.36, 0.41, 0.36][i], 1.01)), 0.0065, 3, 4, { c: "#33201a" });
  }
  c.ball(head(0, -0.12, 1.03), [0.017, 0.015, 0.015], 7, 5, { slot: 3, c: [1, 0.9, 0.86] });
  smile(c, head, -0.42, 0.28, 0.14, 0.007, { c: "#7a2f2a", gloss: 0.4 });
  // The hood he wears under the helmet.
  c.grid(20, 5, (u, v) => { const a = u * TAU; const out = lerp(1.0, 2.6, v); return [Math.cos(a) * Math.sin(out) * 0.19, -0.012 + Math.sin(a) * Math.sin(out) * 0.195, 0.012 + Math.cos(out) * 0.182]; }, { slot: 2, c: [0.5, 0.5, 0.55], stuff: "cloth" }, { round: true });
}

export const ASTRONAUT: Character = {
  ...figureOf("astronaut"),
  soft: true,
  grip: "pack",
  handSlots: ["trim", "suit"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["suit", "pack", "trim"],
      build(c) {
        c.grid(20, 12, body.skin, { ...SUIT, shade: (_x, y) => lerp(0.62, 1, smooth(-0.11, -0.02, y)) * lerp(1, 0.8, smooth(0.37, 0.44, y)) }, { round: true, exact: true, tone: (_u, v) => { const q = 1 - 0.12 * Math.abs(Math.sin(v * 9 * Math.PI)) ** 4; return [q, q, q]; } });
        belt(c, body, 0.022, 0.019, { slot: 3, stuff: "cloth" }, 22, 4);
        c.ring(0.135, 0.02, 0.447, 20, 5, METAL, 0.94);
        c.ring(0.135, 0.017, 0.478, 20, 4, { slot: 3, gloss: 0.5 }, 0.94);
        // The box on its chest with three lights.
        const plate = box([0.088, 0.058, 0.026], 0.35, [0, 0.235, 0.186]);
        c.grid(16, 8, skin(plate), { slot: 2, gloss: 0.55 }, { round: true });
        for (const [k, paint] of [[-1, "#ff8f7a"], [0, "#ffd06a"], [1, "#78e0c8"]] as const) dome(c, [k * 0.042, 0.25, 0.211], [0.014, 0.014, 0.008], 10, { c: paint, light: 0.55, gloss: 0.6 });
        c.bar([[-0.05, 0.213, 0.212], [0.05, 0.213, 0.212]], 0.005, 2, 4, { c: "#f2efe8" });
        // Hoses from there to the pack.
        for (const s of SIDES) c.bar([[s * 0.06, 0.19, 0.19], [s * 0.12, 0.15, 0.19], [s * 0.2, 0.17, 0.1], [s * 0.212, 0.22, -0.02], [s * 0.15, 0.26, -0.18]], 0.0125, 12, 5, { slot: 3, gloss: 0.3 });
        c.grid(20, 9, skin(box([0.165, 0.2, 0.075], 0.45, [0, 0.235, -0.225])), { slot: 2, gloss: 0.5 }, { round: true });
        for (const s of SIDES) c.lathe([[0.001, 0.38], [0.03, 0.385], [0.036, 0.4], [0.036, 0.43], [0.001, 0.445]], 9, METAL, { move: put([s * 0.09, 0.005, -0.225]) });
      },
    },
    {
      name: "head",
      bones: ["head"],
      slots: ["suit", "trim", "skin"],
      build(c) {
        face(c);
        c.grid(24, 8, (u, v) => shell(u * TAU, lerp(WINDOW, Math.PI, v)), { slot: 1, gloss: 0.45 }, { round: true });
        c.grid(28, 5, (u, v) => { const a = v * TAU; return shell(u * TAU, WINDOW + Math.sin(a) * 0.075, 1.012 + Math.cos(a) * 0.045); }, { slot: 2, gloss: 0.55 }, { round: true, exact: true });
        for (const s of SIDES) {
          const m = put([s * 0.252, -0.01, -0.03], (s * Math.PI) / 2).multiply(put([0, 0, 0], 0, Math.PI / 2));
          c.lathe([[0.062, -0.01], [0.064, 0.012], [0.054, 0.026], [0.001, 0.03]], 14, { slot: 2, gloss: 0.5 }, { move: m });
          c.lathe([[0.03, 0.026], [0.028, 0.036], [0.001, 0.038]], 9, METAL, { move: m });
        }
        // A stripe over the top.
        c.grid(4, 8, (u, v) => { const out = lerp(WINDOW + 0.06, 2.5, v); const x = (u - 0.5) * 0.085; return [x, MID + Math.sin(out) * R * 1.008 * Math.sqrt(Math.max(0, 1 - (x / R) ** 2)), Math.cos(out) * R * 0.98]; }, { slot: 2, gloss: 0.5 }, { exact: true });
      },
    },
    {
      name: "visor",
      bones: ["head"],
      slots: [],
      glass: true,
      build(c) {
        c.grid(20, 6, (u, v) => shell(u * TAU, lerp(0.001, WINDOW, v), 1.005), { c: "#a9cfe0", gloss: 1, light: 0.07 }, { round: true });
        // The long light of a window in it, on both sides of the middle.
        for (const s of SIDES) c.grid(8, 2, (u, v) => { const a = lerp(0.5, 1.15, u); return shell(s > 0 ? a : Math.PI - a, lerp(0.76, 0.87, v + (1 - v * 2) * (Math.abs(u - 0.5) * 2) ** 3 * 0.5), 1.01); }, { c: "#ffffff", light: 0.42 }, { exact: true });
      },
    },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["suit", "trim"],
      build(c) {
        c.lathe([[0.001, -0.07], [0.048, -0.053], [0.071, -0.01], [0.071, 0.05], [0.066, 0.075]], 12, SUIT);
        c.lathe([[0.066, 0.07], [0.0725, 0.076], [0.0725, 0.108], [0.066, 0.114]], 12, { slot: 2, stuff: "cloth" });
        // Folds at the elbow.
        c.lathe([[0.068, 0.112], [0.069, 0.16], [0.06, 0.18], [0.068, 0.2], [0.058, 0.222], [0.065, 0.244], [0.055, 0.264], [0.058, 0.29], [0.001, 0.335]], 12, SUIT);
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["trim", "suit"],
      build(c) {
        c.lathe([[0.001, -0.055], [0.04, -0.042], [0.055, 0], [0.052, 0.04], [0.054, 0.1], [0.049, 0.155]], 12, { ...SUIT, slot: 2 });
        c.ring(0.052, 0.008, 0.155, 12, 4, METAL);
        c.lathe([[0.048, 0.16], [0.056, 0.17], [0.053, 0.235], [0.03, 0.262]], 12, { slot: 1, stuff: "cloth" });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["suit"], build: (c) => void c.lathe([[0.001, -0.08], [0.062, -0.064], [0.09, -0.01], [0.09, 0.07], [0.082, 0.1], [0.09, 0.13], [0.08, 0.16], [0.086, 0.19], [0.074, 0.23], [0.001, 0.32]], 13, { ...SUIT, shade: (_x, y) => lerp(0.68, 1, smooth(-0.03, 0.08, y)) }) },
    {
      name: "shin",
      bones: ["shinL", "shinR"],
      slots: ["suit", "trim"],
      build(c) {
        c.lathe([[0.001, -0.07], [0.056, -0.05], [0.079, 0], [0.074, 0.03], [0.083, 0.06], [0.074, 0.09], [0.084, 0.13], [0.08, 0.17]], 13, SUIT);
        // A pad on the knee.
        c.ball([0, 0, 0.052], [0.05, 0.058, 0.032], 11, 6, { slot: 2, stuff: "cloth" });
        c.lathe([[0.074, 0.15], [0.09, 0.156], [0.092, 0.18], [0.086, 0.2], [0.082, 0.25]], 13, { slot: 2, gloss: 0.35 });
      },
    },
    { name: "boot", bones: ["shoeL", "shoeR"], slots: ["trim", "suit"], build: (c) => shoe(c, { slot: 1, gloss: 0.35 }, { w: 0.083, h: 0.092, l: 0.135, sole: { slot: 2, c: [0.85, 0.85, 0.85], gloss: 0.2 } }) },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, stuff: "cloth" }, { rolls: 0.13 }),
};
