/**
 * The choices of a "Beat Steps" look, and the little picture of each. The flat ones are drawn on the phone;
 * the 3D ones are ready pictures in public/steps, so opening the choices doesn't build 70 scenes.
 * After changing how something looks: `node scripts/steps-tiles.mjs`.
 */
import { GLOW_LOOKS, newSteps, STEP_LOOKS } from "@/lib/engine/beat-steps";
import { BALL_COLORS } from "@/lib/engine/beat-steps-ball";
import { newFloor, newHidden, newPair, newPlace } from "@/lib/engine/beat-steps-story";
import { nameGrid } from "@/lib/engine/beat-steps-shapes";
import type { BeatStepsLook, StepsBall, StepsCamera, StepsEnding, StepsHitFx, StepsKind, StepsMood, StepsRail, StepsWall } from "@/lib/engine/types";

export interface Shot {
  look: Partial<BeatStepsLook>;
  /** Seconds into the sample song. */
  at: number;
  /** The square cut out of the picture: its width (1 = all) and where its middle is. */
  zoom: number;
  y: number;
  x?: number;
  /** The song goes silent, so a rail can be seen. */
  quiet?: boolean;
}

export const SAMPLE = 12;
/** Stands for the user's photo in the little pictures (drawn by steps-tiles.ts). */
export const SAMPLE_PHOTO = "sample-photo";
export const SAMPLE_FACES = ["sample-face-1", "sample-face-2"] as const;
export const SAMPLE_ROOM = "sample-room";
export const HIT = 0.6 * 9;

export interface Choice<T extends string> {
  id: T;
  name: string;
  /** Only in 3D. */
  solid?: boolean;
}

export const BALLS: Choice<StepsBall>[] = [
  { id: "chrome", name: "Chrome", solid: true },
  { id: "gold", name: "Gold", solid: true },
  { id: "rainbow", name: "Rainbow", solid: true },
  { id: "bubble", name: "Soap bubble", solid: true },
  { id: "pearl", name: "Pearl", solid: true },
  { id: "swirl", name: "Swirl glass" },
  { id: "lightning", name: "Lightning" },
  { id: "fire", name: "Fire" },
  { id: "ice", name: "Ice" },
  { id: "disco", name: "Gold disco" },
  { id: "photo", name: "Photo or logo" },
];
export const KINDS: Choice<StepsKind>[] = [
  { id: "chrome", name: "Chrome", solid: true },
  { id: "rainbow", name: "Rainbow metal", solid: true },
  { id: "band", name: "Whole band", solid: true },
  { id: "glass", name: "Glass" },
  { id: "piano", name: "Piano keys" },
  { id: "drum", name: "Drums", solid: true },
  { id: "guitar", name: "Guitars", solid: true },
  { id: "bars", name: "Xylophone", solid: true },
  { id: "wood", name: "Wood", solid: true },
  { id: "neon", name: "Neon" },
  { id: "disc", name: "Light circles" },
  { id: "laser", name: "Laser lines" },
  { id: "crystal", name: "Crystals" },
];
export const HITS: Choice<StepsHitFx>[] = [
  { id: "light", name: "Light on the wall" },
  { id: "sparks", name: "Sparks" },
  { id: "notes", name: "Music notes" },
  { id: "waves", name: "Light waves" },
  { id: "break", name: "Step breaks" },
  { id: "lightning", name: "Lightning" },
  { id: "powder", name: "Colour powder" },
];
/** `color`, `bright`: set with the wall, flat and in 3D. */
export const WALLS: (Choice<StepsWall> & { color?: string; color3?: string; bright?: number; bright3: number })[] = [
  { id: "plain", name: "Plain wall", color: "#8088cc", color3: "#8c8fa6", bright3: 0.58 },
  { id: "brick", name: "Brick", color: "#8f93b0", color3: "#c8744c", bright3: 0.6 },
  { id: "curtain", name: "Stage curtain", solid: true, color3: "#c01420", bright3: 0.52 },
  { id: "grid", name: "Neon grid", solid: true, color3: "#a03cff", bright3: 0.5 },
  { id: "hearts", name: "Hearts", solid: true, color3: "#3fce7a", bright3: 0.72 },
  { id: "wood", name: "Wood", solid: true, color3: "#b98a5a", bright3: 0.55 },
  { id: "color", name: "Coloured wall", color: "#3a2a8a", color3: "#ff5b6e", bright: 0.5, bright3: 0.68 },
  { id: "sky", name: "Night sky", color: "#3a3f9a", color3: "#3a3f9a", bright3: 0.42 },
  { id: "video", name: "My video, faint", bright3: 0.35 },
];
export const RAILS: Choice<StepsRail>[] = [
  { id: "ladder", name: "Ladder rail", solid: true },
  { id: "pipe", name: "Glowing pipe", solid: true },
];
export const CAMERAS: Choice<StepsCamera>[] = [
  { id: "tilt", name: "Tilted", solid: true },
  { id: "front", name: "Straight", solid: true },
  { id: "swing", name: "Swinging", solid: true },
  { id: "close", name: "Close", solid: true },
];
export const MOODS: Choice<StepsMood>[] = [
  { id: "none", name: "Nothing" },
  { id: "snow", name: "Snow" },
  { id: "petals", name: "Petals" },
  { id: "dust", name: "Gold dust" },
  { id: "confetti", name: "Confetti" },
  { id: "rain", name: "Rain" },
  { id: "bubbles", name: "Bubbles" },
];
export const ENDS: Choice<StepsEnding>[] = [
  { id: "heart", name: "Heart" },
  { id: "name", name: "Name" },
  { id: "logo", name: "My logo" },
  { id: "note", name: "Music note" },
  { id: "star", name: "Star" },
  { id: "none", name: "No shape" },
];

