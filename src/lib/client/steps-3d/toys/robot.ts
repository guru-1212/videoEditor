import type { Character, Clay, Paint } from "./toy";
import { dome, box, fist, lerp, put, SIDES, skin, smooth, TAU } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A friendly little robot of painted tin: bare metal at its joints, a dark screen for a face. */
const TIN: Paint = { slot: 1, gloss: 0.72 };
const METAL: Paint = { slot: 2, stuff: "metal", gloss: 0.7 };
const SCREEN: Paint = { c: "#0d1119", gloss: 0.35 };
const body = box([0.19, 0.235, 0.152], 0.42, [0, 0.185, 0], 0.36);
const head = box([0.234, 0.2, 0.197], 0.46, [0, -0.02, 0], 0.42);

/** A bent hose: rings on a stick. */
const hose = (c: Clay, r: number, from: number, to: number, n: number, paint: Paint = METAL) =>
  void c.lathe(Array.from({ length: n * 2 + 1 }, (_, i) => [i % 2 ? r : r * 0.76, lerp(from, to, i / (n * 2))] as const), 10, paint);
/** Small round heads of screws. */
const screw = (c: Clay, m: ReturnType<typeof put>, r = 0.0125) => c.within(m, () => void c.ball([0, 0, 0], [r, r, r * 0.6], 6, 2, METAL));

/** A cap of tin that fits on the box of its head. */
function tinCap(c: Clay) {
  const dark: Paint = { slot: 1, c: [0.4, 0.42, 0.48], gloss: 0.6 };
  const shell = box([0.25, 0.155, 0.212], 0.46, [0, 0.1, 0], 0.55);
  c.grid(28, 6, (u, v) => shell(u * TAU, v < 0.02 ? 0.02 : lerp(0, Math.PI / 2, v), v < 0.02 ? 0.96 : 1), dark, { round: true });
  c.grid(28, 2, (u, v) => { const p = shell(u * TAU, 0, 1 + 0.035 * Math.sin(v * Math.PI)); return [p[0], 0.112 + (v - 0.5) * 0.026, p[2]]; }, METAL, { round: true, exact: true });
  c.grid(12, 6, (u, v) => {
    const [k, t] = [u * 2 - 1, v * TAU];
    const d = (0.5 - 0.5 * Math.cos(t)) * 0.08 * Math.max(0, 1 - Math.abs(k) ** 4) ** 0.5;
    return [k * 0.15 * (1 + d * 0.3), 0.106 - d * 0.1 - Math.sin(t) * 0.009, 0.2 + d];
  }, dark);
  c.ball([0, 0.256, 0], [0.026, 0.014, 0.026], 7, 3, METAL);
}
function face(c: Clay, capped: boolean) {
  c.grid(28, 12, skin(head), { ...TIN, shade: (_x, y) => lerp(0.72, 1, smooth(-0.22, -0.12, y)) }, { round: true });
  // A frame with the screen in it; the corners are round.
  const square = (a: number) => 1 / (Math.abs(Math.cos(a)) ** 5 + Math.abs(Math.sin(a)) ** 5) ** 0.2;
  const plate = (w: number, h: number, z: number, paint: Paint, lift: number) =>
    c.grid(24, 3, (u, v) => {
      const a = u * TAU;
      const r = square(a) * [1, 0.985, 0.9, 0.0001][Math.round(v * 3)];
      return [Math.cos(a) * r * w, -0.02 + Math.sin(a) * r * h, z + [-0.03, lift * 0.6, lift, lift + 0.003][Math.round(v * 3)]];
    }, paint, { round: true, exact: true });
  plate(0.182, 0.142, 0.196, METAL, 0.012);
  plate(0.166, 0.126, 0.2, SCREEN, 0.0125);
  // Its eyes and its mouth are light.
  const lamp: Paint = { slot: 3, c: [1.1, 1.1, 1.1], light: 0.75 };
  for (const s of SIDES) {
    dome(c, [s * 0.074, 0.012, 0.213], [0.031, 0.04, 0.007], 18, lamp);
    dome(c, [s * 0.074 + 0.011, 0.027, 0.2195], [0.0085, 0.01, 0.003], 8, { c: "#ffffff", light: 1 });
    dome(c, [s * 0.122, -0.052, 0.2135], [0.017, 0.009, 0.004], 10, { slot: 3, c: [0.9, 0.42, 0.42], light: 0.7 });
  }
  c.bar([-1, -0.6, -0.2, 0.2, 0.6, 1].map((k) => [k * 0.042, -0.078 + 0.02 * k * k, 0.217] as const), 0.0066, 7, 4, lamp);
  for (const s of SIDES) {
    c.within(put([s * 0.233, -0.02, 0], (s * Math.PI) / 2), () => {
      const turn = put([0, 0, 0], 0, Math.PI / 2);
      c.lathe([[0.066, -0.01], [0.07, 0.008], [0.066, 0.022], [0.05, 0.026]], 14, METAL, { move: turn });
      c.lathe([[0.048, 0.02], [0.046, 0.034], [0.03, 0.041], [0.001, 0.042]], 11, { slot: 1, c: [0.72, 0.72, 0.72], gloss: 0.7 }, { move: turn });
    });
    if (!capped) for (const z of [-0.11, 0.1]) screw(c, put([s * 0.165, 0.158, z], 0, -Math.PI / 2));
  }
  if (!capped) {
    c.lathe([[0.05, 0.165], [0.05, 0.186], [0.036, 0.196], [0.02, 0.198]], 12, METAL);
    hose(c, 0.0165, 0.195, 0.27, 3);
    c.ball([0, 0.296, 0], [0.034, 0.034, 0.034], 10, 6, { slot: 3, light: 0.7, gloss: 0.5 });
  }
}

