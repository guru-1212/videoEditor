import { kfId } from "./keyframes";
import { Rng } from "./random";
import type { AnimProp, EasingName, Keyframe, KeyframeMap, MotionPreset, MotionSpec } from "./types";

export interface MotionInfo {
  label: string;
  description: string;
  energy: "low" | "mid" | "high";
  /** Suitable for video clips (video already moves, so we keep it subtle). */
  video: boolean;
  /** Typical direction for continuity with directional transitions. */
  direction?: "left" | "right" | "up" | "down";
}

export const MOTIONS: Record<MotionPreset, MotionInfo> = {
  none: { label: "None", description: "Static frame", energy: "low", video: true },
  zoomIn: { label: "Zoom in", description: "Smooth push in toward the subject", energy: "mid", video: true },
  zoomOut: { label: "Zoom out", description: "Starts close, pulls back to reveal", energy: "mid", video: true },
  rotateCW: { label: "Rotate clockwise", description: "Gentle clockwise rotation", energy: "mid", video: false },
  rotateCCW: { label: "Rotate anticlockwise", description: "Gentle anticlockwise rotation", energy: "mid", video: false },
  driftH: { label: "Horizontal movement", description: "Slow sideways float", energy: "low", video: true },
  driftV: { label: "Vertical movement", description: "Slow vertical float", energy: "low", video: true },
  panLeft: { label: "Pan left", description: "Camera pans to the left", energy: "mid", video: false, direction: "left" },
  panRight: { label: "Pan right", description: "Camera pans to the right", energy: "mid", video: false, direction: "right" },
  panUp: { label: "Pan up", description: "Camera tilts upward", energy: "mid", video: false, direction: "up" },
  panDown: { label: "Pan down", description: "Camera tilts downward", energy: "mid", video: false, direction: "down" },
  centerZoom: { label: "Center zoom", description: "Quick punch into the centre, then hold", energy: "high", video: true },
  dynamicScale: { label: "Dynamic scaling", description: "Scale breathes with the beat", energy: "high", video: true },
  shake: { label: "Shake", description: "Handheld camera energy", energy: "high", video: true },
  bounce: { label: "Bounce", description: "Drops in and bounces into place", energy: "high", video: false },
  tilt: { label: "Tilt", description: "Dutch-angle tilt across the shot", energy: "mid", video: false },
  perspective: { label: "Perspective", description: "Slow 3D-style perspective swing", energy: "mid", video: false },
  rotate3D: { label: "3D rotation", description: "Card swings in on its vertical axis", energy: "high", video: false },
  parallax: { label: "Parallax", description: "Layered diagonal drift with depth", energy: "low", video: false },
  elasticPop: { label: "Elastic pop", description: "Pops in with elastic overshoot", energy: "high", video: false },
  springIn: { label: "Spring in", description: "Springs in from the side", energy: "high", video: false },
  kenBurns: { label: "Ken Burns", description: "Cinematic slow zoom and pan to the focal point", energy: "low", video: true },
  beatPulse: { label: "Beat pulse", description: "Zoom pulse on every beat", energy: "high", video: true },
  squeeze: { label: "Squeeze", description: "Squashes on each beat and springs back", energy: "high", video: true },
  stretch: { label: "Stretch", description: "Slowly stretches taller, like a dolly zoom", energy: "low", video: true },
  copied: { label: "Copied move", description: "The reference reel's own camera move for this shot", energy: "mid", video: true },
};

/** Presets to pick from (a copied move only comes from a reference reel). */
export const MOTION_PRESETS = (Object.keys(MOTIONS) as MotionPreset[]).filter((m) => m !== "copied");

interface MotionContext {
  duration: number;
  /** Beat times inside the clip, relative to clip start. */
  beats?: number[];
  seed?: string;
}

type Builder = (spec: MotionSpec, ctx: MotionContext) => KeyframeMap;

function kf(t: number, v: number, easing: EasingName = "linear"): Keyframe {
  return { id: kfId(), t: round(t), v: round(v), easing };
}
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Same keyframes for scaleX and scaleY. */
function uniformScale(list: Keyframe[]): KeyframeMap {
  return { scaleX: list, scaleY: list.map((k) => ({ ...k, id: kfId() })) };
}

function focusOffset(spec: MotionSpec, scale: number): { x: number; y: number } {
  const fx = spec.focusX ?? 0.5;
  const fy = spec.focusY ?? 0.5;
  const max = (scale - 1) / 2;
  const clamp = (v: number) => Math.max(-max, Math.min(max, v));
  return { x: clamp((0.5 - fx) * (scale - 1)), y: clamp((0.5 - fy) * (scale - 1)) };
}

