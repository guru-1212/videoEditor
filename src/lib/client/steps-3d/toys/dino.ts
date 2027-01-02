import type { Character, Clay, Paint } from "./toy";
import { cheek, dome, egg, fist, lerp, onto, patch, put, shoe, SIDES, skin, smile, smooth, TAU, tube, turned, type P3 } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A little dragon-like dinosaur of glazed clay: smooth and shiny, with a soft scarf. */
const GLAZE: Paint = { slot: 1, gloss: 0.75 };
const BELLY: Paint = { slot: 2, gloss: 0.6 };
const SPIKE: Paint = { slot: 3, gloss: 0.7 };
// A round skull that goes over into a broad snout.
const head = egg([0.214, 0.222, 0.205], [0, -0.02, -0.02], ([x, y, z], yaw, p) => {
  const front = Math.max(0, Math.cos(yaw)) ** 2 * Math.cos(p) ** 2;
  const low = front * Math.exp(-(((Math.sin(p) + 0.42) / 0.42) ** 2));
  return [x * (1 + 0.28 * low), y * (1 - 0.06 * low), z * (1 + 0.62 * low)];
});
const body = turned([[0.001, -0.12], [0.11, -0.115], [0.185, -0.075], [0.214, -0.005], [0.22, 0.07], [0.208, 0.16], [0.18, 0.26], [0.152, 0.35], [0.12, 0.43], [0.105, 0.5]], 0.84);

/** A rounded plate that stands on the back, in the middle. */
const plate = (c: Clay, at: P3, pitch: number, size: number, paint: Paint) =>
  c.within(put(at, 0, pitch), () => void c.grid(8, 5, (u, v) => { const a = u * TAU; const r = Math.sqrt(1 - v) * (1 - 0.15 * v); return [Math.cos(a) * 0.02 * r, v * size, Math.sin(a) * size * 0.56 * r]; }, paint, { round: true }));

function face(c: Clay, horns: boolean) {
  c.grid(30, 18, skin(head), { ...GLAZE, shade: (_x, y) => lerp(0.75, 1, smooth(-0.24, -0.13, y)) }, { round: true });
  // The light underside of the snout.
  patch(c, head, [0, -0.92], [0.72, 0.34], 0.034, BELLY, { seg: 22, rings: 4 });
  for (const s of SIDES) {
    // Eyes that stand out a little, with a lid of his own skin.
    c.within(onto(head, s * 0.56, 0.3, 0.96), () => {
      c.ball([0, 0, 0], [0.056, 0.062, 0.036], 14, 9, GLAZE);
      dome(c, [0, -0.003, 0.026], [0.043, 0.049, 0.02], 18, { c: "#f6f0e2", gloss: 0.8 });
      dome(c, [-s * 0.004, -0.003, 0.036], [0.0365, 0.043, 0.0125], 18, { c: "#1b1512", gloss: 1 });
      dome(c, [0.0095, 0.015, 0.0462], [0.0125, 0.0125, 0.003], 8, { c: "#ffffff", light: 0.4 });
      dome(c, [-0.011, -0.018, 0.0455], [0.0055, 0.0055, 0.0025], 6, { c: "#ffffff", light: 0.3 });
    });
    c.within(onto(head, s * 0.56, 0.3, 0.96), () => void c.bar([-1, -0.55, 0, 0.55, 1].map((k) => [k * 0.05, 0.052 - 0.052 * k * k, 0.032 - 0.014 * k * k] as const), 0.0078, 8, 5, GLAZE));
    c.within(onto(head, s * 0.17, -0.1, 1.0), () => { c.ball([0, 0, 0], [0.019, 0.015, 0.012], 9, 5, GLAZE); dome(c, [0, -0.001, 0.0085], [0.0085, 0.0065, 0.004], 8, { slot: 1, c: [0.3, 0.3, 0.3] }); });
    cheek(c, head, [s * 0.98, -0.33], 0.17, GLAZE, 0.45);
    // One small tooth on each side: he can't even bite a biscuit.
    c.within(put(head(s * 0.42, -0.475, 1.0), s * 0.42), () => void c.lathe([[0.001, -0.026], [0.009, -0.012], [0.012, 0.002]], 7, { c: "#fbf6ea", gloss: 0.7 }));
  }
  smile(c, head, -0.53, 0.72, 0.2, 0.0075, { slot: 1, c: [0.32, 0.26, 0.28] }, 1.004);
  if (horns) {
    for (const s of SIDES) c.within(put([s * 0.1, 0.145, 0.03], 0, 0.18, -s * 0.28), () => void c.lathe([[0.04, -0.02], [0.037, 0.02], [0.026, 0.07], [0.012, 0.115], [0.001, 0.13]], 10, SPIKE));
    // A frill behind the head.
    c.grid(22, 4, (u, v) => { const a = lerp(-1.95, 1.95, u); const k = [0.14, 0.24, 0.262, 0.235][Math.min(3, Math.round(v * 4))] * (1 + (v > 0.3 && v < 0.8 ? 0.04 * Math.cos(u * 7 * TAU) : 0)); return [Math.sin(a) * k, Math.cos(a) * k * 0.98 - 0.02, [-0.07, -0.105, -0.115, -0.125, -0.13][Math.round(v * 4)]]; }, { ...GLAZE, c: [0.84, 0.84, 0.84] }, { exact: true });
    c.within(put([0, -0.0, 0.272], 0, 0.5), () => void c.lathe([[0.03, -0.015], [0.026, 0.02], [0.012, 0.052], [0.001, 0.062]], 9, SPIKE));
  } else for (const [p, size] of [[1.15, 0.085], [1.72, 0.1], [2.3, 0.095], [2.85, 0.08]] as const) plate(c, [0, -0.02 + Math.sin(p) * 0.205, -0.02 + Math.cos(p) * 0.19], Math.PI / 2 - p, size, SPIKE);
}

