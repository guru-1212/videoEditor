/**
 * Speed edits for video clips: slow motion, speed ramps ("velocity" edits: fast, then slow
 * motion on the hit, then fast again), a freeze on the hit, and a speed pulse on every beat.
 * They are ordinary "speed" keyframes, so they stay editable in Edit › Transform.
 */
import { kfId, sourceSpan } from "./keyframes";
import type { Clip, EasingName, Keyframe } from "./types";

export type SpeedEdit = "none" | "slowmo" | "ramp" | "rampUp" | "dropSlow" | "freeze" | "pulse" | "beatSwap";

export const SPEED_EDITS: Record<SpeedEdit, { label: string; description: string }> = {
  none: { label: "Normal speed", description: "No speed changes" },
  slowmo: { label: "Slow motion", description: "Half speed for the whole clip" },
  ramp: { label: "Fast → slow-mo → fast", description: "Rushes in, slows right down on the beat, speeds up again" },
  rampUp: { label: "Speed up", description: "Starts slow and builds to fast (good for build-ups)" },
  dropSlow: { label: "Slow-mo on the hit", description: "Normal, then slow motion from the beat on" },
  freeze: { label: "Freeze on the hit", description: "Stops for a moment on the beat, then plays on" },
  pulse: { label: "Speed pulse", description: "A burst of speed on every beat" },
  beatSwap: { label: "Fast, slow on beats", description: "Fast for one beat, slow motion for the next, and so on" },
};

export const SPEED_EDIT_IDS = Object.keys(SPEED_EDITS) as SpeedEdit[];

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const k = (t: number, v: number, easing: EasingName = "easeInOut"): Keyframe => ({ id: kfId(), t: r3(t), v: r3(v), easing });

/**
 * Speed keyframes for a clip of `duration` seconds. `hit` is the moment it is built around (a
 * beat inside the clip, seconds from its start; default: the first beat or a third in);
 * `beats` are the clip's beats (for the pulse).
 */
export function speedKeyframes(edit: SpeedEdit, duration: number, opts: { hit?: number; beats?: number[] } = {}): Keyframe[] {
  const d = Math.max(0.2, duration);
  const beats = (opts.beats ?? []).filter((b) => b > 0.05 && b < d - 0.05);
  const hit = Math.min(d * 0.8, Math.max(0.15, opts.hit ?? beats[0] ?? d / 3));
  switch (edit) {
    case "none":
      return [];
    case "slowmo":
      return [k(0, 0.5, "linear"), k(d, 0.5)];
    case "ramp":
      // Fast into the hit, slow motion just after it, ramping back up by the end.
      return [k(0, 2.2, "easeIn"), k(Math.max(0.05, hit - 0.08), 1.8, "sharp"), k(hit, 0.3, "linear"), k(Math.min(d - 0.05, hit + Math.max(0.3, (d - hit) * 0.55)), 0.35, "easeIn"), k(d, 1.8)];
    case "rampUp":
      return [k(0, 0.45, "easeIn"), k(d, 2.4)];
    case "dropSlow":
      return [k(0, 1, "linear"), k(Math.max(0.05, hit - 0.02), 1, "sharp"), k(hit, 0.3, "linear"), k(d, 0.4)];
    case "freeze": {
      const hold = Math.min(0.7, Math.max(0.25, (d - hit) * 0.5));
      return [k(0, 1, "linear"), k(Math.max(0.05, hit - 0.01), 1, "hold"), k(hit, 0.05, "hold"), k(Math.min(d - 0.02, hit + hold), 1, "linear"), k(d, 1)];
    }
    case "beatSwap": {
      // Fast from one beat to the next, slow to the one after, and so on. Beats too close to
      // tell apart are counted together; without beats it changes every half second.
      const marks = beats.length ? beats : Array.from({ length: Math.floor(d / 0.5) }, (_, i) => (i + 1) * 0.5);
      const edges = [0];
      for (const b of marks) if (b - edges[edges.length - 1] >= 0.3 && d - b >= 0.2) edges.push(b);
      edges.push(d);
      const out: Keyframe[] = [];
      for (let i = 0; i + 1 < edges.length; i++) {
        const v = i % 2 ? 0.4 : 2;
        out.push(k(i ? edges[i] + 0.03 : 0, v, "linear"));
        out.push(k(i + 2 < edges.length ? edges[i + 1] - 0.03 : d, v, "sharp"));
      }
      return out;
    }
    case "pulse": {
      const pts = beats.length ? beats : Array.from({ length: Math.max(1, Math.floor(d / 0.5)) }, (_, i) => (i + 0.5) * 0.5).filter((t) => t < d - 0.05);
      const out: Keyframe[] = [k(0, 0.7, "linear")];
      for (const b of pts) {
        out.push(k(Math.max(0.01, b - 0.03), 0.7, "sharp"));
        out.push(k(b, 2.4, "easeOut"));
        out.push(k(Math.min(d - 0.01, b + 0.18), 0.7, "linear"));
      }
      out.push(k(d, 0.7));
      // Keep times increasing (close beats can overlap).
      return out.sort((a, b) => a.t - b.t).filter((x, i, a) => i === 0 || x.t - a[i - 1].t > 0.004);
    }
  }
}