function pan(dx: number, dy: number): Builder {
  return (spec, { duration }) => {
    const a = spec.intensity;
    const d = 0.06 * a;
    const s = 1 + 2 * d + 0.04;
    const e = spec.easing ?? "easeInOut";
    return {
      ...uniformScale([kf(0, s, "linear"), kf(duration, s)]),
      ...(dx !== 0 ? { x: [kf(0, d * dx, e), kf(duration, -d * dx)] } : {}),
      ...(dy !== 0 ? { y: [kf(0, d * dy, e), kf(duration, -d * dy)] } : {}),
    };
  };
}

const builders: Record<MotionPreset, Builder> = {
  none: () => ({}),

  zoomIn: (spec, { duration }) => {
    const end = 1 + 0.2 * spec.intensity;
    const off = focusOffset(spec, end);
    const e = spec.easing ?? "easeOut";
    return {
      ...uniformScale([kf(0, 1, e), kf(duration, end)]),
      x: [kf(0, 0, e), kf(duration, off.x)],
      y: [kf(0, 0, e), kf(duration, off.y)],
    };
  },

  zoomOut: (spec, { duration }) => {
    const start = 1 + 0.22 * spec.intensity;
    const off = focusOffset(spec, start);
    const e = spec.easing ?? "easeOut";
    return {
      ...uniformScale([kf(0, start, e), kf(duration, 1)]),
      x: [kf(0, off.x, e), kf(duration, 0)],
      y: [kf(0, off.y, e), kf(duration, 0)],
    };
  },

  rotateCW: (spec, { duration }) => {
    const e = spec.easing ?? "easeInOut";
    return {
      rotation: [kf(0, -2 * spec.intensity, e), kf(duration, 4 * spec.intensity)],
      ...uniformScale([kf(0, 1.04, e), kf(duration, 1.1)]),
    };
  },

  rotateCCW: (spec, { duration }) => {
    const e = spec.easing ?? "easeInOut";
    return {
      rotation: [kf(0, 2 * spec.intensity, e), kf(duration, -4 * spec.intensity)],
      ...uniformScale([kf(0, 1.04, e), kf(duration, 1.1)]),
    };
  },

  driftH: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "drift").sign();
    const d = 0.035 * spec.intensity;
    return {
      x: [kf(0, -d * dir, "linear"), kf(duration, d * dir)],
      ...uniformScale([kf(0, 1 + 2 * d + 0.03, "linear"), kf(duration, 1 + 2 * d + 0.03)]),
    };
  },

  driftV: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "driftv").sign();
    const d = 0.03 * spec.intensity;
    return {
      y: [kf(0, -d * dir, "linear"), kf(duration, d * dir)],
      ...uniformScale([kf(0, 1 + 2 * d + 0.03, "linear"), kf(duration, 1 + 2 * d + 0.03)]),
    };
  },

  // "Pan left" = camera moves left = content moves right.
  panLeft: pan(-1, 0),
  panRight: pan(1, 0),
  panUp: pan(0, -1),
  panDown: pan(0, 1),

  centerZoom: (spec, { duration }) => {
    const peak = 1 + 0.16 * spec.intensity;
    const hit = Math.min(0.35, duration * 0.4);
    return uniformScale([kf(0, 1, "backOut"), kf(hit, peak, "linear"), kf(duration, peak + 0.04 * spec.intensity)]);
  },

  dynamicScale: (spec, { duration, beats }) => {
    const pts = beats && beats.length >= 2 ? beats : evenly(duration, Math.max(2, Math.round(duration / 0.5)));
    const list: Keyframe[] = [kf(0, 1.03, "easeInOut")];
    pts.forEach((t, i) => {
      if (t <= 0.01 || t >= duration - 0.01) return;
      list.push(kf(t, i % 2 ? 1.03 + 0.05 * spec.intensity : 1.12 * (1 + 0.02 * spec.intensity), "easeInOut"));
    });
    list.push(kf(duration, 1.05));
    return uniformScale(list);
  },

  shake: (spec, { duration, seed }) => {
    const rng = new Rng(seed ?? "shake");
    const step = 1 / 12;
    const xs: Keyframe[] = [];
    const ys: Keyframe[] = [];
    const rs: Keyframe[] = [];
    const a = spec.intensity;
    for (let t = 0; t <= duration + 1e-6; t += step) {
      xs.push(kf(t, rng.range(-0.012, 0.012) * a, "easeInOut"));
      ys.push(kf(t, rng.range(-0.012, 0.012) * a, "easeInOut"));
      rs.push(kf(t, rng.range(-0.8, 0.8) * a, "easeInOut"));
    }
    return { x: xs, y: ys, rotation: rs, ...uniformScale([kf(0, 1.08, "linear"), kf(duration, 1.08)]) };
  },

  bounce: (spec, { duration }) => {
    const land = Math.min(0.7, duration * 0.6);
    return {
      y: [kf(0, -0.08 * spec.intensity, "bounce"), kf(land, 0, "linear"), kf(duration, 0)],
      ...uniformScale([kf(0, 1.12, "bounce"), kf(land, 1.04, "linear"), kf(duration, 1.06)]),
    };
  },

  tilt: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "tilt").sign();
    return {
      rotation: [kf(0, -3 * spec.intensity * dir, "easeInOut"), kf(duration, 3 * spec.intensity * dir)],
      ...uniformScale([kf(0, 1.06, "linear"), kf(duration, 1.1)]),
    };
  },

  perspective: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "persp").sign();
    return {
      rotateY: [kf(0, -14 * spec.intensity * dir, "easeInOut"), kf(duration, 10 * spec.intensity * dir)],
      ...uniformScale([kf(0, 1.06, "linear"), kf(duration, 1.12)]),
    };
  },

  rotate3D: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "r3d").sign();
    const settle = Math.min(0.6, duration * 0.5);
    return {
      rotateY: [kf(0, 55 * spec.intensity * dir, "backOut"), kf(settle, 0, "linear"), kf(duration, -4 * dir)],
      ...uniformScale([kf(0, 0.92, "easeOut"), kf(settle, 1.04, "linear"), kf(duration, 1.08)]),
    };
  },

  parallax: (spec, { duration, seed }) => {
    const rng = new Rng(seed ?? "parallax");
    const dx = 0.035 * spec.intensity * rng.sign();
    const dy = 0.02 * spec.intensity * rng.sign();
    return {
      x: [kf(0, -dx, "easeInOut"), kf(duration, dx)],
      y: [kf(0, -dy, "easeInOut"), kf(duration, dy)],
      ...uniformScale([kf(0, 1.12, "easeInOut"), kf(duration, 1.18)]),
    };
  },

  elasticPop: (spec, { duration }) => {
    const settle = Math.min(0.8, duration * 0.6);
    return uniformScale([kf(0, 1 - 0.25 * spec.intensity, "elastic"), kf(settle, 1.03, "linear"), kf(duration, 1.06)]);
  },

  springIn: (spec, { duration, seed }) => {
    const dir = new Rng(seed ?? "spring").sign();
    const settle = Math.min(0.7, duration * 0.6);
    return {
      x: [kf(0, 0.18 * spec.intensity * dir, "spring"), kf(settle, 0, "linear"), kf(duration, 0)],
      ...uniformScale([kf(0, 1.06, "linear"), kf(duration, 1.06)]),
    };
  },

  kenBurns: (spec, { duration }) => {
    const start = 1.04;
    const end = 1.04 + 0.16 * spec.intensity;
    const off = focusOffset(spec, end);
    return {
      ...uniformScale([kf(0, start, "easeInOut"), kf(duration, end)]),
      x: [kf(0, -off.x * 0.4, "easeInOut"), kf(duration, off.x)],
      y: [kf(0, -off.y * 0.4, "easeInOut"), kf(duration, off.y)],
    };
  },

  copied: (spec, { duration }) => buildCopied(spec, duration),

  // Squash and stretch on the beats: wider and shorter on the hit, springing back. Never below
  // 1.03, so no edge shows.
  squeeze: (spec, { duration, beats }) => {
    const base = 1.08;
    const a = Math.min(1.6, spec.intensity);
    const pts = (beats && beats.length ? beats : evenly(duration, Math.max(1, Math.round(duration / 0.5)))).filter((t) => t >= 0 && t < duration - 0.05);
    const sx: Keyframe[] = [kf(0, base, "linear")];
    const sy: Keyframe[] = [kf(0, base, "linear")];
    pts.forEach((t, i) => {
      const next = pts[i + 1] ?? duration;
      const back = Math.min(t + Math.max(0.12, (next - t) * 0.7), duration);
      if (t > 0.01) {
        sx.push(kf(t - 0.005, base, "linear"));
        sy.push(kf(t - 0.005, base, "linear"));
      }
      sx.push(kf(t, base + 0.07 * a, "elastic"));
      sy.push(kf(t, Math.max(1.03, base - 0.04 * a), "elastic"));
      sx.push(kf(back, base, "linear"));
      sy.push(kf(back, base, "linear"));
    });
    if (sx[sx.length - 1].t < duration) {
      sx.push(kf(duration, base));
      sy.push(kf(duration, base));
    }
    return { scaleX: dedupe(sx), scaleY: dedupe(sy) };
  },

  stretch: (spec, { duration }) => {
    const a = Math.min(1.6, spec.intensity);
    const e = spec.easing ?? "easeInOut";
    return {
      scaleX: [kf(0, 1.06, e), kf(duration, 1.06 + 0.02 * a)],
      scaleY: [kf(0, 1.06, e), kf(duration, 1.06 + 0.1 * a)],
    };
  },

  beatPulse: (spec, { duration, beats }) => {
    const base = 1.04;
    const peak = base + 0.09 * spec.intensity;
    const pts = (beats && beats.length ? beats : evenly(duration, Math.max(1, Math.round(duration / 0.5)))).filter(
      (t) => t >= 0 && t < duration - 0.05,
    );
    const list: Keyframe[] = [];
    if (!pts.length || pts[0] > 0.01) list.push(kf(0, base, "linear"));
    pts.forEach((t, i) => {
      const next = pts[i + 1] ?? duration;
      const decay = Math.max(0.06, (next - t) * 0.6);
      if (t > 0.01) list.push(kf(t - 0.005, base, "linear"));
      list.push(kf(t, peak, "easeOut"));
      list.push(kf(Math.min(t + decay, duration), base, "linear"));
    });
    if (list[list.length - 1].t < duration) list.push(kf(duration, base));
    return uniformScale(dedupe(list));
  },
};

