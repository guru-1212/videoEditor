/**
 * Settings that can be put on one clip or on many at once: which clips take the same settings,
 * changing one value of a clip that may be moving, and copying everything from one clip to others.
 * Pure, like timeline-ops.ts.
 */
import { interpolate, scaleKeyframes, upsertKeyframe, withSpeedOf } from "./keyframes";
import { buildMotionKeyframes } from "./motion";
import { uid } from "./project";
import type { AnimProp, Clip, KeyframeMap } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Clips of the same family have the same settings, so they can be edited together. */
export type ClipFamily = "media" | "text" | "fx" | "blur" | "light" | "grade" | "sound" | "steps" | "water" | "glow";

export function familyOf(c: Pick<Clip, "type" | "fx">): ClipFamily {
  if (c.type === "media" || c.type === "text") return c.type;
  if (c.type === "audio") return "sound";
  const k = c.fx?.kind;
  return k === "light" ? "light" : k === "adjust" ? "grade" : k === "blur" ? "blur" : k === "beatSteps" ? "steps" : k === "water" ? "water" : k === "beatGlow" ? "glow" : "fx";
}

const base = (c: Pick<Clip, "transform" | "speed">, p: AnimProp) => (p === "speed" ? c.speed : c.transform[p]);

/** The value a slider shows for the whole clip: where a move starts, or how visible it gets at most. */
export function restValue(c: Pick<Clip, "transform" | "speed" | "keyframes">, p: AnimProp): number {
  const keys = c.keyframes[p];
  if (!keys?.length) return base(c, p);
  return p === "opacity" ? Math.max(...keys.map((k) => k.v)) : interpolate(keys, 0, base(c, p));
}

/**
 * Set one value of a clip. Without a move on it, the value simply changes. With a move, `at` (a
 * time inside the clip) puts a keyframe there; null changes the whole move, so it keeps its shape.
 * A motion preset stays a preset unless its own keyframes were changed.
 */
export function setProp(c: Clip, p: AnimProp, v: number, at: number | null = null): Clip {
  const keys = c.keyframes[p];
  if (!keys?.length) return p === "speed" ? { ...c, speed: r3(v) } : { ...c, transform: { ...c.transform, [p]: r3(v) } };
  if (at != null) {
    const near = keys.find((k) => Math.abs(k.t - at) < 0.02);
    return { ...c, motion: null, keyframes: upsertKeyframe(c.keyframes, p, { t: near?.t ?? at, v: r3(v), easing: near?.easing ?? "easeInOut" }) };
  }
  const now = restValue(c, p);
  // Sizes, speed and visibility grow in proportion; places and angles move along.
  const byRatio = (p === "scaleX" || p === "scaleY" || p === "speed" || p === "opacity") && now > 0.01;
  const change = (x: number) => (byRatio ? (x * v) / now : x + v - now);
  const least = p === "speed" ? 0.05 : p === "blur" || p === "opacity" ? 0 : -Infinity;
  const next: KeyframeMap = { ...c.keyframes, [p]: keys.map((k) => ({ ...k, v: Math.max(least, Math.round(change(k.v) * 1e5) / 1e5) })) };
  return { ...c, motion: p === "speed" ? c.motion : null, keyframes: next };
}

/**
 * Everything that can be copied from one clip to another of the same family: look, colours,
 * effects, motion, place and size, cut-out, transition, sound… The clip keeps its own picture,
 * words, length and speed. `beats` are the beats inside `to`, for motion that follows them.
 */
export function pasteSettings(from: Clip, to: Clip, beats: number[] = [], sound = true): Clip {
  if (from.id === to.id || familyOf(from) !== familyOf(to)) return to;
  const f = structuredClone(from);
  switch (familyOf(to)) {
    case "sound":
      return { ...to, volume: f.volume, fadeIn: Math.min(f.fadeIn, to.duration / 2), fadeOut: Math.min(f.fadeOut, to.duration / 2) };
    case "text":
      return { ...to, text: { ...f.text!, content: to.text!.content }, transform: to.follow || f.follow ? to.transform : f.transform };
    case "media": {
      const next: Clip = {
        ...to,
        look: f.look,
        color: f.color,
        effects: f.effects.map((e) => ({ ...e, id: uid("fx") })),
        fit: f.fit,
        transform: f.transform,
        cutout: f.cutout,
        chroma: f.chroma,
        stabilize: f.stabilize,
        smoothSlow: f.smoothSlow,
        transitionIn: f.transitionIn,
        volume: sound ? f.volume : to.volume,
        motion: f.motion,
      };
      const moves = f.motion ? buildMotionKeyframes(f.motion, { duration: to.duration, beats, seed: to.id }) : scaleKeyframes(f.keyframes, to.duration / Math.max(0.01, f.duration));
      next.keyframes = withSpeedOf(moves, to.keyframes);
      return next;
    }
    case "steps":
      // The look; the landings belong to the song.
      return f.fx?.steps && to.fx?.steps ? { ...to, assetId: f.assetId, fx: { ...f.fx, steps: { ...f.fx.steps, song: to.fx.steps.song } } } : to;
    case "water":
      return f.fx?.water && to.fx?.water ? { ...to, fx: { ...f.fx, water: { ...f.fx.water, song: to.fx.water.song } } } : to;
    case "glow":
      return f.fx?.glow && to.fx?.glow ? { ...to, fx: { ...f.fx, glow: { ...f.fx.glow, song: to.fx.glow.song, whole: to.fx.glow.whole } } } : to;
    default:
      return { ...to, fx: f.fx, fadeIn: Math.min(f.fadeIn, to.duration / 2), fadeOut: Math.min(f.fadeOut, to.duration / 2), ...(familyOf(to) === "light" ? { label: f.label } : {}) };
  }
}
