import type { Character, Paint } from "./toy";
import { dome, belt, egg, fist, lerp, onto, patch, shoe, SIDES, skin, smooth, TAU, turned } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A little ninja: soft cloth from top to toe, only his eyes are seen; the ends of his headband fly behind him. */
const SUIT: Paint = { slot: 1, stuff: "cloth" };
const BAND: Paint = { slot: 2, stuff: "cloth" };
const METAL: Paint = { c: "#ccd0d8", stuff: "metal", gloss: 0.75 };
const head = egg([0.24, 0.232, 0.226], [0, -0.022, 0], ([x, y, z], _a, p) => [x * (1 - 0.05 * Math.max(0, -Math.sin(p))), y, z]);
const body = turned([[0.14, -0.165], [0.212, -0.16], [0.212, -0.12], [0.2, -0.04], [0.188, 0.04], [0.19, 0.1], [0.206, 0.2], [0.208, 0.29], [0.185, 0.37], [0.13, 0.43], [0.09, 0.46]], 0.82);

export const NINJA: Character = {
  ...figureOf("ninja"),
  soft: true,
  grip: "band",
  handSlots: ["suit", "wraps"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["suit", "band", "wraps"],
      build(c) {
        // A short coat, open below like a bell.
        c.grid(24, 13, (u, v) => { const p = body.skin(u, v); const wave = 1 + 0.035 * smooth(-0.02, -0.16, p[1]) * Math.cos(u * TAU * 7); return [p[0] * wave, p[1], p[2] * wave]; }, { ...SUIT, shade: (_x, y) => lerp(1, 0.7, smooth(0.36, 0.45, y)) * lerp(1, 0.78, smooth(-0.06, 0.0, y) * smooth(0.05, 0.0, y)) }, { round: true, exact: true });
        c.lathe([[0.001, -0.1], [0.14, -0.13], [0.19, -0.145]], 16, { ...SUIT, shade: () => 0.4 }, { flat: 0.82 });
        // Its two fronts lie over each other, with a pale edge; the same from both sides.
        for (const s of SIDES) {
          c.bar([[0.0, 0.23], [0.24, 0.305], [0.52, 0.375], [0.95, 0.43], [1.7, 0.452], [3.14, 0.455]].map(([a, y]) => body.at(s * a, y, 1.025)), 0.0165, 10, 5, { slot: 3, stuff: "cloth" });
          c.bar([[0.02, 0.3], [0.3, 0.365], [0.7, 0.43], [1.6, 0.468], [3.14, 0.47]].map(([a, y]) => body.at(s * a, y, 1.05)), 0.021, 8, 5, { ...SUIT, c: [0.72, 0.72, 0.78] });
        }
        // A scarf wound twice round the neck.
        c.ring(0.122, 0.034, 0.452, 20, 6, { ...SUIT, c: [0.82, 0.82, 0.88] }, 0.92);
        c.ring(0.112, 0.03, 0.492, 20, 6, { ...SUIT, c: [0.92, 0.92, 0.97] }, 0.95);
        c.bar([body.at(0, 0.24, 1.02), body.at(0, 0.14, 1.012), body.at(0, 0.06, 1.012)], 0.009, 4, 4, { slot: 3, stuff: "cloth" });
        belt(c, body, 0.022, 0.03, BAND, 22, 5, 0.985);
        // The knot and the two ends of the belt.
        c.ball([0, 0.022, 0.178], [0.04, 0.033, 0.026], 10, 6, BAND);
        for (const s of SIDES) c.grid(5, 5, (u, v) => { const k = u * 2 - 1; return [s * lerp(0.012, 0.062, v) + k * lerp(0.016, 0.03, v), lerp(0.015, -0.15, v), lerp(0.185, 0.205, v) + 0.012 * Math.sin(v * 5) - 0.008 * k * k]; }, BAND, { exact: true });
      },
    },
    {
      name: "head",
      bones: ["head"],
      slots: ["suit", "band", "skin"],
      build(c) {
        c.grid(26, 14, skin(head), { ...SUIT, shade: (_x, y) => lerp(0.7, 1, smooth(-0.24, -0.12, y)) }, { round: true });
        c.lathe([[0.1, -0.33], [0.11, -0.27], [0.12, -0.2]], 14, { ...SUIT, c: [0.72, 0.72, 0.78] });
        // The slit for his eyes, with a seam round it.
        const wide = (a: number) => 1 / (Math.abs(Math.cos(a)) ** 3.2 + Math.abs(Math.sin(a)) ** 3.2) ** 0.3125;
        patch(c, head, [0, -0.015], [0.83, 0.285], 0.02, { slot: 3, shade: (_x, y) => lerp(1, 0.66, smooth(0.01, 0.05, y)) }, { seg: 28, rings: 3, form: wide });
        c.bar(Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * TAU; const r = wide(a); return head((Math.cos(a) * r * 0.85), -0.015 + Math.sin(a) * r * 0.3, 1.018); }), 0.0135, 28, 4, { ...SUIT, c: [0.8, 0.8, 0.86] }, true);
        for (const s of SIDES) {
          c.within(onto(head, s * 0.37, -0.035, 1.012), () => {
            dome(c, [0, 0, 0], [0.035, 0.041, 0.009], 16, { c: "#f6f0e6", gloss: 0.7 });
            dome(c, [-s * 0.003, 0, 0.005], [0.029, 0.035, 0.0095], 16, { c: "#22130e", gloss: 1 });
            dome(c, [0.009, 0.013, 0.0135], [0.01, 0.01, 0.003], 8, { c: "#ffffff", light: 0.45 });
            dome(c, [-0.009, -0.012, 0.013], [0.0048, 0.0048, 0.0025], 6, { c: "#ffffff", light: 0.3 });
          });
          // Brave, not angry.
          c.bar([[0.17, 0.155], [0.34, 0.2], [0.53, 0.19]].map(([a, p]) => head(s * a, p, 1.028)), 0.0115, 5, 4, { c: "#2a1a15" });
        }
        // The headband with its plate, and its ends on the back of the head.
        c.grid(28, 4, (u, v) => { const a = v * TAU; const p = head(u * TAU, 0.47 + Math.sin(a) * 0.145, 1.035 + Math.cos(a) * 0.022); return p; }, BAND, { round: true, exact: true });
        c.grid(10, 4, (u, v) => { const [x, y] = [u * 2 - 1, v * 2 - 1]; const r = Math.max(Math.abs(x) ** 6, Math.abs(y) ** 4); return head(x * 0.37, 0.47 + y * 0.115, 1.085 - 0.05 * r); }, METAL, { exact: true });
        for (const s of SIDES) c.ball(head(s * 0.29, 0.47, 1.085), [0.0095, 0.0095, 0.006], 6, 3, { c: "#8d929c", stuff: "metal", gloss: 0.8 });
        c.ball([0, 0.075, -0.235], [0.042, 0.036, 0.032], 9, 6, BAND);
        for (const s of SIDES)
          for (const [dx, dy, w] of [[0.2, -0.03, 0.033], [0.13, -0.17, 0.03]] as const)
            c.grid(4, 7, (u, v) => { const k = u * 2 - 1; const wave = 0.022 * Math.sin(v * 6.5 + dx * 9); return [s * (0.012 + v * dx) + s * k * w * 0.35 * (dy < -0.1 ? 1 : 0.2) * (0.5 + 0.5 * v), 0.075 + v * dy + wave + k * w * (0.5 + 0.5 * v), -0.245 - 0.05 * Math.sin(v * 2.6)]; }, BAND, { exact: true });
      },
    },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["suit"],
      build: (c) => void c.lathe([[0.001, -0.07], [0.048, -0.053], [0.07, -0.01], [0.068, 0.08], [0.064, 0.17], [0.067, 0.24], [0.056, 0.29], [0.001, 0.335]], 12, SUIT),
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["suit", "wraps"],
      build(c) {
        c.lathe([[0.001, -0.06], [0.044, -0.045], [0.06, 0], [0.058, 0.04], [0.045, 0.07]], 12, SUIT);
        // Cloth wound round it.
        c.lathe(Array.from({ length: 11 }, (_, i) => [(i % 2 ? 0.053 : 0.0475) - 0.0005 * i, 0.055 + i * 0.0185] as const), 12, { slot: 2, stuff: "cloth" });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["suit"], build: (c) => void c.lathe([[0.001, -0.08], [0.062, -0.064], [0.09, -0.01], [0.092, 0.09], [0.088, 0.17], [0.09, 0.24], [0.072, 0.29], [0.001, 0.33]], 13, { ...SUIT, shade: (_x, y) => lerp(0.55, 1, smooth(0.02, 0.14, y)) }) },
    {
      name: "shin",
      bones: ["shinL", "shinR"],
      slots: ["suit", "wraps"],
      build(c) {
        c.lathe([[0.001, -0.08], [0.06, -0.062], [0.088, -0.01], [0.09, 0.05], [0.076, 0.09], [0.06, 0.1]], 13, SUIT);
        c.lathe(Array.from({ length: 11 }, (_, i) => [(i % 2 ? 0.07 : 0.063) - 0.0004 * i, 0.085 + i * 0.0165] as const), 12, { slot: 2, stuff: "cloth" });
      },
    },
    { name: "shoe", bones: ["shoeL", "shoeR"], slots: ["shoes", "wraps"], build: (c) => { shoe(c, { slot: 1, stuff: "cloth" }, { w: 0.073, sole: { slot: 1, c: [0.6, 0.6, 0.65], gloss: 0.1 } }); c.bar([[0, -0.03, 0.155], [0, -0.016, 0.13], [0, -0.004, 0.09]], 0.006, 3, 4, { slot: 1, c: [0.5, 0.5, 0.55] }); } },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, stuff: "cloth", c: [0.85, 0.85, 0.9] }, { rolls: 0.13 }),
};
