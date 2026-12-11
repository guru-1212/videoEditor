import { describe, expect, it } from "vitest";
import { estimateStep, motionSize, trackShot, type CamStep } from "@/lib/engine/camera-motion";
import { Rng } from "@/lib/engine/random";

/** A textured "scene": smooth value noise, features about 8 px across. */
function scene(seed: string) {
  const rng = new Rng(seed);
  const N = 64;
  const g = Array.from({ length: N * N }, () => rng.range(0, 1));
  const at = (i: number, j: number) => g[((j % N) + N) % N * N + (((i % N) + N) % N)];
  const sm = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const u = x / 7 + 1000;
    const v = y / 7 + 1000;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = sm(u - i);
    const fv = sm(v - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fu;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
    return a + (b - a) * fv;
  };
}

/** Frame w×h showing the scene moved by zoom s, turn r (deg), shift (x, y) in frame fractions. */
function render(tex: (x: number, y: number) => number, w: number, h: number, m: { s: number; r: number; x: number; y: number }) {
  const out = new Float32Array(w * h);
  const th = (m.r * Math.PI) / 180;
  const c = Math.cos(th) / m.s;
  const sn = Math.sin(th) / m.s;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      // Inverse: p = A·q + t  →  q = A⁻¹(p − t)
      const px = i + 0.5 - w / 2 - m.x * w;
      const py = j + 0.5 - h / 2 - m.y * h;
      out[j * w + i] = tex(c * px + sn * py, -sn * px + c * py);
    }
  return out;
}

const { w, h } = motionSize(9 / 16);

describe("camera motion: one step", () => {
  const tex = scene("a");
  const base = render(tex, w, h, { s: 1, r: 0, x: 0, y: 0 });
  it.each([
    ["shift right", { s: 1, r: 0, x: 0.03, y: 0 }],
    ["shift up", { s: 1, r: 0, x: 0, y: -0.02 }],
    ["zoom in", { s: 1.04, r: 0, x: 0, y: 0 }],
    ["zoom out", { s: 0.96, r: 0, x: 0, y: 0 }],
    ["turn", { s: 1, r: 2, x: 0, y: 0 }],
    ["all", { s: 1.03, r: -1.5, x: -0.02, y: 0.015 }],
  ])("%s", (_, m) => {
    const st = estimateStep(base, render(tex, w, h, m), w, h)!;
    expect(st).not.toBeNull();
    expect(st.s).toBeCloseTo(m.s, 2);
    expect(Math.abs(st.r - m.r)).toBeLessThan(0.3);
    expect(Math.abs(st.x - m.x)).toBeLessThan(0.004);
    expect(Math.abs(st.y - m.y)).toBeLessThan(0.004);
    expect(st.c).toBeGreaterThan(0.5);
  });
  it("brightness change (a flash fading) doesn't fool it", () => {
    const moved = render(tex, w, h, { s: 1, r: 0, x: 0.02, y: 0 }).map((v) => v * 0.8 + 0.15);
    const st = estimateStep(base, moved, w, h)!;
    expect(Math.abs(st.x - 0.02)).toBeLessThan(0.004);
  });
  it("a flat frame gives nothing", () => {
    expect(estimateStep(new Float32Array(w * h).fill(0.5), new Float32Array(w * h).fill(0.5), w, h)).toBeNull();
  });
  it("a still caption over a moving picture is ignored", () => {
    const a = base.slice();
    const b = render(tex, w, h, { s: 1, r: 0, x: 0.025, y: 0 });
    // Caption: a still band of text-like stripes over the bottom fifth.
    for (let j = Math.floor(h * 0.78); j < Math.floor(h * 0.92); j++)
      for (let i = 0; i < w; i++) a[j * w + i] = b[j * w + i] = (i >> 1) % 3 === 0 ? 1 : 0.1;
    const st = estimateStep(a, b, w, h)!;
    expect(Math.abs(st.x - 0.025)).toBeLessThan(0.005);
  });
});

/** Frames of a shot moving from `from` to `to` with an easing, 30 frames a second. */
function shot(tex: (x: number, y: number) => number, dur: number, path: (u: number) => { s: number; r: number; x: number; y: number }, t0 = 0) {
  const frames: { t: number; cam?: CamStep | null }[] = [];
  let prev: Float32Array | null = null;
  const n = Math.round(dur * 30);
  for (let k = 0; k <= n; k++) {
    const img = render(tex, w, h, path(k / n));
    frames.push({ t: t0 + k / 30, cam: prev ? estimateStep(prev, img, w, h) : null });
    prev = img;
  }
  return frames;
}

