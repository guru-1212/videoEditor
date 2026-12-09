import type { EasingName } from "./types";

export type EaseFn = (t: number) => number;

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Solve a CSS-style cubic-bezier(x1, y1, x2, y2) easing curve. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EaseFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    x = clamp01(x);
    // Newton-Raphson, falling back to bisection.
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (x > v) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

const c1 = 1.70158;
const c3 = c1 + 1;

export const EASINGS: Record<Exclude<EasingName, "custom">, EaseFn> = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - Math.pow(1 - t, 3),
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  sharp: (t) =>
    t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  backOut: (t) => 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2),
  backIn: (t) => c3 * t * t * t - c1 * t * t,
  elastic: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  bounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
  spring: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Damped harmonic oscillator settling at 1.
    return 1 - Math.exp(-6.5 * t) * Math.cos(2 * Math.PI * 1.35 * t);
  },
  hold: (t) => (t >= 1 ? 1 : 0),
};

export const EASING_LABELS: Record<EasingName, string> = {
  linear: "Linear",
  easeIn: "Ease in",
  easeOut: "Ease out",
  easeInOut: "Ease in-out",
  sharp: "Sharp (expo)",
  backOut: "Overshoot",
  backIn: "Anticipate",
  elastic: "Elastic",
  bounce: "Bounce",
  spring: "Spring",
  hold: "Hold",
  custom: "Custom bezier",
};

const bezierCache = new Map<string, EaseFn>();

export function getEasing(name: EasingName, bezier?: [number, number, number, number]): EaseFn {
  if (name === "custom") {
    const b = bezier ?? [0.25, 0.1, 0.25, 1];
    const key = b.join(",");
    let fn = bezierCache.get(key);
    if (!fn) {
      fn = cubicBezier(b[0], b[1], b[2], b[3]);
      bezierCache.set(key, fn);
    }
    return fn;
  }
  return EASINGS[name] ?? EASINGS.linear;
}

export function ease(name: EasingName, t: number, bezier?: [number, number, number, number]): number {
  return getEasing(name, bezier)(clamp01(t));
}
