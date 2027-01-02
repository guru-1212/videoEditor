import type { Character, Clay, Paint } from "./toy";
import { belt, cheek, dome, egg, fist, lerp, onto, patch, put, shoe, SIDES, skin, smile, smooth, TAU, tube, turned, type P3 } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A tabby cat with smooth short fur, in a sailor's striped shirt and shorts. */
const FUR: Paint = { slot: 1, stuff: "fur" };
const PALE: Paint = { slot: 2, stuff: "fur" };
const DARKER: Paint = { slot: 1, c: [0.62, 0.55, 0.52], stuff: "plush" };
// Wide cheeks, a flat top.
const head = egg([0.245, 0.215, 0.212], [0, -0.038, 0], ([x, y, z], yaw, p) => {
  const low = smooth(0.35, -0.5, Math.sin(p));
  return [x * (1 + 0.06 * low), y * (Math.sin(p) > 0 ? 0.94 : 1), z * (1 + 0.02 * Math.cos(yaw) * low)];
});
const body = turned([[0.001, -0.115], [0.1, -0.11], [0.17, -0.07], [0.196, -0.01], [0.2, 0.06], [0.197, 0.16], [0.19, 0.26], [0.168, 0.35], [0.12, 0.42], [0.07, 0.46]], 0.84);

function face(c: Clay, hat: boolean) {
  const shade = (_x: number, y: number) => lerp(0.74, 1, smooth(-0.24, -0.1, y));
  c.grid(24, 13, skin(head, -Math.PI / 2, hat ? 1.1 : Math.PI / 2), { ...FUR, shade }, { round: true });
  c.lathe([[0.074, -0.32], [0.078, -0.26], [0.1, -0.19]], 13, { ...FUR, shade: () => 0.62 });
  // Tufts on the cheeks, hardly any elsewhere: this fur lies flat.
  c.hairs(230, skin(head), { ...FUR, shade }, { long: 0.03, wide: 0.02, lift: 0.3, skip: (_x, y, z) => z > 0.13 || y > 0.06 });
  // (The ears are leaves, a little hollow.)
  for (const s of SIDES)
    c.within(put([s * 0.15, 0.118, -0.005], s * 0.35, -0.08, -s * 0.34), () => {
      const ear = (w: number, h: number, z: number, d: number, paint: Paint) => c.grid(12, 5, (u, v) => { const a = u * TAU; const r = (1 - v) ** 0.72; return [Math.sin(a) * w * r, v * h, z + Math.cos(a) * d * r]; }, paint, { round: true });
      ear(0.082, 0.175, 0, 0.032, FUR);
      ear(0.053, 0.128, 0.018, 0.022, { c: "#dba294", stuff: "fur" });
    });
  // Three stripes on the forehead and two on each cheek.
  if (!hat) for (const [a, p, l] of [[0, 0.62, 0.26], [0.27, 0.58, 0.2], [-0.27, 0.58, 0.2]] as const) patch(c, head, [a, p], [0.055, l], 0.008, DARKER, { seg: 10 });
  for (const s of SIDES) for (const p of [-0.05, -0.33]) patch(c, head, [s * 1.18, p], [0.24, 0.055], 0.008, DARKER, { seg: 10, tilt: s * 0.25 });
  // Large green eyes with a round pupil, a light edge round them.
  for (const s of SIDES)
    c.within(onto(head, s * 0.4, 0.06, 1.004), () => {
      dome(c, [0, 0, 0], [0.05, 0.054, 0.01], 18, { c: "#33231d", gloss: 0.5 });
      dome(c, [0, 0, 0.003], [0.0445, 0.0485, 0.0115], 18, { c: "#a3b566", gloss: 1, light: 0.05 });
      dome(c, [0, 0, 0.0105], [0.0375, 0.0435, 0.0075], 18, { c: "#15100d", gloss: 1 });
      dome(c, [0.0135, 0.018, 0.0162], [0.0115, 0.0115, 0.003], 8, { c: "#ffffff", light: 0.4 });
      dome(c, [-0.013, -0.018, 0.0155], [0.0055, 0.0055, 0.0025], 6, { c: "#ffffff", light: 0.3 });
    });
  // The muzzle: two soft halves, a chin, a pink nose, whiskers.
  for (const s of SIDES) {
    c.ball([s * 0.037, -0.098, 0.196], [0.053, 0.043, 0.038], 12, 7, PALE);
    cheek(c, head, [s * 0.74, -0.3], 0.14, { slot: 1, stuff: "plush" }, 0.4);
    for (const [y, tip] of [[-0.085, 0.02], [-0.105, -0.018]] as const) c.bar([[s * 0.06, y, 0.222], [s * 0.14, y + tip * 0.6, 0.222], [s * 0.195, y + tip, 0.204]], 0.0042, 4, 3, { c: "#fbf3e6", gloss: 0.3 });
    smile(c, (a, p, k = 1) => { const q: P3 = [s * 0.032 + Math.sin(a) * 0.053 * k, -0.098 + Math.sin(p) * 0.043 * k, 0.196 + Math.cos(a) * Math.cos(p) * 0.038 * k]; return q; }, -0.95, 0.62, 0.42, 0.0052, { c: "#4a2a24" }, 1.04);
  }
  c.ball([0, -0.14, 0.18], [0.04, 0.026, 0.03], 9, 5, PALE);
  c.ball([0, -0.066, 0.228], [0.021, 0.015, 0.013], 9, 5, { c: "#c9706c", gloss: 0.7 });
}

