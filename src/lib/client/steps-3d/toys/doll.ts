import { helmet, type Character, type Clay, type Paint } from "./toy";
import { dome, bump, cap, cheek, egg, fist, lerp, onto, pad, put, SIDES, shoe, skin, smile, smooth, TAU, turned, type P3 } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A little cricketer as if knitted and sewn: a wool vest over a white shirt, a small head, long legs. */
const SKIN: Paint = { slot: 1, gloss: 0.12 };
const HAIR: Paint = { c: "#2a1a14", stuff: "fur" };
const CREAM: Paint = { slot: 3, stuff: "cloth" };
const [HX, HY, HZ] = [0.165, 0.2, 0.178];
const LOW = -0.06;

/** A head with a jaw, a chin and a flat forehead. */
const head = egg([HX, HY, HZ], [0, LOW, 0], ([x, y, z], yaw, pitch) => {
  const d = Math.max(0, -Math.sin(pitch));
  const front = Math.max(0, Math.cos(yaw));
  return [x * (1 - 0.24 * smooth(0.1, 1, d)), y * (1 + 0.04 * d), z * (1 - 0.05 * smooth(0.3, 0.9, -d + 1)) + 0.02 * front * bump(pitch + 0.95, 0.3) - 0.006 * front * bump(pitch - 0.08, 0.16) * bump(Math.abs(yaw) - 0.36, 0.2)];
});

function face(c: Clay) {
  c.grid(24, 12, skin(head, -Math.PI / 2, 0.66), { ...SKIN, shade: (_x, y, z) => lerp(1, 0.6, smooth(0.03, 0.1, y)) * lerp(0.62, 1, smooth(-0.25, -0.19, y)) * (z < 0 ? 0.95 : 1) }, { round: true });
  c.lathe([[0.066, -0.34], [0.062, -0.28], [0.066, -0.17]], 12, { ...SKIN, shade: () => 0.66 });
  // Short hair: it comes down in front of the ears and into the neck.
  const line = (yaw: number) => {
    const a = Math.abs(yaw > Math.PI ? yaw - TAU : yaw);
    return lerp(0.5, 0.52, smooth(0.5, 0.8, a)) - 0.62 * smooth(0.98, 1.1, a) + 0.3 * smooth(1.32, 1.42, a) * (1 - smooth(1.8, 1.95, a)) - 0.42 * smooth(1.8, 2.3, a);
  };
  c.grid(34, 3, (u, v) => head(u * TAU, lerp(line(u * TAU), 0.75, v), v < 0.1 ? 1.004 : 1.045), HAIR, { round: true });
  for (const s of SIDES) {
    c.ball(head(s * 1.55, -0.02, 1.02), [0.018, 0.042, 0.03], 8, 5, SKIN);
    c.ball(head(s * 1.5, -0.02, 1.1), [0.006, 0.022, 0.014], 5, 3, { ...SKIN, c: [0.72, 0.6, 0.56] });
    // The eye: the white, the iris, the pupil, a light, and the lid over it.
    c.within(onto(head, s * 0.38, 0.03, 0.985), () => {
      dome(c, [0, 0, 0], [0.033, 0.028, 0.012], 14, { c: "#f4efe6", gloss: 0.7 });
      dome(c, [-s * 0.003, -0.001, 0.007], [0.0225, 0.0245, 0.0085], 14, { c: "#3a1f12", gloss: 1 });
      dome(c, [0.006, 0.0085, 0.0148], [0.0075, 0.0075, 0.003], 7, { c: "#ffffff", light: 0.5 });
      dome(c, [-0.006, -0.0085, 0.0145], [0.0038, 0.0038, 0.0025], 5, { c: "#ffffff", light: 0.3 });
      c.bar([-1, -0.5, 0, 0.5, 1].map((k) => [k * 0.034, 0.0285 - 0.019 * k * k, 0.0075] as const), 0.0058, 5, 3, { c: "#1d120d" });
    });
    c.bar([0.2, 0.31, 0.43, 0.54].map((a, i) => head(s * a, [0.305, 0.345, 0.335, 0.27][i], 1.012)), 0.0078, 4, 4, HAIR);
    cheek(c, head, [s * 0.56, -0.3], 0.21, SKIN, 0.42);
  }
  c.ball(head(0, -0.03, 1.0), [0.017, 0.045, 0.019], 8, 5, SKIN);
  c.ball(head(0, -0.21, 1.06), [0.021, 0.018, 0.02], 8, 5, { ...SKIN, c: [1, 0.95, 0.92] });
  for (const s of SIDES) c.ball(head(s * 0.09, -0.235, 1.035), [0.0135, 0.0125, 0.014], 6, 3, SKIN);
  smile(c, head, -0.57, 0.36, 0.17, 0.0082, { c: "#7a2f2a", gloss: 0.35 }, 1.004);
  for (const s of SIDES) c.ball(head(s * 0.385, -0.39, 1.002), [0.008, 0.008, 0.006], 5, 3, { ...SKIN, c: [0.8, 0.66, 0.62] });
}

