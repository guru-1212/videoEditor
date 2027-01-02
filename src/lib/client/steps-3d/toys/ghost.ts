import type { Character, Clay, Paint } from "./toy";
import { cap, dome, egg, fist, lerp, onto, patch, shoe, SIDES, smooth, TAU, tube, turned, type P3 } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A little ghost under a sheet: it glows softly; only the tips of its shoes look out. */
const SHEET: Paint = { slot: 1, stuff: "cloth" };
const head = egg([0.238, 0.232, 0.222], [0, -0.02, 0]);
/** Its own light, more towards the hem. */
const soft = (base: number) => (_x: number, y: number) => 0.07 + 0.2 * smooth(0.1, -0.5, y + base);
const body = turned([[0.272, -0.19], [0.26, -0.13], [0.237, -0.02], [0.219, 0.09], [0.205, 0.2], [0.187, 0.3], [0.155, 0.38], [0.12, 0.44], [0.1, 0.49]], 0.84);

function face(c: Clay, capped: boolean) {
  // The sheet over the head ends in folds round the neck; its top is drawn out to a small curl.
  c.grid(28, 15, (u, v) => {
    const a = u * TAU;
    if (v < 0.25) {
      const k = v / 0.25;
      const r = lerp(0.16, 0.145, k) * (1 + 0.06 * (1 - k) * Math.cos(a * 7));
      return [Math.sin(a) * r, lerp(-0.285, -0.215, k), Math.cos(a) * r * 0.92];
    }
    const p = head(a, lerp(-0.72, capped ? 0.8 : Math.PI / 2, (v - 0.25) / 0.75));
    return p;
  }, { ...SHEET, light: 0.07, shade: (_x, y) => lerp(0.68, 1, smooth(-0.25, -0.12, y)) }, { round: true });
  if (!capped) tube(c, [[0, 0.17, -0.02], [0, 0.235, -0.035], [0, 0.285, -0.075], [0, 0.29, -0.13]], (k) => lerp(0.085, 0.012, k ** 0.7), 8, 10, { ...SHEET, light: 0.07 });
  // Tall dark eyes, a round open mouth that laughs, pink cheeks.
  for (const s of SIDES) {
    c.within(onto(head, s * 0.35, 0.05, 1.004), () => {
      dome(c, [0, 0, 0], [0.04, 0.058, 0.014], 20, { c: "#241f33", gloss: 1 });
      dome(c, [0.012, 0.023, 0.0115], [0.0125, 0.0145, 0.003], 9, { c: "#ffffff", light: 0.5 });
      dome(c, [-0.011, -0.024, 0.0115], [0.006, 0.007, 0.0025], 7, { c: "#ffffff", light: 0.35 });
    });
    patch(c, head, [s * 0.74, -0.2], [0.15, 0.1], 0.006, { slot: 2, stuff: "cloth", light: 0.12 }, { seg: 14 });
  }
  const mouth = (r: number, k: number) => (u: number, v: number): P3 => { const a = u * TAU; const q = (1 - v) * r; const y = Math.sin(a) * (Math.sin(a) > 0 ? 0.35 : 1); return head(Math.cos(a) * q * 0.27, -0.2 + (Math.sin(a) > 0 ? y * 0.3 : y) * q * 0.27, k + 0.004 * v); };
  c.grid(18, 2, mouth(1, 1.012), { c: "#3a2136", gloss: 0.5 }, { round: true, exact: true });
  patch(c, head, [0, -0.385], [0.14, 0.062], 0.016, { c: "#d9707a", gloss: 0.5 }, { seg: 12 });
}

