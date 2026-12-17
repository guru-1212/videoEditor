/**
 * Feel: one choice that tunes the whole auto-edit (how strong the motion and beat effects
 * are, which moves it prefers, and whether it adds light effects and speed edits).
 * "auto" changes nothing: the style decides, as before.
 */
import { findStyle } from "./styles";
import type { Feel, MotionPreset, StyleSettings } from "./types";

export interface FeelInfo {
  label: string;
  description: string;
  /** Multiplies the Energy slider. */
  intensity: number;
  /** Extra weight per motion (1 = as styled). */
  motions: Partial<Record<MotionPreset, number>>;
  /** Light effects by default, and how much of the reel they may cover (0..1). */
  lights: boolean;
  lightCover: number;
  /** Speed edits on video clips by default. */
  speed: boolean;
}

const CALM: Partial<Record<MotionPreset, number>> = { shake: 0.2, beatPulse: 0.3, elasticPop: 0.4, springIn: 0.4, rotate3D: 0.3, bounce: 0.4, centerZoom: 0.5, dynamicScale: 0.5 };

export const FEELS: Record<Feel, FeelInfo> = {
  auto: { label: "As styled", description: "The style decides", intensity: 1, motions: {}, lights: false, lightCover: 0, speed: false },
  subtle: { label: "Subtle", description: "Gentle zooms and pans, few effects", intensity: 0.72, motions: { ...CALM, kenBurns: 1.6, driftH: 1.4, driftV: 1.4, zoomIn: 1.2 }, lights: false, lightCover: 0, speed: false },
  balanced: { label: "Balanced", description: "Mixed moves, effects on the big beats", intensity: 1, motions: { squeeze: 0.4 }, lights: false, lightCover: 0.3, speed: false },
  dynamic: { label: "Dynamic", description: "Punchy moves, squeezes, lights on build-ups and drops", intensity: 1.2, motions: { squeeze: 1, beatPulse: 1.3, centerZoom: 1.3, kenBurns: 0.6, driftH: 0.5, driftV: 0.5 }, lights: true, lightCover: 0.5, speed: true },
  cinematic: { label: "Cinematic", description: "Slow camera moves, moody light, smooth fades", intensity: 0.9, motions: { ...CALM, kenBurns: 1.8, zoomIn: 1.3, zoomOut: 1.3, panLeft: 1.3, panRight: 1.3, stretch: 1, perspective: 1.2 }, lights: true, lightCover: 0.75, speed: true },
  high: { label: "High energy", description: "Fast, hard hits, neon and pulses", intensity: 1.38, motions: { squeeze: 1.4, shake: 1.4, beatPulse: 1.6, centerZoom: 1.4, dynamicScale: 1.3, kenBurns: 0.4, driftH: 0.3, driftV: 0.3 }, lights: true, lightCover: 0.6, speed: true },
};

export const FEEL_IDS = Object.keys(FEELS) as Feel[];

export function feelOf(style: Pick<StyleSettings, "feel">): FeelInfo {
  return FEELS[style.feel ?? "auto"] ?? FEELS.auto;
}

/** Whether auto-edit adds light effects for these settings. */
export function lightsOn(style: Pick<StyleSettings, "feel" | "autoLights">): boolean {
  return style.autoLights ?? feelOf(style).lights;
}

/** Whether auto-edit adds speed edits (slow motion, ramps, freezes) to video clips. */
export function speedOn(style: Pick<StyleSettings, "feel" | "autoSpeed"> & Partial<Pick<StyleSettings, "presetId" | "custom">>): boolean {
  // A slow-motion template has its speed edits built in.
  const templated = !!style.presetId && style.presetId !== "auto" && !!findStyle(style.presetId, style.custom)?.recipe?.speed;
  return style.autoSpeed ?? (templated || feelOf(style).speed);
}