describe("camera motion: a shot", () => {
  const tex = scene("b");
  const easeOut = (u: number) => 1 - (1 - u) ** 3;
  it("slow zoom in, easing out", () => {
    const f = shot(tex, 1.2, (u) => ({ s: 1 + 0.3 * easeOut(u), r: 0, x: 0, y: 0 }));
    const m = trackShot(f, 0, 1.2);
    const last = m.keys[m.keys.length - 1];
    expect(Math.abs(last.s - 1.3)).toBeLessThan(0.02);
    expect(m.keys.length).toBeLessThanOrEqual(4);
    expect(m.keys[0].e).not.toBe("linear");
    expect(m.tags).toContain("zoomIn");
    expect(m.conf).toBeGreaterThan(0.6);
    expect(m.shake).toBe(0);
  });
  it("pan with the picture sliding left = camera pans right", () => {
    const f = shot(tex, 1, (u) => ({ s: 1, r: 0, x: -0.12 * u, y: 0 }));
    const m = trackShot(f, 0, 1);
    expect(Math.abs(m.keys[m.keys.length - 1].x + 0.12)).toBeLessThan(0.008);
    expect(m.tags).toEqual(["panRight"]);
  });
  it("a turn", () => {
    const f = shot(tex, 1, (u) => ({ s: 1, r: 6 * u, x: 0, y: 0 }));
    const m = trackShot(f, 0, 1);
    expect(Math.abs(m.keys[m.keys.length - 1].r - 6)).toBeLessThan(0.5);
    expect(m.tags).toContain("rotateCW");
  });
  it("a handheld shake is split off the smooth move", () => {
    const rng = new Rng("shake");
    const jit = Array.from({ length: 40 }, () => [rng.range(-0.015, 0.015), rng.range(-0.015, 0.015)]);
    const f = shot(tex, 1.2, (u) => {
      const k = Math.round(u * 36);
      return { s: 1, r: 0, x: jit[k][0], y: jit[k][1] };
    });
    const m = trackShot(f, 0, 1.2);
    expect(m.shake).toBeGreaterThan(0.25);
    expect(m.tags).toContain("shake");
  });
  it("a still shot is still", () => {
    const f = shot(tex, 1, () => ({ s: 1, r: 0, x: 0, y: 0 }));
    const m = trackShot(f, 0, 1);
    expect(m.tags).toEqual(["still"]);
    expect(m.keys).toHaveLength(2);
  });
  it("punch in then hold", () => {
    const f = shot(tex, 1.2, (u) => ({ s: 1 + 0.25 * Math.min(1, u / 0.2), r: 0, x: 0, y: 0 }));
    const m = trackShot(f, 0, 1.2);
    expect(m.tags).toContain("punchIn");
  });
});

describe("camera motion: unclear frames", () => {
  it("bridges unclear steps (also at the start of a shot) with the speed around them", () => {
    // A steady turn of 8° over 2 s, measured every 60 ms; the first 4 and some middle steps unclear.
    const frames: { t: number; cam?: CamStep | null }[] = [{ t: 0 }];
    const dt = 0.06;
    for (let k = 1; k * dt <= 2 + 1e-9; k++) {
      const bad = k <= 4 || (k >= 15 && k <= 18);
      frames.push({ t: k * dt, cam: { s: 1, r: bad ? 0 : (8 / 2) * dt, x: 0, y: 0, c: bad ? 0 : 0.9, from: (k - 1) * dt } });
    }
    const m = trackShot(frames, 0, 2);
    expect(Math.abs(m.keys[m.keys.length - 1].r - 8)).toBeLessThan(0.6);
    expect(m.keys.length).toBeLessThanOrEqual(3);
  });
});

describe("camera motion: speed", () => {
  it("one frame pair takes a few milliseconds (catches big slow-downs; other tests run alongside)", () => {
    const tex = scene("c");
    const a = render(tex, w, h, { s: 1, r: 0, x: 0, y: 0 });
    const b = render(tex, w, h, { s: 1.01, r: 0.3, x: 0.01, y: 0 });
    estimateStep(a, b, w, h);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) estimateStep(a, b, w, h);
    const ms = (performance.now() - t0) / 20;
    expect(ms).toBeLessThan(40);
  });
});