const body = turned([[0.168, 0.018], [0.19, 0.024], [0.188, 0.06], [0.186, 0.12], [0.198, 0.22], [0.205, 0.3], [0.185, 0.37], [0.125, 0.43], [0.072, 0.462]], 0.74);

export const DOLL: Character = {
  ...figureOf("doll"),
  soft: true,
  grip: "trim",
  handSlots: ["trousers", "shirt"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["shirt", "trim", "trousers"],
      build(c) {
        c.lathe([[0.001, -0.1], [0.11, -0.095], [0.168, -0.06], [0.178, 0], [0.174, 0.03]], 20, { ...CREAM, shade: (_x, y) => lerp(0.6, 1, smooth(-0.1, -0.03, y)) * lerp(1, 0.66, smooth(0, 0.03, y)) }, { flat: 0.78 });
        const wool: Paint = { slot: 1, stuff: "knit", shade: (x, y) => lerp(1, 0.66, smooth(0.38, 0.46, y)) * lerp(1, 0.82, smooth(0.15, 0.2, Math.abs(x)) * smooth(0.3, 0.1, y)) };
        c.grid(20, 9, body.skin, wool, { round: true, exact: true });
        // The hem: a stripe between two seams.
        for (const [y, r, slot] of [[0.034, 0.014, 2], [0.078, 0.01, 2]] as const) c.grid(20, 3, (u, v) => { const a = v * TAU; const p = body.at(u * TAU, y - Math.sin(a) * r, 1); const k = 1 + ((1 - Math.cos(a)) * 0.35 * r) / 0.19 * 1.4; return [p[0] * k, p[1], p[2] * k]; }, { slot, stuff: "knit" }, { round: true, exact: true });
        // The V of the neck: the shirt under it, a knitted edge, the collar.
        c.grid(6, 4, (u, v) => body.at((u * 2 - 1) * lerp(0.02, 0.62, v ** 0.8), lerp(0.285, 0.445, v), 1.03), { ...CREAM, shade: (_x, y) => lerp(0.95, 0.72, smooth(0.38, 0.45, y)) }, { exact: true });
        for (const s of SIDES) {
          c.bar([[0.0, 0.274], [0.22, 0.32], [0.46, 0.375], [0.76, 0.425], [1.3, 0.448], [2.2, 0.452], [3.14, 0.452]].map(([a, y]) => body.at(s * a, y, 1.02)), 0.0125, 11, 4, { slot: 2, stuff: "knit" });
          c.bar([[0.03, 0.4], [0.35, 0.445], [0.9, 0.47], [1.8, 0.478], [3.14, 0.478]].map(([a, y]) => body.at(s * a, Math.min(y, 0.455), 1.04).map((q, i) => (i === 1 ? y : q)) as unknown as P3), 0.0145, 9, 4, CREAM);
          // Cables: two strands that go round each other.
          for (const way of [0, Math.PI]) c.bar(Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * 4.5 * Math.PI + way; const y = lerp(0.1, 0.31, i / 14); return body.at(s * (0.62 + 0.085 * Math.sin(a)), y, 1.025 + 0.022 * Math.cos(a)); }), 0.0115, 17, 3, { slot: 1, c: [1.12, 1.12, 1.12], stuff: "knit" });
        }
        c.ball(body.at(0, 0.345, 1.02), [0.008, 0.008, 0.004], 6, 3, { c: "#e8e0d0", gloss: 0.6 });
      },
    },
    { name: "head with cap", bones: ["head"], slots: ["skin", "hat", "trim"], only: "cap", build: (c) => (face(c), c.within(put([0, LOW, 0]), () => cap(c, [0.176, 0.146, 0.192], 0.084, { cloth: { slot: 2, stuff: "cloth" }, button: { slot: 3, stuff: "cloth" }, peak: 0.12, drop: 0.08 })), undefined) },
    { name: "head with helmet", bones: ["head"], slots: ["skin", "hat", "trim"], only: "helmet", build: (c) => (face(c), c.within(put([0, LOW + 0.008, 0.002], 0, 0, 0, [0.645, 0.715, 0.67]), () => c.finer(0.85, () => helmet(c))), undefined) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["trousers", "trim", "skin"],
      build(c) {
        c.lathe([[0.001, -0.06], [0.042, -0.045], [0.062, -0.01], [0.064, 0.05], [0.063, 0.13], [0.066, 0.168], [0.05, 0.172]], 11, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.82, 1, smooth(-0.04, 0.05, y)) });
        c.ring(0.0605, 0.0075, 0.158, 11, 3, { slot: 2, stuff: "knit" });
        c.lathe([[0.047, 0.16], [0.048, 0.2], [0.043, 0.26], [0.041, 0.295]], 10, { ...SKIN, slot: 3, shade: (_x, y) => lerp(0.66, 1, smooth(0.17, 0.2, y)) });
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["trousers", "shirt", "skin"],
      build(c) {
        c.lathe([[0.001, -0.045], [0.03, -0.034], [0.043, -0.002], [0.046, 0.05], [0.04, 0.11], [0.035, 0.16]], 12, { ...SKIN, slot: 3 });
        c.lathe([[0.034, 0.152], [0.05, 0.154], [0.055, 0.165], [0.053, 0.2], [0.05, 0.235], [0.03, 0.262]], 12, { slot: 1, stuff: "cloth" });
        c.ring(0.0535, 0.0085, 0.178, 10, 3, { slot: 2, stuff: "cloth" });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["trousers"], build: (c) => void c.lathe([[0.001, -0.075], [0.06, -0.06], [0.084, -0.01], [0.086, 0.06], [0.078, 0.14], [0.072, 0.19], [0.068, 0.25], [0.03, 0.305]], 12, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.62, 1, smooth(-0.02, 0.1, y)) }) },
    { name: "pad", bones: ["shinL", "shinR"], slots: ["trousers", "shirt"], build: (c) => pad(c, { slot: 1, c: [1.06, 1.06, 1.06], stuff: "cloth" }, { slot: 2, stuff: "cloth" }, { slot: 1, c: [0.9, 0.9, 0.9], stuff: "cloth" }, 4) },
    {
      name: "shoe",
      bones: ["shoeL", "shoeR"],
      slots: ["shoes", "shirt"],
      build(c) {
        shoe(c, { slot: 1, gloss: 0.35 }, { w: 0.068, h: 0.082, l: 0.128, sole: { slot: 2, gloss: 0.3 } });
        for (const z of [0.055, 0.088]) c.bar([-1, 0, 1].map((k) => [k * 0.034, -0.024 - (z - 0.05) * 0.5 - 0.013 * k * k, z] as const), 0.006, 4, 3, { slot: 2, stuff: "cloth" });
      },
    },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, stuff: "cloth", c: [1.05, 1.05, 1.05] }, { rolls: 0.17 }),
};
