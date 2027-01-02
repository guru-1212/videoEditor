import type { Character, Clay, Paint } from "./toy";
import { around, belt, cheek, dome, egg, eyes, fist, lerp, put, shoe, SIDES, skin, smile, smooth, TAU, turned } from "./kit";
import { figureOf } from "@/lib/engine/beat-steps-figures";

/** A cheerful little king: a gold crown, a velvet cloak with a fur collar. */
const SKIN: Paint = { slot: 1, gloss: 0.12 };
const HAIR: Paint = { slot: 2, stuff: "fur" };
const head = egg([0.222, 0.215, 0.208], [0, -0.03, 0]);
const body = turned([[0.001, -0.12], [0.12, -0.115], [0.195, -0.08], [0.213, 0.0], [0.214, 0.08], [0.213, 0.16], [0.207, 0.26], [0.185, 0.36], [0.13, 0.43], [0.07, 0.46]], 0.84);

function face(c: Clay, old: boolean) {
  c.grid(22, 11, skin(head, -Math.PI / 2, 0.85), { ...SKIN, shade: (_x, y) => lerp(0.72, 1, smooth(-0.24, -0.13, y)) }, { round: true });
  c.lathe([[0.075, -0.35], [0.08, -0.27], [0.09, -0.2]], 12, { ...SKIN, shade: () => 0.66 });
  eyes(c, head, { yaw: 0.35, pitch: 0.02, w: 0.033, h: 0.042, k: 1.004 });
  for (const s of SIDES) {
    c.ball(head(s * 1.52, -0.05, 1.01), [0.022, 0.042, 0.036], 8, 5, SKIN);
    cheek(c, head, [s * 0.62, -0.22], 0.19, SKIN, 0.5);
    c.bar([0.21, 0.35, 0.5].map((a, i) => head(s * a, [0.31, 0.37, 0.31][i], 1.02)), old ? 0.0135 : 0.0085, 4, 5, { ...HAIR, c: [0.92, 0.92, 0.92] });
  }
  c.ball(head(0, -0.13, 1.05), [0.03, 0.026, 0.027], 9, 6, { ...SKIN, c: [1, 0.88, 0.83] });
  // Hair: all round below the crown, longer behind.
  const line = (yaw: number) => { const a = Math.abs(yaw > Math.PI ? yaw - TAU : yaw); return lerp(0.48, -0.1, smooth(0.95, 1.15, a)) - 0.55 * smooth(1.5, 2.2, a); };
  const hair = (u: number, v: number) => head(u * TAU, lerp(line(u * TAU), 0.8, v), v < 0.1 ? 1.005 : 1.075);
  c.grid(28, 4, hair, HAIR, { round: true });
  if (!old) {
    smile(c, head, -0.42, 0.3, 0.16, 0.0078, { c: "#7a2f2a", gloss: 0.35 });
    return;
  }
  // A round beard from ear to ear, and a moustache over the smile.
  const beard = (u: number, v: number) => {
    const a = (u * 2 - 1) * 1.38;
    const top = lerp(-0.5, -0.08, smooth(0.35, 1.25, Math.abs(a)));
    const p = lerp(-1.25, top, v);
    return head(a, p, 1.01 + 0.17 * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.14)) ** 0.6 * (1 - 0.45 * smooth(0.5, 1.38, Math.abs(a))));
  };
  const shade = (_x: number, y: number) => lerp(0.8, 1, smooth(-0.27, -0.14, y));
  c.grid(20, 6, beard, { ...HAIR, shade });
  c.hairs(160, beard, { ...HAIR, shade }, { long: 0.05, wide: 0.022, lift: 0.22 });
  smile(c, head, -0.475, 0.2, 0.12, 0.009, { c: "#8d3a34", gloss: 0.35 }, 1.06);
  for (const s of SIDES) c.within(put(head(s * 0.2, -0.3, 1.12), s * 0.3, 0, -s * 0.32), () => void c.ball([0, 0, 0], [0.058, 0.023, 0.026], 10, 6, { ...HAIR, c: [1.06, 1.06, 1.06] }));
}
function crown(c: Clay) {
  const gold: Paint = { slot: 3, stuff: "metal", gloss: 0.6, light: 0.14 };
  const [r, y] = [0.222, 0.082];
  // The velvet in it.
  c.grid(18, 4, (u, v) => { const a = u * TAU; const p = (v * Math.PI) / 2; return [-Math.sin(a) * Math.cos(p) * r * 0.93, y + 0.03 + Math.sin(p) * 0.105, Math.cos(a) * Math.cos(p) * r * 0.9]; }, { c: "#7c3240", stuff: "plush" }, { round: true });
  // A band that ends in six points.
  const points = 6;
  c.grid(48, 3, (u, v) => {
    const a = u * TAU;
    const k = Math.abs((((u * points) % 1) + 1) % 1 - 0.5) * 2;
    const up = lerp(0.065, 0.16, k ** 1.25);
    const w = r * (1 + 0.05 * v * v);
    return [Math.sin(a) * w, y + v * up, Math.cos(a) * w * 0.96];
  }, gold, { round: true, exact: true });
  c.grid(26, 4, (u, v) => { const [a, b] = [u * TAU, v * TAU]; const q = r + 0.004 - Math.cos(b) * 0.011; return [Math.sin(a) * q, y + 0.006 - Math.sin(b) * 0.016, Math.cos(a) * q * 0.96]; }, gold, { round: true, exact: true });
  around(points, (a, i) => {
    c.ball([Math.sin(a) * r * 1.05, y + 0.168, Math.cos(a) * r * 1.008], [0.017, 0.017, 0.017], 6, 4, gold);
    c.within(put([Math.sin(a + TAU / 12) * r * 1.018, y + 0.043, Math.cos(a + TAU / 12) * r * 0.978], a + TAU / 12), () => void dome(c, [0, 0, 0], [0.018, 0.02, 0.011], 8, { c: ["#c94f5c", "#4f8fc0"][Math.min(i, points - 1 - i) % 2], gloss: 1, light: 0.12 }));
  });
}