export const GHOST: Character = {
  ...figureOf("ghost"),
  soft: true,
  grip: "hat",
  handSlots: ["sheet", "cheeks"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["sheet", "cheeks"],
      build(c) {
        c.grid(28, 11, (u, v) => { const p = body.skin(u, v); const k = smooth(0.25, -0.19, p[1]) * Math.cos(u * TAU * 7); const w = 1 + 0.06 * k; return [p[0] * w, p[1] + 0.022 * k * smooth(0, -0.19, p[1]), p[2] * w]; }, { ...SHEET, light: soft(0) }, { round: true, exact: true, tone: (u, v) => { const q = 1 - 0.22 * smooth(0.75, 0.1, v) * (0.5 - 0.5 * Math.cos(u * TAU * 7)); return [q, q, q]; } });
        // A bow at the neck.
        for (const s of SIDES) c.grid(9, 5, (u, v) => { const a = u * TAU; const r = 0.022 + 0.032 * Math.sin(v * Math.PI * 0.62); return [s * v * 0.095, 0.405 + Math.sin(a) * r, 0.16 + Math.cos(a) * 0.016 - 0.02 * v]; }, { slot: 2, stuff: "cloth" }, { round: true, exact: true });
        c.ball([0, 0.405, 0.167], [0.021, 0.024, 0.018], 8, 5, { slot: 2, c: [0.85, 0.85, 0.85], stuff: "cloth" });
      },
    },
    {
      name: "skirt",
      bones: ["hips"],
      slots: ["sheet"],
      build(c) {
        // It hangs from the hips nearly down to the stand, in deep folds, and its hem goes up and down.
        c.grid(42, 10, (u, v) => {
          const a = u * TAU;
          const down = 1 - v;
          const fold = Math.cos(a * 7);
          const r = lerp(0.165, 0.305, down ** 1.15) * (1 + 0.1 * smooth(0.15, 1, down) * fold);
          const y = lerp(-0.5 + 0.035 * fold, 0.06, v);
          return [Math.sin(a) * r, y, Math.cos(a) * r * lerp(0.82, 0.72, down)];
        }, { ...SHEET, light: soft(0) }, { round: true, exact: true, tone: (u, v) => { const q = (1 - 0.34 * smooth(0.1, 0.7, 1 - v) * (0.5 - 0.5 * Math.cos(u * TAU * 7))) * lerp(0.62, 1, smooth(0.42, 0.62, 1 - v)); return [q, q, q]; } });
        // Dark inside: one doesn't see that there is nothing.
        c.grid(20, 1, (u, v) => { const a = u * TAU; const r = lerp(0.001, 0.25, v); return [Math.sin(a) * r, -0.43, Math.cos(a) * r * 0.7]; }, { slot: 1, c: [0.3, 0.3, 0.36] }, { round: true, exact: true });
      },
    },
    { name: "head", bones: ["head"], slots: ["sheet", "cheeks"], only: "curl", build: (c) => face(c, false) },
    { name: "head with cap", bones: ["head"], slots: ["sheet", "cheeks", "hat"], only: "cap", build: (c) => (face(c, true), cap(c, [0.235, 0.16, 0.222], 0.1, { cloth: { slot: 3, stuff: "cloth" }, button: SHEET, peak: 0.085, drop: 0.04 })) },
    { name: "arm", bones: ["armL", "armR"], slots: ["sheet"], build: (c) => void c.lathe([[0.001, -0.07], [0.05, -0.052], [0.07, -0.008], [0.068, 0.1], [0.062, 0.2], [0.06, 0.28], [0.001, 0.34]], 12, { ...SHEET, light: 0.07 }) },
    {
      name: "sleeve",
      bones: ["foreL", "foreR"],
      slots: ["sheet"],
      build(c) {
        // A wide sleeve; the hand comes out of it.
        c.grid(14, 6, (u, v) => { const a = u * TAU; const [r, y] = [[0.001, -0.058], [0.042, -0.044], [0.058, 0], [0.056, 0.07], [0.062, 0.15], [0.068, 0.2], [0.05, 0.196]][Math.round(v * 6)]; const w = r * (1 + (v > 0.7 ? 0.05 * Math.cos(a * 5) : 0)); return [Math.sin(a) * w, y, Math.cos(a) * w]; }, { ...SHEET, light: 0.08 }, { round: true, exact: true });
        c.lathe([[0.034, 0.18], [0.036, 0.23], [0.028, 0.262]], 10, { ...SHEET, light: 0.06 });
      },
    },
    { name: "shoe", bones: ["shoeL", "shoeR"], slots: ["shoes", "sheet"], build: (c) => shoe(c, { slot: 1, gloss: 0.4 }, { w: 0.08, h: 0.088, sole: { slot: 2, gloss: 0.2 } }) },
  ],
  hand: (c, move) => fist(c, move, { ...SHEET, light: 0.07 }, { rolls: 0.1 }),
};