/** What makes people watch to the end (StepsIdeas.tsx). */
export const IDEAS: Choice<"pair" | "place" | "hidden" | "floor" | "almost">[] = [
  { id: "pair", name: "Two balls" },
  { id: "place", name: "My own place" },
  { id: "hidden", name: "Hidden picture" },
  { id: "floor", name: "Endless tower" },
  { id: "almost", name: "Almost falls" },
];

/** The picture of a choice. `logo`: the user's own, when there is one (flat only). */
export function shotOf(style: "3d" | "glow", id: string, logo?: string[] | null): Shot {
  const [group, what] = [id.slice(0, id.indexOf("-")), id.slice(id.indexOf("-") + 1)];
  const solid = style === "3d";
  const base: Partial<BeatStepsLook> = { ...newSteps().look, ...(!solid && GLOW_LOOKS[0].look), ...(!solid && { ball: "swirl", ballColors: BALL_COLORS.swirl, step: "glass", wallColor: "#8088cc" }), style, words: false, loop: false };
  const make = (look: Partial<BeatStepsLook>, at: number, zoom: number, y: number, x?: number, quiet?: boolean): Shot => ({ look: { ...base, ...look }, at, zoom, y, ...(x != null && { x }), ...(quiet && { quiet }) });
  switch (group) {
    case "look":
      return make((solid ? STEP_LOOKS : GLOW_LOOKS).find((l) => l.id === what)!.look, HIT + (solid ? 0.33 : 0.1), solid ? 1 : 0.94, solid ? 0.4 : 0.38);
    case "ball": {
      const look: Partial<BeatStepsLook> = { ball: what as StepsBall, ballColors: BALL_COLORS[what as StepsBall], hits: [] };
      return solid ? make({ ...look, trail: 0, ballSize: 1.5, ballGlow: 0.6, camera: "front" }, HIT + 0.3, 0.46, 0.22, 0.68) : make(look, HIT + 0.17, 0.42, 0.265, 0.56);
    }
    case "step":
      return make({ step: what as StepsKind, hits: ["light"], words: what === "glass" && !solid, ...(solid && (what === "neon" || what === "laser" || what === "disc") && { bright: 0.35 }), ...(solid && { trail: 0.4, ballGlow: 0.5, ...(what !== "band" && { camera: "close" }) }) }, HIT + (solid ? 0.42 : 0.12), solid ? 0.94 : 0.94, solid ? 0.47 : 0.4, solid ? 1 : undefined);
    case "hit":
      return make({ hits: [what as StepsHitFx], ...(solid && { bright: 0.4 }) }, HIT + ({ light: 0.05, lightning: 0.06, powder: 0.3, notes: 0.32 }[what] ?? 0.16), 0.94, 0.36);
    case "wall": {
      const w = WALLS.find((x) => x.id === what)!;
      return make({ wall: what === "video" ? "plain" : w.id, hits: ["light"], ...(solid ? { wallColor: w.color3 ?? "#50546c", bright: w.bright3 } : { ...(w.color && { wallColor: w.color }), ...(w.id === "color" && { bright: 0.6 }) }) }, HIT + 0.08, 1, 0.38);
    }
    case "idea": {
      const more = { ...(solid && { camera: "front" as const, bright: 0.42 }), hits: ["light", "sparks"] as StepsHitFx[] };
      if (what === "hidden") return make({ ...more, hidden: { ...newHidden(SAMPLE_PHOTO, 0.75), y: 0.42 } }, 8.5, 1, 0.42);
      if (what === "pair") return make({ ...more, hits: ["light"], ball: "photo", photo: SAMPLE_FACES[0], ballColors: ["#bfe2ff", "#4fb4ff", "#ffffff"], ballSize: 1.1, wall: "color", wallColor: "#5b1a4a", ballGlow: 0.5, burst: false, pair: { ...newPair(), photo: SAMPLE_FACES[1] } }, SAMPLE - 0.35, 1, 0.47);
      if (what === "place") return make({ ...more, colors: ["#ffb14a", "#ffd34a"], ball: "chrome", ballColors: ["#ffffff", "#ffb14a", "#ffffff"], ballSize: 1.3, bright: 0.5, place: { ...newPlace(SAMPLE_ROOM, 0.5625), spots: [{ x: 0.3, y: 0.42 }, { x: 0.74, y: 0.33 }] } }, HIT + 0.08, 1, 0.4);
      if (what === "floor") return make({ ...more, floor: { ...newFloor(), n: 2 } }, 0.22, 1, 0.3);
      return make({ ...more, hits: [], almost: true }, 5.74, 0.8, 0.42);
    }
    case "rail":
      return make({ rail: what as StepsRail, hits: [], bright: 0.5 }, 5.2, 1, 0.42, undefined, true);
    case "camera":
      return make({ camera: what as StepsCamera }, what === "swing" ? 3.05 : HIT + 0.14, 1, 0.42);
    case "mood":
      return make({ mood: what as StepsMood, hits: [], ...(solid && { bright: 0.34, trail: 0.3 }) }, HIT + 0.3, 0.8, 0.42);
    default:
      return make(
        { ending: what === "logo" ? (logo ? "logo" : "note") : (what as StepsEnding), name: "LOVE", nameGrid: nameGrid("LOVE"), ...(what === "logo" && logo && { logoGrid: logo }), ...(solid && { bright: 0.45, camera: "front" }) },
        what === "none" ? HIT + 0.17 : SAMPLE - 0.35,
        1,
        what === "none" ? 0.36 : 0.53,
      );
  }
}

/** Every 3D choice that needs a ready picture. */
export const TILES: string[] = [
  ...STEP_LOOKS.map((l) => `look-${l.id}`),
  ...BALLS.map((b) => `ball-${b.id}`),
  ...KINDS.map((b) => `step-${b.id}`),
  ...HITS.map((b) => `hit-${b.id}`),
  ...WALLS.map((b) => `wall-${b.id}`),
  ...RAILS.map((b) => `rail-${b.id}`),
  ...CAMERAS.map((b) => `camera-${b.id}`),
  ...MOODS.map((b) => `mood-${b.id}`),
  ...ENDS.map((b) => `end-${b.id}`),
  ...IDEAS.map((b) => `idea-${b.id}`),
];