export const KING: Character = {
  ...figureOf("king"),
  soft: true,
  grip: "robe",
  handSlots: ["shoes", "gold"],
  parts: [
    {
      name: "body",
      bones: ["chest"],
      slots: ["tunic", "robe", "gold"],
      build(c) {
        c.grid(20, 8, body.skin, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.62, 1, smooth(-0.11, -0.02, y)) }, { round: true, exact: true });
        belt(c, body, 0.035, 0.024, { slot: 2, c: [0.55, 0.5, 0.5], gloss: 0.4 }, 20, 4, 1);
        c.grid(14, 4, (u, v) => { const [a, b] = [u * TAU, v * TAU]; const q = 0.036 - Math.cos(b) * 0.008; const s = 1 / (Math.abs(Math.cos(a)) ** 4 + Math.abs(Math.sin(a)) ** 4) ** 0.25; return [Math.cos(a) * q * s, 0.035 + Math.sin(a) * q * s * 0.9, 0.2 + Math.sin(b) * 0.008]; }, { slot: 3, stuff: "metal", gloss: 0.8 }, { round: true, exact: true });
        for (const y of [0.13, 0.2, 0.27]) c.ball(body.at(0, y, 1.01), [0.014, 0.014, 0.009], 7, 3, { slot: 3, stuff: "metal", gloss: 0.8 });
        // The cloak: on the shoulders, open in front, in soft folds down the back.
        c.grid(25, 7, (u, v) => {
          const way = (u * 2 - 1);
          const a = Math.PI + way * lerp(2.5, 1.62, smooth(0, 0.35, v));
          const y = lerp(0.435, -0.5, v);
          const r = lerp(0.13, 0.243, smooth(0, 0.22, v)) + 0.055 * smooth(0.25, 1, v);
          const fold = 1 + 0.07 * smooth(0.15, 0.6, v) * Math.cos(way * 5.5 * Math.PI);
          return [Math.sin(a) * r * fold, y, Math.cos(a) * r * 0.88 * fold - 0.015 - 0.02 * v];
        }, { slot: 2, stuff: "plush" }, { exact: true, tone: (u, v) => { const q = lerp(1, 0.82 + 0.18 * Math.cos((u * 2 - 1) * 5.5 * Math.PI), smooth(0.15, 0.6, v)); return [q, q, q]; } });
        // The fur on it: white with dark spots, and at the hem.
        const fur = turned([[0.118, 0.475], [0.135, 0.49], [0.15, 0.48], [0.19, 0.42], [0.206, 0.365], [0.198, 0.342], [0.17, 0.35]].map(([r, y]) => [r, -y] as const), 0.8);
        const ruff = (u: number, v: number) => { const p = fur.skin(u, v); return [-p[0], -p[1], p[2]] as const; };
        const white: Paint = { c: "#efe7d8", stuff: "plush" };
        c.grid(18, 6, ruff, white, { round: true });
        c.hairs(130, (u, v) => ruff(1 - u, 1 - v), white, { long: 0.03, wide: 0.018, lift: 0.4, part: [0.05, 0.6] });
        around(9, (a) => { const p = ruff(1 - a / TAU, 0.66); c.within(put([p[0] * 1.02, p[1] + 0.004, p[2] * 1.02], a, -0.7), () => void dome(c, [0, 0, 0], [0.0085, 0.017, 0.005], 6, { c: "#3a3034" })); }, TAU / 18);
        c.ball([0, 0.372, 0.172], [0.024, 0.024, 0.014], 10, 5, { slot: 3, stuff: "metal", gloss: 0.8 });
      },
    },
    { name: "head with beard", bones: ["head"], slots: ["skin", "hair", "gold"], only: "beard", build: (c) => (face(c, true), crown(c)) },
    { name: "head", bones: ["head"], slots: ["skin", "hair", "gold"], only: "young", build: (c) => (face(c, false), crown(c)) },
    {
      name: "arm",
      bones: ["armL", "armR"],
      slots: ["tunic", "robe"],
      build(c) {
        // Puffed sleeves with stripes.
        c.grid(16, 9, (u, v) => { const y = lerp(-0.07, 0.2, v); const r = 0.073 * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.02)) ** 0.5 * (1 - 0.05 * Math.abs(Math.cos(u * 4 * TAU / 2))); return [Math.sin(u * TAU) * Math.max(0.001, r), y, Math.cos(u * TAU) * Math.max(0.001, r)]; }, { slot: 2, stuff: "cloth" }, { round: true, exact: true, tone: (u) => { const q = Math.round(u * 16) % 4 === 0 ? 1.5 : 1; return [q, q, q]; } });
        c.lathe([[0.046, 0.17], [0.052, 0.21], [0.049, 0.3], [0.001, 0.33]], 11, { slot: 1, stuff: "cloth" });
      },
    },
    {
      name: "forearm",
      bones: ["foreL", "foreR"],
      slots: ["shoes", "tunic", "gold"],
      build(c) {
        c.lathe([[0.001, -0.05], [0.036, -0.04], [0.05, 0], [0.046, 0.06], [0.043, 0.16]], 11, { slot: 2, stuff: "cloth" });
        c.lathe([[0.042, 0.142], [0.0565, 0.145], [0.057, 0.16], [0.048, 0.21], [0.046, 0.24], [0.03, 0.262]], 12, { slot: 1, gloss: 0.3 });
        c.ring(0.056, 0.0065, 0.15, 12, 3, { slot: 3, stuff: "metal", gloss: 0.8 });
      },
    },
    { name: "thigh", bones: ["thighL", "thighR"], slots: ["tunic"], build: (c) => void c.lathe([[0.001, -0.08], [0.062, -0.064], [0.092, 0], [0.094, 0.1], [0.088, 0.2], [0.072, 0.27], [0.001, 0.32]], 13, { slot: 1, stuff: "cloth", shade: (_x, y) => lerp(0.6, 1, smooth(0.0, 0.12, y)) }) },
    {
      name: "boot leg",
      bones: ["shinL", "shinR"],
      slots: ["tunic", "shoes", "gold"],
      build(c) {
        c.lathe([[0.001, -0.07], [0.056, -0.052], [0.076, 0], [0.072, 0.06]], 12, { slot: 1, stuff: "cloth" });
        // Turned-over tops.
        c.lathe([[0.06, 0.03], [0.09, 0.026], [0.098, 0.04], [0.092, 0.09], [0.078, 0.095], [0.07, 0.15], [0.072, 0.27]], 14, { slot: 2, gloss: 0.35, shade: (_x, y) => (y < 0.092 ? 1.25 : 1) });
        c.ring(0.0945, 0.0055, 0.082, 14, 3, { slot: 3, stuff: "metal", gloss: 0.8 });
      },
    },
    { name: "boot", bones: ["shoeL", "shoeR"], slots: ["shoes", "gold"], build: (c) => shoe(c, { slot: 1, gloss: 0.4 }, { sole: { slot: 1, c: [0.5, 0.5, 0.5], gloss: 0.3 } }) },
  ],
  hand: (c, move) => fist(c, move, { slot: 1, gloss: 0.3 }, { rolls: 0.12 }),
};
