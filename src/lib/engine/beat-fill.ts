/**
 * "Fill missing beats": put an effect on every beat of the reel that has none on the Beat FX row.
 * "match" follows the music: a growing shake + zoom over build-ups (drum rolls, rises), a flash
 * or zoom punch on strong beats, a small zoom pulse on soft ones.
 */
import { findBuildUps, type BuildUp } from "./buildups";
import { makeClip, TRACK_IDS } from "./project";
import { timelineBeats, timelineEnd } from "./timeline-ops";
import type { Clip, FxKind, Project } from "./types";

export type FillKind = "match" | "flash" | "zoomPunch" | "shake" | "rgbSplit" | "blurPulse" | "strobe";

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Timeline time = song time + offset (the music clip's position). */
function songOffset(project: Project): number {
  const music = project.clips.find((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  return music ? music.start - music.sourceIn : -(project.generation?.songStart ?? 0);
}

/** Build-ups on the timeline (timeline time). */
export function projectBuildUps(project: Project): BuildUp[] {
  const off = songOffset(project);
  return findBuildUps(project.analysis)
    .map((b) => ({ ...b, start: r3(b.start + off), end: r3(b.end + off) }))
    .filter((b) => b.end > 0);
}

/** How long a hit of each kind lasts, from the time to the next beat. */
function hitLength(kind: FxKind, period: number): number {
  switch (kind) {
    case "flash":
      return clamp(period * 0.45, 0.12, 0.3);
    case "zoomPunch":
      return clamp(period * 0.6, 0.15, 0.45);
    case "shake":
      return clamp(period * 0.7, 0.2, 0.5);
    case "rgbSplit":
      return clamp(period * 0.4, 0.12, 0.3);
    case "blurPulse":
      return clamp(period * 0.5, 0.15, 0.4);
    case "strobe":
      return clamp(period, 0.3, 0.8);
    default:
      return 0.3;
  }
}

export function fillMissingBeats(project: Project, kind: FillKind = "match"): Clip[] {
  const a = project.analysis;
  const reelEnd = timelineEnd(project.clips.filter((c) => c.trackId === TRACK_IDS.main));
  if (!a || reelEnd <= 0) return [];
  const beats = timelineBeats(project).filter((b) => b.t >= 0.05 && b.t < reelEnd - 0.1);
  if (!beats.length) return [];
  const off = songOffset(project);
  const vals = a.energy.values;
  const sorted = [...vals].sort((x, y) => x - y);
  const lo = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const hi = Math.max(sorted[Math.floor(sorted.length * 0.95)] ?? 1, lo + 0.05);
  const energy = (t: number) => clamp(((vals[clamp(Math.round((t - off) / a.energy.hop), 0, vals.length - 1)] ?? 0.5) - lo) / (hi - lo), 0, 1);

  const taken = project.clips.filter((c) => c.trackId === TRACK_IDS.fx).map((c) => [c.start, c.start + c.duration] as [number, number]);
  const out: Clip[] = [];
  const covered = (t: number) => taken.some(([s, e]) => t >= s - 0.05 && t < e);
  const overlaps = (s: number, e: number) => taken.some(([x, y]) => s < y - 1e-3 && e > x + 1e-3);
  const add = (clip: Clip) => {
    out.push(clip);
    taken.push([clip.start, clip.start + clip.duration]);
  };

  // Build-ups first, so the beats inside them are covered by the growing shake.
  if (kind === "match") {
    const mode = project.style.buildUps && project.style.buildUps !== "auto" && project.style.buildUps !== "off" ? project.style.buildUps : "both";
    for (const b of projectBuildUps(project)) {
      const s = Math.max(0, b.start);
      const e = Math.min(b.end, reelEnd);
      if (e - s < 0.5 || overlaps(s, e)) continue;
      add(makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: r3(s), duration: r3(e - s), fx: { kind: "buildUp", build: mode, intensity: r3(0.7 + b.strength * 0.5) }, label: "Build-up" }));
    }
  }

  let strongCount = 0;
  beats.forEach((b, i) => {
    if (covered(b.t)) return;
    const next = beats[i + 1]?.t ?? b.t + 0.5;
    const period = Math.max(0.15, next - b.t);
    const strong = b.downbeat || b.strength >= 0.7;
    const e = energy(b.t);
    let k: FxKind;
    let intensity: number;
    let label: string | undefined;
    if (kind !== "match") {
      k = kind;
      intensity = strong ? 1 : 0.7;
    } else if (strong && e >= 0.5) {
      k = strongCount++ % 2 === 0 ? "zoomPunch" : "flash";
      intensity = r3(0.75 + e * 0.35);
    } else if (strong) {
      k = "zoomPunch";
      intensity = 0.6;
    } else {
      k = "zoomPunch";
      intensity = r3(0.3 + e * 0.15);
      label = "pulse";
    }
    // Shorter when another effect (e.g. a build-up) starts soon after.
    const room = Math.min(...taken.filter(([x]) => x > b.t + 1e-3).map(([x]) => x - b.t), Infinity);
    const d = r3(Math.min(hitLength(k, period), period - 0.02, room - 0.01));
    if (d < 0.08 || overlaps(b.t, b.t + d)) return;
    add(makeClip({ trackId: TRACK_IDS.fx, type: "fx", start: r3(b.t), duration: d, fx: { kind: k, intensity, color: "#ffffff" }, label: label ?? k }));
  });
  return out;
}
