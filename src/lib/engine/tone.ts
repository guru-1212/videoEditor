/**
 * The overall colour of a picture, and the clip adjustment that moves one picture's colour towards
 * another's (how a template from a reel copies the reel's grade).
 */
import { DEFAULT_COLOR, type AssetScore, type ColorAdjust } from "./types";

/** All 0..1. */
export interface Tone {
  /** Mean brightness. */
  y: number;
  /** Brightness spread (contrast); missing when unknown. */
  sd?: number;
  /** Mean saturation. */
  sat: number;
  r: number;
  g: number;
  b: number;
  /** The darkest level (lifted blacks make it higher); missing when unknown. */
  low?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The tone of a small RGB picture. */
export function toneOfRgb(rgb: ArrayLike<number>): Tone {
  const n = Math.floor(rgb.length / 3);
  const lum = new Float32Array(n);
  let sy = 0;
  let sy2 = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3] / 255;
    const g = rgb[i * 3 + 1] / 255;
    const b = rgb[i * 3 + 2] / 255;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = y;
    sy += y;
    sy2 += y * y;
    sr += r;
    sg += g;
    sb += b;
    const mx = Math.max(r, g, b);
    ss += mx > 0 ? (mx - Math.min(r, g, b)) / mx : 0;
  }
  const y = sy / Math.max(1, n);
  lum.sort();
  return {
    y: r3(y),
    sd: r3(Math.sqrt(Math.max(0, sy2 / Math.max(1, n) - y * y))),
    sat: r3(ss / Math.max(1, n)),
    r: r3(sr / Math.max(1, n)),
    g: r3(sg / Math.max(1, n)),
    b: r3(sb / Math.max(1, n)),
    low: r3(lum[Math.floor(n * 0.03)] ?? 0),
  };
}

/** A photo's or video's tone; photos added before tones were measured get what their score tells. */
export function toneOfScore(s: AssetScore): Tone {
  if (s.tone) return s.tone;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(s.dominant);
  const [r, g, b] = m ? [1, 2, 3].map((i) => parseInt(m[i], 16) / 255) : [s.brightness, s.brightness, s.brightness];
  return { y: s.brightness, sat: s.colorfulness * 0.8, r, g, b };
}

/** The average tone of several pictures (null for none). */
export function averageTone(list: Tone[]): Tone | null {
  if (!list.length) return null;
  const m = (k: keyof Tone) => r3(list.reduce((s, t) => s + (t[k] ?? 0), 0) / list.length);
  const all = (k: keyof Tone) => list.every((t) => t[k] != null);
  return { y: m("y"), sat: m("sat"), r: m("r"), g: m("g"), b: m("b"), ...(all("sd") ? { sd: m("sd") } : {}), ...(all("low") ? { low: m("low") } : {}) };
}

/** The compositor's soft-light blend, one channel. */
const softLight = (base: number, over: number) => (over <= 0.5 ? base - (1 - 2 * over) * base * (1 - base) : base + (2 * over - 1) * ((base <= 0.25 ? ((16 * base - 12) * base + 4) * base : Math.sqrt(base)) - base));

/** What an adjustment does to one colour, in the compositor's order (see looks.ts and compositor.ts). */
export function onColour(rgb: [number, number, number], brightness: number, contrast: number, saturation: number, temperature: number): number[] {
  const unit = (v: number) => clamp(v, 0, 1);
  let p: number[] = rgb.map((v) => unit((unit(v * (1 + brightness)) - 0.5) * (1 + contrast) + 0.5));
  const l = 0.213 * p[0] + 0.715 * p[1] + 0.072 * p[2];
  p = p.map((v) => unit(l + (v - l) * (1 + saturation)));
  if (Math.abs(temperature) > 0.01) {
    const over = temperature > 0 ? [1, 154 / 255, 60 / 255] : [60 / 255, 140 / 255, 1];
    const a = Math.min(0.6, Math.abs(temperature) * 0.55);
    p = p.map((v, i) => v * (1 - a) + softLight(v, over[i]) * a);
  }
  return p;
}

/**
 * The adjustment that makes a picture of tone `from` look like tone `to`, in the order the
 * compositor applies them: brightness, contrast, saturation, warmth, lifted blacks. Capped, so a
 * very different picture is moved towards the reel's colour without being wrecked.
 */
export function toneMatch(from: Tone, to: Tone): ColorAdjust {
  const dead = (v: number, min = 0.03) => (Math.abs(v) < min ? 0 : r3(v));
  // Lifted blacks only when clearly lifted: the darkest level also depends on what is in the picture.
  const fade = to.low != null && to.low - (from.low ?? 0.02) > 0.05 ? clamp((to.low * 255) / 55, 0, 0.5) : 0;
  const contrast = from.sd && to.sd ? clamp(to.sd / Math.max(0.02, from.sd) - 1, -0.3, 0.3) : 0;
  const saturation = clamp(to.sat / Math.max(0.03, from.sat) - 1, -0.7, 0.6);
  // Brightness and warmth are found together: the warm/cool overlay changes both, so try them on
  // the average colour and keep the pair that lands closest to the reel's.
  let brightness = 0;
  let temperature = 0;
  let best = Infinity;
  for (let b = -35; b <= 35; b++)
    for (let t = -35; t <= 35; t++) {
      const out = onColour([from.r, from.g, from.b], b / 100, contrast, saturation, t / 50);
      // Ties (and near ties) go to the smaller change.
      const d = (out[0] - to.r) ** 2 + (out[1] - to.g) ** 2 + (out[2] - to.b) ** 2 + 0.00002 * ((b / 35) ** 2 + (t / 35) ** 2);
      if (d < best) {
        best = d;
        brightness = b / 100;
        temperature = t / 50;
      }
    }
  return { ...DEFAULT_COLOR, brightness: dead(brightness), contrast: dead(contrast), saturation: dead(saturation), temperature: dead(temperature, 0.06), fade: dead(fade) };
}
