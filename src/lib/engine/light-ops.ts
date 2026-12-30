/**
 * Adding light layers to a project (pure: returns new clips, the editor commits them as one
 * undo step).
 */
import { DEFAULT_TEXT } from "./compositor";
import { ATMOS_KINDS, placeLight, subjectPoint, type LightPreset, type LookPreset } from "./lights";
import { makeClip, TRACK_IDS } from "./project";
import type { Asset, Clip, LightSpec, Project } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ENDING = "Ending";

/** End of the reel: the last photo/video on the main row. */
export function reelEnd(clips: Clip[]): number {
  return clips.filter((c) => c.trackId === TRACK_IDS.main || c.fx?.kind === "beatSteps").reduce((m, c) => Math.max(m, c.start + c.duration), 0);
}

/**
 * Where a new light goes: over the selected photos/videos, else over the one at the playhead,
 * else 3 s from the playhead.
 */
export function lightSpan(project: Pick<Project, "clips">, time: number, selection: string[]): { start: number; end: number } {
  const sel = project.clips.filter((c) => selection.includes(c.id) && c.type === "media");
  if (sel.length) return { start: r3(Math.min(...sel.map((c) => c.start))), end: r3(Math.max(...sel.map((c) => c.start + c.duration))) };
  const under = project.clips.find((c) => c.trackId === TRACK_IDS.main && time >= c.start && time < c.start + c.duration);
  if (under) return { start: r3(under.start), end: r3(under.start + under.duration) };
  const end = reelEnd(project.clips);
  const start = r3(Math.max(0, end > 0 ? Math.min(time, end - 0.5) : time));
  return { start, end: r3(end > start ? Math.min(end, start + 3) : start + 3) };
}

/** "Blue neon + Smoke" (but "Golden smoke", not "Golden smoke + Smoke"). */
function joinLabel(light: string, atmos: string): string {
  if (!light) return atmos;
  if (!atmos || light.toLowerCase().includes(atmos.toLowerCase())) return light;
  return `${light} + ${atmos}`;
}

const same = (c: Clip, s: { start: number; end: number }) => Math.abs(c.start - s.start) < 0.02 && Math.abs(c.start + c.duration - s.end) < 0.02;

/**
 * Put a light (or atmosphere) over a span. Tapping another light on the same span switches it
 * (keeping the smoke/fog there); atmosphere is added to the light already there. Returns the
 * new clip list and the id of the layer.
 */
export function addLightLayer(project: Pick<Project, "clips" | "settings">, assets: Record<string, Asset | undefined>, preset: LightPreset, span: { start: number; end: number }): { clips: Clip[]; id: string } {
  const atmosOnly = preset.light.kind === "none";
  const mid = (span.start + span.end) / 2;
  const light: LightSpec = atmosOnly ? preset.light : placeLight(preset.light, subjectPoint(project, assets, mid));
  const here = project.clips.find((c) => c.trackId === TRACK_IDS.light && c.fx?.kind === "light" && !c.locked && c.label !== ENDING && same(c, span));
  if (here?.fx?.light) {
    const old = here.fx.light;
    const next: LightSpec = atmosOnly ? { ...old, atmos: preset.light.atmos } : { ...light, atmos: light.atmos ?? old.atmos ?? null };
    const lightName = atmosOnly ? (old.kind === "none" ? "" : (here.label ?? "").split(" + ")[0]) : preset.label;
    const atmosName = next.atmos && next.atmos.kind !== "none" ? ATMOS_KINDS[next.atmos.kind].label : "";
    const label = joinLabel(lightName, atmosName) || preset.label;
    const updated: Clip = { ...here, label, fx: { ...here.fx, light: next, intensity: atmosOnly ? here.fx.intensity : (preset.intensity ?? 1), off: false } };
    return { clips: project.clips.map((c) => (c.id === here.id ? updated : c)), id: here.id };
  }
  const clip = makeClip({
    trackId: TRACK_IDS.light,
    type: "fx",
    start: span.start,
    duration: r3(Math.max(0.2, span.end - span.start)),
    fadeIn: 0.3,
    fadeOut: 0.3,
    fx: { kind: "light", intensity: preset.intensity ?? 1, opacity: 1, light },
    label: joinLabel(light.kind === "none" ? "" : preset.label, light.atmos && light.atmos.kind !== "none" ? ATMOS_KINDS[light.atmos.kind].label : "") || preset.label,
  });
  return { clips: [...project.clips, clip], id: clip.id };
}

/** A reference look: a light over the span, or (Text ending) a black card + text at the end. */
export function addLookLayer(project: Pick<Project, "clips" | "settings">, assets: Record<string, Asset | undefined>, look: LookPreset, span: { start: number; end: number }): { clips: Clip[]; id: string } {
  if (!look.ending) return addLightLayer(project, assets, { id: look.id, label: look.label, group: "cinematic", light: look.light, intensity: look.intensity }, span);
  const end = reelEnd(project.clips) || span.end;
  const start = r3(Math.max(0, end - look.ending.seconds));
  // Only one ending: replace an earlier one.
  const clips = project.clips.filter((c) => !(c.label === ENDING && !c.locked));
  const card = makeClip({ trackId: TRACK_IDS.light, type: "fx", start, duration: r3(end - start), fadeIn: 0.4, fadeOut: 0, fx: { kind: "light", intensity: look.intensity, opacity: 1, light: look.light }, label: ENDING });
  const text = makeClip({
    trackId: TRACK_IDS.text,
    type: "text",
    start: r3(start + 0.3),
    duration: r3(Math.max(0.5, end - start - 0.3)),
    text: { ...DEFAULT_TEXT, ...look.ending.text },
    label: ENDING,
  });
  return { clips: [...clips, card, text], id: text.id };
}