/**
 * Put a speed edit on a video clip so it still fits in the video: when it would run past the
 * end, it starts earlier; when the whole video is too short, every speed is scaled down.
 */
export function applySpeedEdit(clip: Clip, edit: SpeedEdit, videoDuration: number | undefined, opts: { hit?: number; beats?: number[] } = {}): Clip {
  const next: Clip = { ...clip, keyframes: { ...clip.keyframes } };
  const list = speedKeyframes(edit, clip.duration, opts);
  const V = videoDuration ?? 0;
  if (!list.length) {
    // Back to the clip's own speed (which may need an earlier start after a slow-motion edit).
    delete next.keyframes.speed;
    delete next.speedEdit;
    if (V > 0) {
      const span = sourceSpan(next);
      if (next.sourceIn + span > V - 0.04) next.sourceIn = r3(Math.max(0, V - 0.04 - span));
    }
    return next;
  }
  next.keyframes.speed = list;
  next.speedEdit = edit;
  if (V > 0) {
    let span = sourceSpan(next);
    if (span > V - 0.05) {
      const f = Math.max(0.1, (V - 0.1) / span);
      next.keyframes.speed = list.map((q) => ({ ...q, v: r3(Math.max(0.05, q.v * f)) }));
      span = sourceSpan(next);
    }
    if (next.sourceIn + span > V - 0.04) next.sourceIn = r3(Math.max(0, V - 0.04 - span));
  }
  return next;
}

/** Below this speed, smooth slow motion blends frames. */
export const SMOOTH_BELOW = 0.95;

/** Is smooth slow motion on for this clip? Missing = on for one-tap speed edits, off for hand-made speeds. */
export function smoothOn(clip: Pick<Clip, "smoothSlow" | "speedEdit" | "keyframes">): boolean {
  return clip.smoothSlow ?? !!(clip.speedEdit && clip.keyframes.speed?.length);
}

/**
 * The two real video frames around a source time (as seek times in their middles) and how much
 * of the second one to show (0..1). Blending them gives the in-between frames slow motion lacks.
 */
export function framePair(srcT: number, fps: number | undefined, videoDuration?: number): { a: number; b: number; w: number } {
  const f = fps && fps > 1 ? fps : 30;
  const x = Math.max(0, srcT) * f;
  const i = Math.floor(x + 1e-6);
  const last = videoDuration && videoDuration > 0 ? Math.max(0, videoDuration - 0.04) : Number.POSITIVE_INFINITY;
  const a = Math.min(last, (i + 0.5) / f);
  const b = Math.min(last, (i + 1.5) / f);
  return { a, b, w: b - a < 1e-4 ? 0 : Math.round(Math.max(0, Math.min(1, x - i)) * 1000) / 1000 };
}

/** Which speed edit a clip has (by its keyframes), for the panel. */
export function speedEditOf(clip: Pick<Clip, "speedEdit" | "keyframes">): SpeedEdit | null {
  const tag = clip.keyframes.speed?.length ? clip.speedEdit : undefined;
  if (tag && tag in SPEED_EDITS) return tag as SpeedEdit;
  return clip.keyframes.speed?.length ? null : "none";
}