export const ROBOT: Character = {
  ...figureOf("robot"),
  soft: true,
  grip: "body",
  handSlots: ["shoes", "metal"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["body", "metal", "light"],
      build(c) {
        c.grid(28, 12, skin(body), { ...TIN, shade: (_x, y) => lerp(0.7, 1, smooth(-0.04, 0.04, y)) }, { round: true });
        hose(c, 0.15, -0.1, -0.03, 2);
        hose(c, 0.078, 0.4, 0.5, 3);
        // A seam all round, held by screws.
        for (const [y, k] of [[0.118, 1.004]] as const) c.grid(28, 2, (u, v) => { const p = body(u * TAU, 0, k + 0.03 * Math.sin(v * Math.PI)); return [p[0], y + (v - 0.5) * 0.02, p[2]]; }, METAL, { round: true, exact: true });
        // The chest: a round lamp in a metal ring, and three small ones.
        c.within(put([0, 0.265, 0.148]), () => {
          const lay = put([0, 0, 0], 0, Math.PI / 2);
          c.lathe([[0.072, -0.012], [0.072, 0.008], [0.062, 0.017], [0.052, 0.008]], 16, METAL, { move: lay });
          dome(c, [0, 0, -0.002], [0.055, 0.055, 0.022], 20, { slot: 3, light: 0.6, gloss: 0.8 });
        });
        for (const k of [-1, 0, 1]) dome(c, [k * 0.046, 0.06, 0.153], [0.013, 0.013, 0.008], 9, k ? { slot: 2, stuff: "metal", gloss: 0.8 } : { slot: 3, light: 0.8 });
        for (const s of SIDES) for (const y of [0.16, 0.365]) screw(c, put([s * 0.138, y, 0.143], s * 0.25));
        // A box with two slits on its back.
        const pack = box([0.11, 0.1, 0.04], 0.4, [0, 0.25, -0.155]);
        c.grid(16, 6, skin(pack), { slot: 1, c: [0.72, 0.72, 0.72], gloss: 0.6 }, { round: true });
      },
    },
    { name: "head with antenna", bones: ["head"], slots: ["body", "metal", "light"], only: "antenna", build: (c) => face(c, false) },
    // (Its cap has the body's colour, darker: a part has three colours.)
    { name: "head with cap", bones: ["head"], slots: ["body", "metal", "light"], only: "cap", build: (c) => (face(c, true), tinCap(c)) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["body", "metal"],
      build(c) {
        c.ball([0, 0, 0], [0.066, 0.066, 0.066], 11, 7, METAL);
        hose(c, 0.04, 0.19, 0.27, 3);
        c.lathe([[0.046, 0.075], [0.058, 0.08], [0.06, 0.1], [0.06, 0.17], [0.058, 0.19], [0.046, 0.195]], 12, TIN);
        c.ball([0, 0.3, 0], [0.048, 0.048, 0.048], 9, 5, METAL);
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["body", "metal"],
      build(c) {
        c.lathe([[0.03, 0.035], [0.047, 0.04], [0.05, 0.06], [0.056, 0.165], [0.056, 0.2], [0.05, 0.212], [0.036, 0.214]], 12, TIN);
        c.ring(0.053, 0.0075, 0.158, 12, 3, METAL);
        c.lathe([[0.036, 0.205], [0.036, 0.255], [0.02, 0.262]], 10, METAL);
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["body", "metal"], build: (c) => { c.ball([0, 0, 0], [0.072, 0.072, 0.072], 10, 6, METAL); hose(c, 0.058, 0.05, 0.25, 5); } },
    {
      name: "shin",
      bones: ["shinL", "shinR"],
      slots: ["body", "metal"],
      build(c) {
        c.ball([0, 0, 0], [0.068, 0.068, 0.068], 10, 6, METAL);
        // A tin boot-leg, wider below.
        const leg = (yaw: number, y: number, k = 1) => { const r = lerp(0.07, 0.096, smooth(0.04, 0.24, y)) * k; const e = (v: number) => Math.sign(v) * Math.abs(v) ** 0.7; return [e(Math.sin(yaw)) * r, y, e(Math.cos(yaw)) * r] as const; };
        const rows = [[0.05, 0.7], [0.052, 0.94], [0.06, 1], [0.12, 1], [0.2, 1], [0.232, 1], [0.244, 0.95], [0.247, 0.6]];
        c.grid(16, 7, (u, v) => leg(u * TAU, ...(rows[Math.round(v * 7)] as [number, number])), TIN, { round: true, exact: true });
        c.grid(16, 2, (u, v) => { const p = leg(u * TAU, 0.2, 1 + 0.06 * Math.sin(v * Math.PI)); return [p[0], 0.2 + (v - 0.5) * 0.02, p[2]]; }, METAL, { round: true, exact: true });
        for (const y of [0.1, 0.155]) screw(c, put([0, y, leg(0, y)[2] + 0.001]), 0.014);
      },
    },
    {
      name: "foot",
      bones: ["shoeL", "shoeR"],
      slots: ["shoes", "metal"],
      build(c) {
        const foot = box([0.084, 0.05, 0.132], 0.5, [0, -0.046, 0.042], 0.5);
        c.grid(16, 7, (u, v) => { const p = skin(foot)(u, v); return [p[0], Math.max(-0.0985, p[1] - 0.16 * Math.max(0, p[2] - 0.05) * (p[1] > -0.05 ? 1 : 0)), p[2]]; }, { slot: 1, gloss: 0.6 }, { round: true });
        c.grid(16, 2, (u, v) => { const p = foot(u * TAU, 0, 1 + 0.05 * Math.sin(v * Math.PI)); return [p[0], -0.077 + (v - 0.5) * 0.022, p[2]]; }, METAL, { round: true, exact: true });
      },
    },
  ],
  hand(c, move) {
    fist(c, move, { slot: 1, gloss: 0.6 }, { rolls: 0.16 });
    c.within(move, () => void c.ring(0.06, 0.007, 0, 11, 3, { slot: 2, stuff: "metal", gloss: 0.8 }));
  },
};