/** A flat sailor's cap between the ears. */
function sailor(c: Clay) {
  c.lathe([[0.145, 0.135], [0.158, 0.14], [0.16, 0.185], [0.152, 0.195]], 22, { slot: 3, stuff: "cloth" }, { flat: 0.94 });
  c.lathe([[0.15, 0.19], [0.186, 0.215], [0.19, 0.235], [0.172, 0.255], [0.09, 0.265], [0.001, 0.268]], 22, { c: "#eee7d9", stuff: "cloth" }, { flat: 0.94 });
  c.ball([0, 0.272, 0], [0.03, 0.022, 0.03], 9, 5, { slot: 3, stuff: "plush" });
}

export const CAT: Character = {
  ...figureOf("cat"),
  soft: true,
  grip: "trousers",
  handSlots: ["pale", "fur"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["shirt", "trousers", "scarf"],
      build(c) {
        c.grid(20, 5, (u, v) => body.at(u * TAU, lerp(-0.114, 0.05, v)), { slot: 2, stuff: "cloth", shade: (_x, y) => lerp(0.66, 1, smooth(-0.1, -0.03, y)) }, { round: true, exact: true });
        // A knitted shirt with stripes: each stripe has its own rows, so its edges are sharp.
        const white: Paint = { c: "#eee6d6", stuff: "cloth" };
        const edge = [0.035, 0.085, 0.12, 0.17, 0.205, 0.255, 0.29, 0.34, 0.375, 0.445];
        edge.slice(1).forEach((to, i) => c.grid(20, i === 8 ? 3 : 1, (u, v) => { const y = lerp(edge[i], to, v); return body.at(u * TAU, y, 1.035); }, { ...(i % 2 ? { slot: 1, stuff: "cloth" } : white), shade: (_x, y) => lerp(1, 0.72, smooth(0.36, 0.44, y)) }, { round: true, exact: true }));
        belt(c, body, 0.035, 0.012, white, 20, 3, 1.04);
        // The scarf: a collar at the back, a knot in front.
        c.ring(0.104, 0.034, 0.456, 18, 6, { slot: 3, stuff: "cloth" }, 0.95);
        c.ball([0, 0.395, 0.128], [0.03, 0.027, 0.023], 9, 5, { slot: 3, stuff: "cloth" });
        for (const s of SIDES) c.grid(5, 4, (u, v) => { const k = u * 2 - 1; return [s * (0.008 + 0.05 * v) + k * lerp(0.014, 0.032, v), lerp(0.392, 0.285, v), lerp(0.138, 0.19, v ** 0.6) - 0.008 * k * k]; }, { slot: 3, stuff: "cloth" }, { exact: true });
      },
    },
    {
      name: "tail",
      bones: ["hips"],
      slots: ["fur", "pale"],
      build(c) {
        const line: P3[] = [[0, -0.05, -0.13], [0, -0.1, -0.25], [0, -0.02, -0.34], [0, 0.14, -0.35], [0, 0.28, -0.31], [0, 0.36, -0.36]];
        const thick = (k: number) => 0.036 * (k > 0.9 ? Math.sqrt(Math.max(0, 1 - ((k - 0.9) / 0.1) ** 2)) + 0.01 : 1) * lerp(0.8, 1.08, k);
        tube(c, line, thick, 15, 9, FUR, (_u, v) => (v > 0.84 ? [1.5, 1.6, 1.75] : Math.round(v * 15) % 4 === 2 ? [0.62, 0.55, 0.52] : [1, 1, 1]));
      },
    },
    { name: "head", bones: ["head"], slots: ["fur", "pale"], only: "ears", build: (c) => face(c, false) },
    { name: "head with cap", bones: ["head"], slots: ["fur", "pale", "shirt"], only: "sailor cap", build: (c) => (face(c, true), sailor(c)) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["shirt", "fur"],
      build(c) {
        const white: Paint = { c: "#eee6d6", stuff: "cloth" };
        c.lathe([[0.001, -0.066], [0.044, -0.05], [0.065, -0.012], [0.067, 0.04]], 12, white);
        c.lathe([[0.067, 0.04], [0.066, 0.08]], 12, { slot: 1, stuff: "cloth" });
        c.lathe([[0.066, 0.08], [0.066, 0.12]], 12, white);
        c.lathe([[0.066, 0.12], [0.067, 0.16], [0.05, 0.166]], 12, { slot: 1, stuff: "cloth" });
        c.lathe([[0.05, 0.15], [0.052, 0.2], [0.048, 0.3], [0.001, 0.335]], 11, { ...FUR, slot: 2 });
      },
    },
    { name: "forearm", bones: ["foreL", "foreR"], slots: ["fur", "pale"], build: (c) => { c.lathe([[0.001, -0.052], [0.035, -0.04], [0.049, 0], [0.047, 0.08], [0.045, 0.15]], 11, FUR); c.lathe([[0.0465, 0.1], [0.049, 0.108], [0.049, 0.13], [0.0465, 0.138]], 11, DARKER); c.lathe([[0.045, 0.14], [0.05, 0.17], [0.05, 0.22], [0.03, 0.262]], 11, PALE); } },
    {
      name: "thigh",
      bones: ["thighL", "thighR"],
      slots: ["trousers", "fur"],
      build(c) {
        c.lathe([[0.001, -0.08], [0.062, -0.064], [0.09, -0.01], [0.093, 0.1], [0.097, 0.18], [0.08, 0.186]], 13, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.66, 1, smooth(0, 0.1, y)) });
        c.lathe([[0.066, 0.17], [0.066, 0.24], [0.06, 0.28], [0.001, 0.32]], 11, { ...FUR, slot: 2 });
      },
    },
    { name: "shin", bones: ["shinL", "shinR"], slots: ["fur", "pale"], build: (c) => { c.lathe([[0.001, -0.06], [0.05, -0.045], [0.067, 0], [0.062, 0.08], [0.06, 0.16]], 12, FUR); c.lathe([[0.06, 0.07], [0.0655, 0.08], [0.064, 0.105], [0.06, 0.113]], 12, DARKER); c.lathe([[0.059, 0.15], [0.064, 0.16], [0.062, 0.22], [0.06, 0.26]], 12, PALE); } },
    { name: "paw", bones: ["shoeL", "shoeR"], slots: ["pale", "fur"], build: (c) => { shoe(c, { slot: 1, stuff: "fur" }, { w: 0.08, h: 0.084, l: 0.125, seg: 14 }); for (const s of SIDES) c.bar([[s * 0.022, -0.078, 0.166], [s * 0.022, -0.052, 0.155], [s * 0.021, -0.034, 0.128]], 0.0052, 3, 3, { slot: 1, c: [0.55, 0.46, 0.44] }); } },
  ],
  hand: (c, move) => fist(c, move, PALE_HAND, { rolls: 0.12 }),
};
const PALE_HAND: Paint = { slot: 1, stuff: "fur" };