export const DINO: Character = {
  ...figureOf("dino"),
  soft: true,
  grip: "scarf",
  handSlots: ["skin", "belly"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["skin", "belly", "spikes"],
      build(c) {
        c.grid(24, 13, body.skin, { ...GLAZE, shade: (_x, y) => lerp(0.68, 1, smooth(-0.11, -0.02, y)) * lerp(1, 0.75, smooth(0.38, 0.46, y)) }, { round: true, exact: true });
        // Broad plates over each other on the belly.
        const rows = 6;
        c.grid(12, rows * 2, (u, j) => {
          const i = Math.round(j * rows * 2);
          const y = lerp(-0.095, 0.37, (i + (i % 2 ? 0.75 : 0)) / (rows * 2 + 0.75));
          const k = u * 2 - 1;
          const w = lerp(0.5, 0.78, Math.sin(Math.PI * Math.min(1, j * 0.8 + 0.18)));
          return body.at(k * w, y, 1.006 + (i % 2 ? 0.034 : 0.06) * (1 - Math.abs(k) ** 10));
        }, BELLY, { exact: true, tone: (_u, j) => (Math.round(j * rows * 2) % 2 ? [0.78, 0.76, 0.74] : [1, 1, 1]) });
        for (const [y, size] of [[0.37, 0.085], [0.25, 0.1], [0.12, 0.1]] as const) plate(c, [0, y, body.at(Math.PI, y)[2] + 0.012], -1.35 + (0.37 - y) * 0.5, size, SPIKE);
      },
    },
    {
      name: "scarf",
      bones: ["chest"],
      slots: ["scarf"],
      build(c) {
        const wool: Paint = { slot: 1, stuff: "knit" };
        c.ring(0.118, 0.036, 0.44, 20, 7, wool, 0.94);
        c.ball([0, 0.415, 0.15], [0.034, 0.033, 0.026], 9, 6, wool);
        for (const s of SIDES) {
          c.grid(8, 4, (u, v) => { const a = u * TAU; return [s * (0.012 + 0.042 * v) + Math.cos(a) * 0.026, lerp(0.41, 0.25, v), lerp(0.155, 0.19, v) + Math.sin(a) * 0.009]; }, wool, { round: true, exact: true });
          for (const k of [-1, 0, 1]) c.bar([[s * 0.054 + k * 0.016, 0.252, 0.19], [s * 0.056 + k * 0.018, 0.222, 0.192]], 0.0065, 2, 3, { ...wool, c: [1.25, 1.25, 1.25] });
        }
      },
    },
    {
      name: "tail",
      bones: ["hips"],
      slots: ["skin", "belly", "spikes"],
      build(c) {
        // It goes back, down to the stand, and up again at its tip.
        const line: P3[] = [[0, -0.02, -0.08], [0, -0.15, -0.2], [0, -0.24, -0.3], [0, -0.23, -0.41], [0, -0.1, -0.48], [0, 0.06, -0.47]];
        tube(c, line, (k) => lerp(0.135, 0.034, k ** 0.8) * (k > 0.94 ? 0.35 : 1), 12, 11, GLAZE);
        for (const [y, z, p, size] of [[-0.04, -0.27, -0.75, 0.085], [-0.11, -0.375, -0.35, 0.07], [0.03, -0.508, -1.5, 0.055]] as const) plate(c, [0, y, z], p, size, SPIKE);
      },
    },
    { name: "head", bones: ["head"], slots: ["skin", "belly", "spikes"], only: "spikes", build: (c) => face(c, false) },
    { name: "head with horns", bones: ["head"], slots: ["skin", "belly", "spikes"], only: "horns", build: (c) => face(c, true) },
    { name: "arm", bones: ["armL", "armR"], slots: ["skin"], build: (c) => void c.lathe([[0.001, -0.07], [0.048, -0.053], [0.069, -0.008], [0.067, 0.08], [0.059, 0.18], [0.054, 0.28], [0.001, 0.335]], 13, GLAZE) },
    { name: "forearm", bones: ["foreL", "foreR"], slots: ["skin"], build: (c) => void c.lathe([[0.001, -0.055], [0.038, -0.042], [0.054, 0], [0.05, 0.08], [0.049, 0.16], [0.052, 0.21], [0.03, 0.262]], 13, GLAZE) },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["skin"], build: (c) => void c.lathe([[0.001, -0.085], [0.066, -0.066], [0.098, 0.0], [0.1, 0.09], [0.088, 0.19], [0.073, 0.27], [0.001, 0.33]], 14, { ...GLAZE, shade: (_x, y) => lerp(0.68, 1, smooth(-0.01, 0.1, y)) }) },
    { name: "shin", bones: ["shinL", "shinR"], slots: ["skin"], build: (c) => void c.lathe([[0.001, -0.075], [0.056, -0.055], [0.076, 0], [0.07, 0.1], [0.074, 0.19], [0.08, 0.27]], 13, GLAZE) },
    {
      name: "foot",
      bones: ["shoeL", "shoeR"],
      slots: ["skin", "belly"],
      build(c) {
        shoe(c, GLAZE, { w: 0.086, h: 0.088, l: 0.122, seg: 14 });
        for (const [x, z] of [[-0.046, 0.139], [0, 0.158], [0.046, 0.139]]) c.ball([x, -0.076, z], [0.02, 0.0215, 0.024], 8, 5, BELLY);
      },
    },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, gloss: 0.7 }, { rolls: 0.15 }),
};