/**
 * A reference reel's measured move (MotionSpec.path) on the user's picture: the same zoom, shift and
 * turn with the same easing, scaled by the intensity, leaning towards the picture's subject, and
 * zoomed in just enough that no empty edge ever shows (turns are covered by the renderer).
 */
function buildCopied(spec: MotionSpec, duration: number): KeyframeMap {
  const keys = spec.path?.keys;
  if (!keys || keys.length < 2) return {};
  const k = spec.intensity;
  // Kept as measured up to 70% of the limit, then eased towards it (huge shifts would need a huge zoom).
  const soft = (v: number, m: number) => {
    const knee = m * 0.7;
    const a = Math.abs(v);
    return a <= knee ? v : Math.sign(v) * (knee + (m - knee) * Math.tanh((a - knee) / (m - knee)));
  };
  const pts = keys.map((q) => ({
    t: Math.min(1, Math.max(0, q.p)) * duration,
    s: Math.exp(Math.log(Math.max(0.2, q.s)) * k),
    x: soft(q.x * k, 0.18),
    y: soft(q.y * k, 0.18),
    r: soft(q.r * k, 15),
    e: q.e,
  }));
  // Room for the shifts (and a little for easings that overshoot).
  const margin = pts.some((p) => p.e === "backOut" || p.e === "elastic" || p.e === "spring") ? 0.03 : 0.012;
  let base = 1;
  for (const p of pts) base = Math.max(base, (1 + 2 * Math.max(Math.abs(p.x), Math.abs(p.y)) + margin) / p.s);
  const fx = 0.5 - (spec.focusX ?? 0.5);
  const fy = 0.5 - (spec.focusY ?? 0.5);
  const out = pts.map((p) => {
    const S = p.s * base;
    const room = Math.max(0, (S - 1 - margin) / 2);
    const lim = (v: number) => Math.max(-room, Math.min(room, v));
    return { ...p, s: S, x: lim(p.x + fx * (S - 1) * 0.8), y: lim(p.y + fy * (S - 1) * 0.8) };
  });
  const map: KeyframeMap = uniformScale(out.map((p) => kf(p.t, p.s, p.e)));
  if (out.some((p) => Math.abs(p.x) > 1e-4)) map.x = out.map((p) => kf(p.t, p.x, p.e));
  if (out.some((p) => Math.abs(p.y) > 1e-4)) map.y = out.map((p) => kf(p.t, p.y, p.e));
  // Tiny turns are measuring noise, not a move.
  if (out.some((p) => Math.abs(p.r) > 0.4)) map.rotation = out.map((p) => kf(p.t, p.r, p.e));
  return map;
}

function evenly(duration: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (duration * (i + 1)) / (n + 1));
}

function dedupe(list: Keyframe[]): Keyframe[] {
  const out: Keyframe[] = [];
  for (const k of list.sort((a, b) => a.t - b.t)) {
    if (out.length && Math.abs(out[out.length - 1].t - k.t) < 0.002) out[out.length - 1] = k;
    else out.push(k);
  }
  return out;
}

/** Build the keyframes for a motion preset. */
export function buildMotionKeyframes(spec: MotionSpec, ctx: MotionContext): KeyframeMap {
  const duration = Math.max(0.05, ctx.duration);
  const builder = builders[spec.preset] ?? builders.none;
  const map = builder({ ...spec, intensity: Math.max(0, spec.intensity) }, { ...ctx, duration });
  // Drop empty lists.
  for (const k of Object.keys(map) as AnimProp[]) if (!map[k]?.length) delete map[k];
  return map;
}

/** Props a motion preset drives (so applying a new preset replaces only those). */
export const MOTION_PROPS: AnimProp[] = ["x", "y", "scaleX", "scaleY", "rotation", "rotateY"];
