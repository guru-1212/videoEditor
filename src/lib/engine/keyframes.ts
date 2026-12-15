import { ease } from "./easing";
import type { AnimProp, Clip, Keyframe, KeyframeMap, Transform } from "./types";
import { DEFAULT_TRANSFORM } from "./types";

/** Interpolate a keyframe list at local time t. Returns `base` when there are no keyframes. */
export function interpolate(kfs: Keyframe[] | undefined, t: number, base: number): number {
  if (!kfs || kfs.length === 0) return base;
  if (kfs.length === 1) return kfs[0].v;
  if (t <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return last.v;
  // Binary search for the segment containing t.
  let lo = 0;
  let hi = kfs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo];
  const b = kfs[hi];
  const span = b.t - a.t;
  if (span <= 1e-9) return b.v;
  const p = ease(a.easing, (t - a.t) / span, a.bezier);
  return a.v + (b.v - a.v) * p;
}

export function baseValue(clip: Pick<Clip, "transform" | "speed">, prop: AnimProp): number {
  if (prop === "speed") return clip.speed;
  return clip.transform[prop] ?? DEFAULT_TRANSFORM[prop];
}

export function valueAt(
  clip: Pick<Clip, "transform" | "speed" | "keyframes">,
  prop: AnimProp,
  localTime: number,
): number {
  return interpolate(clip.keyframes[prop], localTime, baseValue(clip, prop));
}

/** Full transform of a clip at a local time (seconds from clip start; may be <0 or >duration). */
export function transformAt(clip: Pick<Clip, "transform" | "speed" | "keyframes" | "crop">, localTime: number): Transform {
  const kf = clip.keyframes;
  const tr = clip.transform;
  const crop = clip.crop;
  const z = crop?.zoom ?? 1;
  return {
    x: interpolate(kf.x, localTime, tr.x) + (crop?.x ?? 0),
    y: interpolate(kf.y, localTime, tr.y) + (crop?.y ?? 0),
    scaleX: interpolate(kf.scaleX, localTime, tr.scaleX) * z,
    scaleY: interpolate(kf.scaleY, localTime, tr.scaleY) * z,
    rotation: interpolate(kf.rotation, localTime, tr.rotation),
    rotateY: interpolate(kf.rotateY, localTime, tr.rotateY),
    opacity: interpolate(kf.opacity, localTime, tr.opacity),
    blur: interpolate(kf.blur, localTime, tr.blur),
  };
}

const speedCache = new WeakMap<Keyframe[], { step: number; cum: Float64Array }>();
const SPEED_STEP = 1 / 240;

/**
 * Source-media time for a clip at a local time, honouring speed keyframes (speed ramps).
 * With speed keyframes the elapsed source time is the integral of speed over local time.
 */
export function sourceTimeAt(
  clip: Pick<Clip, "sourceIn" | "speed" | "keyframes" | "duration">,
  localTime: number,
): number {
  const kfs = clip.keyframes.speed;
  if (!kfs || kfs.length === 0) return clip.sourceIn + localTime * clip.speed;
  const lt = Math.max(0, localTime);
  let cache = speedCache.get(kfs);
  const needed = Math.ceil((Math.max(clip.duration, lt) + 1) / SPEED_STEP) + 2;
  if (!cache || cache.cum.length < needed) {
    const cum = new Float64Array(needed);
    let acc = 0;
    for (let i = 1; i < needed; i++) {
      const tMid = (i - 0.5) * SPEED_STEP;
      acc += Math.max(0.05, interpolate(kfs, tMid, clip.speed)) * SPEED_STEP;
      cum[i] = acc;
    }
    cache = { step: SPEED_STEP, cum };
    speedCache.set(kfs, cache);
  }
  const idx = lt / cache.step;
  const i0 = Math.floor(idx);
  const frac = idx - i0;
  const a = cache.cum[Math.min(i0, cache.cum.length - 1)];
  const b = cache.cum[Math.min(i0 + 1, cache.cum.length - 1)];
  const before = localTime < 0 ? localTime * clip.speed : 0;
  return clip.sourceIn + a + (b - a) * frac + before;
}

/** Source seconds consumed by the whole clip. */
export function sourceSpan(clip: Pick<Clip, "sourceIn" | "speed" | "keyframes" | "duration">): number {
  return sourceTimeAt(clip, clip.duration) - clip.sourceIn;
}

let kfCounter = 0;
export function kfId(): string {
  kfCounter = (kfCounter + 1) % 1e9;
  return `kf_${Date.now().toString(36)}_${kfCounter.toString(36)}`;
}

/** Insert or replace (within 1 ms) a keyframe, keeping the list sorted. */
export function upsertKeyframe(map: KeyframeMap, prop: AnimProp, kf: Omit<Keyframe, "id"> & { id?: string }): KeyframeMap {
  const list = (map[prop] ?? []).filter((k) => Math.abs(k.t - kf.t) > 0.001);
  list.push({ id: kf.id ?? kfId(), t: kf.t, v: kf.v, easing: kf.easing, bezier: kf.bezier });
  list.sort((a, b) => a.t - b.t);
  return { ...map, [prop]: list };
}

export function removeKeyframe(map: KeyframeMap, prop: AnimProp, id: string): KeyframeMap {
  const list = (map[prop] ?? []).filter((k) => k.id !== id);
  const next = { ...map };
  if (list.length) next[prop] = list;
  else delete next[prop];
  return next;
}

/** Scale all keyframe times (used when a clip's duration changes via speed or resize). */
export function scaleKeyframes(map: KeyframeMap, factor: number): KeyframeMap {
  const next: KeyframeMap = {};
  for (const [prop, list] of Object.entries(map) as [AnimProp, Keyframe[]][]) {
    next[prop] = list.map((k) => ({ ...k, t: k.t * factor }));
  }
  return next;
}

/**
 * `map` with the speed keyframes of `from` (times stretched by `factor`). Motion presets never set
 * speed, so rebuilding a zoom or pan must carry the clip's slow motion over.
 */
export function withSpeedOf(map: KeyframeMap, from: KeyframeMap, factor = 1): KeyframeMap {
  const next: KeyframeMap = { ...map };
  delete next.speed;
  if (from.speed?.length) next.speed = from.speed.map((k) => ({ ...k, t: Math.round(k.t * factor * 1000) / 1000 }));
  return next;
}

/** Keep keyframes in [from, to) shifted by -from (used when splitting clips). */
export function sliceKeyframes(map: KeyframeMap, from: number, to: number, clip: Clip): KeyframeMap {
  const next: KeyframeMap = {};
  for (const [prop, list] of Object.entries(map) as [AnimProp, Keyframe[]][]) {
    if (!list.length) continue;
    const startV = interpolate(list, from, baseValue(clip, prop));
    const endV = interpolate(list, to, baseValue(clip, prop));
    const inside = list.filter((k) => k.t > from + 1e-4 && k.t < to - 1e-4).map((k) => ({ ...k, t: k.t - from }));
    const easingAtFrom = [...list].reverse().find((k) => k.t <= from)?.easing ?? list[0].easing;
    next[prop] = [
      { id: kfId(), t: 0, v: startV, easing: easingAtFrom },
      ...inside,
      { id: kfId(), t: to - from, v: endV, easing: "linear" },
    ];
  }
  return next;
}

/** All keyframe times of a clip (for timeline diamonds). */
export function keyframeTimes(map: KeyframeMap): number[] {
  const s = new Set<number>();
  for (const list of Object.values(map)) for (const k of list ?? []) s.add(Math.round(k.t * 1000) / 1000);
  return [...s].sort((a, b) => a - b);
}
