/**
 * AI Reel Studio — core data model.
 *
 * Everything the editor, generator, preview and export worker share lives here.
 * A Project is plain JSON: it can be saved, diffed, versioned and re-rendered
 * deterministically.
 */
import type { MoveTag, PathKey } from "./camera-motion";
import type { FootageSubjects } from "./shot-look";
import type { StabData } from "./stabilize";
import type { StylePreset } from "./styles";

import type { Tone } from "./tone";

export const SCHEMA_VERSION = 1;

/* ------------------------------------------------------------------ */
/* Aspect ratios & formats                                             */
/* ------------------------------------------------------------------ */

export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";

export const ASPECT_RATIOS: Record<AspectRatio, { w: number; h: number; label: string }> = {
  "9:16": { w: 9, h: 16, label: "Vertical 9:16" },
  "16:9": { w: 16, h: 9, label: "Landscape 16:9" },
  "1:1": { w: 1, h: 1, label: "Square 1:1" },
  "4:5": { w: 4, h: 5, label: "Portrait 4:5" },
};

/** Output pixel size for a given aspect ratio and "short side" resolution (720/1080/1440). */
export function frameSize(aspect: AspectRatio, shortSide: number): { width: number; height: number } {
  const { w, h } = ASPECT_RATIOS[aspect];
  const even = (n: number) => Math.round(n / 2) * 2;
  if (w <= h) return { width: even(shortSide), height: even((shortSide * h) / w) };
  return { width: even((shortSide * w) / h), height: even(shortSide) };
}

/* ------------------------------------------------------------------ */
/* Easing & keyframes                                                  */
/* ------------------------------------------------------------------ */

export type EasingName =
  | "linear"
  | "easeIn"
  | "easeOut"
  | "easeInOut"
  | "sharp"
  | "backOut"
  | "backIn"
  | "elastic"
  | "bounce"
  | "spring"
  | "hold"
  | "custom";

export interface Keyframe {
  id: string;
  /** Seconds, relative to the clip start. */
  t: number;
  v: number;
  /** Easing used to travel from this keyframe to the next one. */
  easing: EasingName;
  /** Cubic-bezier control points when easing === "custom". */
  bezier?: [number, number, number, number];
}

/** Animatable clip properties. */
export type AnimProp =
  | "x" // horizontal offset, fraction of frame width (0 = centred)
  | "y" // vertical offset, fraction of frame height
  | "scaleX"
  | "scaleY"
  | "rotation" // degrees
  | "rotateY" // degrees, 3D-style card rotation
  | "opacity" // 0..1
  | "blur" // px at 1080p reference
  | "speed"; // playback speed multiplier (video)

export const ANIM_PROPS: AnimProp[] = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "rotateY",
  "opacity",
  "blur",
  "speed",
];

export type Transform = Record<Exclude<AnimProp, "speed">, number>;

export const DEFAULT_TRANSFORM: Transform = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  rotateY: 0,
  opacity: 1,
  blur: 0,
};

export type KeyframeMap = Partial<Record<AnimProp, Keyframe[]>>;

/* ------------------------------------------------------------------ */
/* Motion, transitions, effects, looks                                 */
/* ------------------------------------------------------------------ */

export type MotionPreset =
  | "none"
  | "zoomIn"
  | "zoomOut"
  | "rotateCW"
  | "rotateCCW"
  | "driftH"
  | "driftV"
  | "panLeft"
  | "panRight"
  | "panUp"
  | "panDown"
  | "centerZoom"
  | "dynamicScale"
  | "shake"
  | "bounce"
  | "tilt"
  | "perspective"
  | "rotate3D"
  | "parallax"
  | "elasticPop"
  | "springIn"
  | "kenBurns"
  | "beatPulse"
  | "squeeze"
  | "stretch"
  /** A reference reel's own camera move for this shot (MotionSpec.path). */
  | "copied";

export interface MotionSpec {
  preset: MotionPreset;
  /** 0..1.5 — scales the amount of movement. */
  intensity: number;
  easing?: EasingName;
  /** Optional focal point (0..1) the motion is aimed at. */
  focusX?: number;
  focusY?: number;
  /** preset "copied": the measured move (keys through the shot), how much it shook and how sure it is. */
  path?: { keys: PathKey[]; shake?: number; conf?: number; tags?: MoveTag[] };
}

export type TransitionType =
  | "cut"
  | "crossfade"
  | "fadeBlack"
  | "fadeWhite"
  | "zoomIn"
  | "zoomOut"
  | "zoomBlur"
  | "spin"
  | "swipeLeft"
  | "swipeRight"
  | "swipeUp"
  | "swipeDown"
  | "slideLeft"
  | "slideRight"
  | "pushLeft"
  | "pushRight"
  | "pushUp"
  | "pushDown"
  | "whipLeft"
  | "whipRight"
  | "flash"
  | "glitch"
  | "blur"
  | "directionalBlur"
  | "motion"
  | "rotate"
  | "flip3D"
  | "iris";

export interface TransitionSpec {
  type: TransitionType;
  /** Seconds. Centred on the cut: half before, half after. */
  duration: number;
  easing: EasingName;
  intensity?: number;
  /** "iris": where the circle opens (0..1 of the frame). It is then soft and slow, like a ring on water. */
  at?: { x: number; y: number };
}

export type LookId =
  | "none"
  | "tealOrange"
  | "warm"
  | "cool"
  | "vintage"
  | "bw"
  | "noir"
  | "vivid"
  | "matte"
  | "gold"
  | "rose"
  | "punch"
  | "film"
  // Gym: pro-camera HD looks with clarity (sharper muscle and skin detail).
  | "cleanHd"
  | "pump"
  | "gymGritty"
  | "beastMode"
  | "iron"
  | "monoMuscle";

export interface ColorAdjust {
  brightness: number; // -1..1
  contrast: number; // -1..1
  saturation: number; // -1..1
  hue: number; // degrees
  temperature: number; // -1 (cool) .. 1 (warm)
  vignette: number; // 0..1
  grain: number; // 0..1
  fade: number; // 0..1 (lifted blacks)
}

export const DEFAULT_COLOR: ColorAdjust = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
  vignette: 0,
  grain: 0,
  fade: 0,
};

/** Per-clip effects. */
export type ClipEffectType = "motionBlur" | "shake" | "rgbSplit" | "glow" | "pixelate";

export interface ClipEffect {
  id: string;
  type: ClipEffectType;
  enabled: boolean;
  /** 0..1 */
  amount: number;
}

/** Effects placed on the FX track (they affect everything below them). */
/** "blur": a steady blur for as long as the layer lasts (fades in/out with the clip's fadeIn/fadeOut). */
export type FxKind = "flash" | "zoomPunch" | "shake" | "rgbSplit" | "blurPulse" | "blur" | "adjust" | "letterbox" | "strobe" | "buildUp" | "light" | "impact" | "aiTalk" | "beatSteps" | "water" | "beatGlow";

/** What a light layer draws (see lights.ts). "none" = atmosphere only. */
export type LightKind =
  | "none"
  | "window"
  | "sun"
  | "wash"
  | "spot"
  | "rim"
  | "back"
  | "rgb"
  | "dark"
  | "contrast"
  | "silhouette"
  | "neon"
  | "border"
  | "pulse"
  | "leak"
  | "flare"
  | "solid";

export type LightBlend = "screen" | "lighter" | "soft-light" | "overlay" | "color-dodge" | "hard-light";

export type AtmosKind = "none" | "smoke" | "fog" | "haze" | "dust" | "particles";

/** Smoke, fog, dust…: drawn by code over the picture. */
export interface AtmosSpec {
  kind: AtmosKind;
  /** 0..1 */
  amount: number;
  /** 0..3, 0 = still. */
  speed: number;
  /** Direction it drifts, degrees (0 = right, -90 = up). */
  angle: number;
  /** 0.3..3: size of the puffs or particles. */
  scale: number;
  color: string;
}

/** A light on the Light row. Positions are fractions of the frame (0,0 = top left). */
export interface LightSpec {
  kind: LightKind;
  color: string;
  /** Second colour (RGB split, neon border, light leak). */
  color2: string;
  x: number;
  y: number;
  /** Direction of the light, degrees (0 = towards the right, 90 = down). */
  angle: number;
  /** 0.1..1.5: how big the light is. */
  size: number;
  blend: LightBlend;
  /** 0..1: how much darker the picture gets around the light (shadows). */
  dim: number;
  /** 0..3: animation speed, 0 = still. */
  speed: number;
  atmos?: AtmosSpec | null;
}

export interface FxSpec {
  kind: FxKind;
  intensity: number; // 0..1.5
  /** Turned off: kept on the timeline but not drawn. */
  off?: boolean;
  /** Light layers: 0..1 mix with the picture (fades come from the clip's fadeIn/fadeOut). */
  opacity?: number;
  light?: LightSpec;
  color?: string; // flash colour
  look?: LookId; // for "adjust"
  colorAdjust?: ColorAdjust; // for "adjust"
  /** Cinematic bars for "adjust" layers, 0..1. */
  letterbox?: number;
  /** "buildUp": what grows over the block (default both). */
  build?: "both" | "shake" | "zoom";
  /** "aiTalk": the ball that follows the voices (see ai-talk.ts). */
  talk?: AiTalkLook & { voices: AiTalkVoice[]; /** The picture the ball lies on: moved, zoomed or cropped, the ball goes along. */ picture?: string | null };
  /** "beatSteps": the ball that falls from step to step on the song's beats (see beat-steps.ts). */
  steps?: BeatStepsLook & { song: BeatStepsSong };
  /** "water": the drops that fall on the photo on the song's beats (see water.ts). */
  water?: WaterLook & { song: WaterSong };
  /** "beatGlow": the picture dark, with a light behind the person on the song's beats (see beat-glow.ts). */
  glow?: BeatGlowLook & { song: BeatGlowSong; /** Over the whole reel, also when the reel gets longer. */ whole?: boolean };
}

/* "Water drops" reels ------------------------------------------------ */

/** A place on the frame, 0..1. */
export interface WaterSpot {
  x: number;
  y: number;
}

export interface WaterLook {
  /** 0..1: how strongly the rings bend the photo and catch the light. */
  strength: number;
  /** 0.5..1.5, 1 = normal. */
  size: number;
  /** How far the photo floats: 0 = perfectly still, 1 = very slightly, up to 2.5. */
  float: number;
  /** The drop is seen falling just before it touches. */
  fall: boolean;
  /** One big, slow wave at the song's best moment. */
  wave: boolean;
  /** The end looks like the start, so the reel starts over without a jump. */
  loop: boolean;
  /** Where drops fall on a photo (by asset). Missing = the app chooses, away from where a face usually is. */
  spots: Record<string, WaterSpot[]>;
}

/** What the drops follow, in the song's own seconds. */
export type WaterSong = Pick<BeatStepsSong, "assetId" | "from" | "drop"> & { hits: (StepHit & { /** Between the beats. */ note?: boolean })[] };

export interface WaterSetup {
  on: StepsOn;
  /** How the next photo comes: inside the ring of a drop, or softly over the last one. */
  change: "ring" | "fade";
  look: WaterLook;
}

/* "Beat Glow" -------------------------------------------------------- */

/** The light behind the person. */
export type GlowLight = "ring" | "tubes" | "soft" | "beams" | "outline" | "hex" | "smoke";

export interface BeatGlowLook {
  /** On the kicks, and on the claps ("none": only the kicks' light). */
  light: GlowLight;
  clap: GlowLight | "none";
  color: string;
  clapColor: string;
  /** Everything takes this colour in the song's big moment. */
  dropColor: string;
  /** 0..1: how dark the picture is. */
  dark: number;
  /** 0..1.5: how strong the lights are. */
  power: number;
  /** 0.5..1.6, 1 = normal. */
  size: number;
  /** Moved away from the place behind the person, in frame widths and heights. */
  x: number;
  y: number;
  /** The video in black and white: only the light has colour. */
  mono: boolean;
  /** All lights at once in the song's big moment. */
  drop: boolean;
  /** Dark for a beat just before it. */
  pause: boolean;
  /** "Backlight" instead: one soft light behind the person, and black where it doesn't reach (see back-light.ts). */
  back?: BacklightLook;
}

/** What "Backlight" has besides colour (near the light), strength, size, place and the big moment of BeatGlowLook. */
export interface BacklightLook {
  /** The colour far from the light. */
  edge: string;
  /** The beats it follows. */
  on: "all" | "kick" | "strong";
  /** 0..1: how far a beat pushes the light outwards. */
  punch: number;
  /** 0..1: hard and short … slow and soft. */
  smooth: number;
  /** 0..1: how much light stays between the beats. */
  rest: number;
  /** Fully dark where the song is silent. */
  quiet: boolean;
  /** The light moves along with the person. */
  follow: boolean;
  /** The person is cut out of the room; off = the whole picture shows in the light. */
  cut: boolean;
  /** 0..1: how well the person is seen (0 = only their outline). */
  see: number;
  /** 0..1: the bright edge round hair and shoulders. */
  rim: number;
  /** 0..1: how much of the light's colour the person takes. */
  tint: number;
  /** 0..1: how much of the room (and of things in the hand) shows in the light. */
  room: number;
  /** 0..1: the person's shadow through the air. */
  rays: number;
  smoke: number;
  dust: number;
}

/** What the lights follow, in the song's own seconds. */
export interface BeatGlowSong {
  assetId: string;
  from: number;
  hits: { t: number; /** 0..1 */ p: number; /** A clap or hi-hat, not a kick. */ clap?: boolean }[];
  drop: { from: number; to: number } | null;
  /** How loud it is, 0..1, every LEVEL_HOP seconds from its start. Missing in layers made before. */
  level?: number[];
}

/* "Beat Steps" reels ------------------------------------------------- */

export type StepsBall = "swirl" | "lightning" | "fire" | "ice" | "disco" | "photo" | "chrome" | "gold" | "rainbow" | "bubble" | "pearl" | "gem" | "cricket";
/** "plate": long curved plates on two arms, hit like the tubes; "tile": small square tiles that the ball strikes from every side; "tube": long glowing tubes that stand out of the wall, the ball goes to and fro between them; "rainbow": metal that shines in all colours; "bars": a xylophone; "band": a different instrument every time. */
export type StepsKind = "glass" | "neon" | "piano" | "disc" | "laser" | "crystal" | "chrome" | "rainbow" | "wood" | "drum" | "guitar" | "bars" | "band" | "tube" | "plate" | "tile" | "toy";
/** What a hit does. "light": it lights up the wall. */
export type StepsHitFx = "light" | "sparks" | "waves" | "break" | "lightning" | "powder" | "notes";
/** What is behind the ball. "smooth": one colour and nothing else; "video": the reel's own video or photo, kept faint. */
export type StepsWall = "plain" | "brick" | "color" | "sky" | "video" | "curtain" | "grid" | "hearts" | "wood" | "smooth";
/** What the ball rolls on where nothing is played. */
export type StepsRail = "ladder" | "pipe" | "pins" | "curve";
/** "wide": close in front of the wall, so everything that stands out of it is seen deep; "deep": closer still, for the long plates; "high": from above, a little turned. */
export type StepsCamera = "front" | "tilt" | "swing" | "close" | "wide" | "deep" | "high";
/** "mine": only the user's own photos; "objects": real 3D things. */
export type StepsArtSet = "pets" | "love" | "music" | "space" | "objects" | "mine";
/** Little pictures on the wall, like stickers. */
export interface StepsArt {
  on: boolean;
  set: StepsArtSet;
  /** The user's own photos (assets); they hang between the ready ones. */
  photos: string[];
  /** Set "objects": which of them. Missing = a mixed few. */
  objects?: string[];
}
/** The letters of a name on the wall. */
export type StepsSignStyle = "trident" | "tridentgold" | "lava" | "frost" | "quest" | "castle" | "bulbs" | "diamonds" | "liquid" | "halo" | "crystal" | "retro" | "graffiti" | "bricks" | "music" | "metal" | "neon" | "balloon" | "blocks";
/** The user's own name in real 3D letters on the wall. */
export interface StepsSign {
  on: boolean;
  text: string;
  style: StepsSignStyle;
  /** Of the styles that come in several colours. Missing = the first one. */
  color?: string;
  /** 0.7..1.2, 1 = normal. */
  size: number;
  where: "start" | "end" | "both";
  /** Also in between, where the wall is free. */
  way: boolean;
}
/** What falls through the picture all the time. */
export type StepsMood = "none" | "snow" | "petals" | "dust" | "confetti" | "rain" | "bubbles";
/** What the steps turn into at the end. */
export type StepsEnding = "heart" | "name" | "logo" | "note" | "star" | "none";

/** A small black-and-white picture: one string per row, "#" = filled. */
export type StepsGrid = string[];

/** "updown": against tiles above, below and beside it (only with "tile", in 3D). */
export type StepsWay = "mix" | "zigzag" | "stairs" | "updown";

/** What the "tile" steps look like besides their own colours. */
export interface StepsTile {
  /** The colours they have until they are hit, in turn. */
  dark: string[];
  /** The light they throw on the wall. */
  shine: string;
  /** Arms, feet and the curved rail. */
  metal: string;
}

/** The figures that hit the ball, instead of steps (see beat-steps-figures.ts). */
export interface StepsToys {
  /** Which figure it is. One that isn't known (from a newer version) is drawn as the first one. */
  figure: string;
  /** What they play. Only "cricket" so far. */
  sport: string;
  /** The user's colours for each figure, by what of it has them: "#rrggbb" or "mixed"; `variant`: its hat. Missing = its own. */
  wear: Record<string, Record<string, string>>;
  /** What is on their shirts (not drawn yet). */
  number?: string;
}

/** How a "Beat Steps" reel looks. */
export interface BeatStepsLook {
  /** "3d": a real 3D scene with light and shadows. Missing = "glow", drawn flat (reels made before 1.0.64). */
  style?: "3d" | "glow";
  /** 3D only. Missing = "tilt". */
  camera?: StepsCamera;
  /** 3D only. Missing = "ladder". */
  rail?: StepsRail;
  mood?: StepsMood;
  /** 3D only: windows, lamps and the like on the wall. */
  decor?: boolean;
  /** 3D only: pictures on the wall. */
  art?: StepsArt | null;
  /** 3D only: a name on the wall. */
  sign?: StepsSign | null;
  /** Less glow also makes the ball's halo and the flash of the big moment smaller. Missing in reels made before 1.0.71: they stay as they were. */
  soft?: true;
  ball: StepsBall;
  /** Base, pattern, second pattern (photo ball: the ring is the second). */
  ballColors: [string, string, string];
  /** 0.6..1.5, 1 = normal. */
  ballSize: number;
  /** 0..1.5 */
  ballGlow: number;
  /** 0..1.5: how long the light behind the ball is. */
  trail: number;
  /** Photo ball: the picture (an asset). */
  photo: string | null;
  step: StepsKind;
  /** How the ball goes down: from side to side, on staircases, or both in turn. Missing = "mix". */
  way?: StepsWay;
  /** The user's own way, while "updown" takes its place. */
  wayWas?: StepsWay;
  /** The steps take these colours in turn. */
  colors: string[];
  /** Missing = made from `colors`. */
  tile?: StepsTile | null;
  /** Step "toy": the figures that hit the ball. Kept while other steps are there. Missing = the first ones, in their own colours. */
  toys?: StepsToys | null;
  /** 0..1.5: how strongly the steps light up. */
  glow: number;
  hits: StepsHitFx[];
  /** 0..1.5: how strong the hit effects are. */
  power: number;
  wall: StepsWall;
  wallColor: string;
  /** Colour of the wall after the drop (wall "color"). */
  dropColor: string;
  /** 0..1: how bright the wall (or the own video) is without any light on it. */
  bright: number;
  /** The song's big moment: the ball bursts and the wall fills with light. */
  burst: boolean;
  /** Show the song's words on the steps. */
  words: boolean;
  ending: StepsEnding;
  name: string;
  /** What the "name" ending spells when the built-in letters don't have it (Hindi…). */
  nameGrid?: StepsGrid | null;
  logoGrid?: StepsGrid | null;
  /** The last moment goes dark again, so the reel starts over without a visible cut. */
  loop: boolean;
  /** All landings this many seconds later (or earlier), for a song whose beats were found a little off. */
  shift?: number;
  /** All steps and rails stand there from the start. Missing in reels made before 1.0.74: theirs come out of the wall as the ball gets near. */
  there?: true;
  /** How large everything is in the video: 0.5..1.2. Missing = 1. */
  zoom?: number;
  /** A photo on the wall that the landings uncover piece by piece. */
  hidden?: StepsHidden | null;
  /** The reel is one floor of an endless tower. */
  floor?: StepsFloor | null;
  /** Just before the big moment the ball nearly falls off a step. */
  almost?: boolean;
  /** A second ball: both fall on their own side and meet at the big moment. */
  pair?: StepsPair | null;
  /** The ball bounces on real things in the user's own photo. */
  place?: StepsPlace | null;
}

export interface StepsPlace {
  on: boolean;
  photo: string | null;
  /** The photo's width / height. */
  ratio: number;
  /** What the ball lands on, in this order: 0..1 of the photo, where it touches. */
  spots: { x: number; y: number }[];
}

export interface StepsPair {
  on: boolean;
  /** The second ball's picture; null = the same kind of ball in its own colour. */
  photo: string | null;
  /** Colour of the second ball and its steps. (The first one has `ballColors`.) */
  color: string;
  /** Written under the heart at the end; empty = nothing. */
  text: string;
  /** The ball's colours before there were two; they come back when the second ball is taken off. */
  was?: BeatStepsLook["ballColors"];
}

export interface StepsHidden {
  on: boolean;
  photo: string | null;
  /** The photo's width / height. */
  ratio: number;
  /** What is shown last (a face), 0..1 of the photo. */
  x: number;
  y: number;
  /** Written under the whole picture at the end; empty = nothing. */
  text: string;
}

export interface StepsFloor {
  on: boolean;
  /** 1 = the first reel of the tower: it has no ceiling to fall through. */
  n: number;
  /** What stands before the number: "FLOOR", "LEVEL", "DAY"… */
  word: string;
  /** The next reel gets another ready look by itself. */
  fresh: boolean;
}

/** One landing of the ball. */
export interface StepHit {
  /** Seconds in the song. */
  t: number;
  /** 0..1: how strong the beat is. */
  p: number;
  /** On a deep bass hit. */
  bass?: boolean;
  /** What is sung here. */
  word?: string;
}

/** What the ball follows, in the song's own seconds: moving or trimming the song on the timeline keeps it right. */
export interface BeatStepsSong {
  assetId: string;
  /** The song's second at which the reel starts (used when the song isn't on the timeline any more). */
  from: number;
  hits: StepHit[];
  /** The song's big moment. */
  drop: number | null;
  /** How loud the song is, one letter per 0.1 s from second 0 (see encodeLevels). */
  level: string;
  /** "Heavy": where nothing is landed on for longer than this (seconds) the ball rolls on a rail. Missing = only in long pauses. */
  roll?: number;
}

/**
 * What the ball lands on. "auto" (shown as "Notes"): every beat and every clear sound between them; "all":
 * also the softest ones; "beats" (new reels start with it): only the beat; "half": every second beat; "strong": only the strong beats; "heavy": only
 * the sounds that are loud enough in the pitch the user chose, and between them it rolls.
 */
export type StepsOn = "auto" | "all" | "beats" | "half" | "strong" | "heavy";

/** Which sounds get a step in "heavy". */
export interface StepsHeavy {
  /** dB against the loudest sound of the song in this pitch (0 or less): from here on it is a landing. */
  line: number;
  /** The pitch that is listened to, in Hz. */
  low: number;
  high: number;
}

/** The setup of a "Beat Steps" reel. */
export interface BeatStepsSetup {
  look: BeatStepsLook;
  on: StepsOn;
  /** Made since new reels start with "beats". Before that they started with "auto", so an "auto" without this was not chosen. */
  mainBeats?: boolean;
  /** What the user set for "heavy". It is kept while another choice is on. */
  heavy?: StepsHeavy;
  /** Words at the top of the reel; empty = none. */
  title: string;
  /** The ready look it started from (only to show which one is chosen). */
  preset: string | null;
}

/** Which AI talks: "a" is the one on the left, "b" the one on the right. */
export type AiSide = "a" | "b";

/** How an "AI Talk" reel looks. Positions are fractions of the frame (0,0 = top left). */
export interface AiTalkLook {
  colorA: string;
  colorB: string;
  colorBall: string;
  /** Centre of the ball. */
  x: number;
  y: number;
  /** Radius of the ball, as a fraction of the frame's shorter side. */
  size: number;
  /** Paint the two sides of the picture in colorA and colorB. */
  recolor: boolean;
  /** The picture's own two colours: a side whose colour is still this one keeps its picture as it is. */
  own?: [string, string] | null;
  /** Hide what the picture itself shows where the ball is. */
  cover: boolean;
}

/** A recording of the talk, listened to once: how loud it is and who talks when. */
export interface AiTalkVoice {
  assetId: string;
  /** Who is heard in it. "both": `parts` says who talks when. */
  who: AiSide | "both";
  /** How loud the voice is, one letter per 0.04 s (see encodeLevels). */
  level: string;
  /** The talking parts, in the recording's seconds. */
  parts: { s: number; e: number; who: AiSide }[];
  /** The parts of the recording that are used, in its own seconds (missing: all of it). */
  keep?: [number, number][];
  /** The user said who talks when. False: `parts` is what the app heard, and may be heard again in the cleaned sound. Missing: a reel from before this was noted. */
  marked?: boolean;
}

/** The setup of an "AI Talk" reel. */
export interface AiTalkSetup {
  /** In playing order. */
  voices: AiTalkVoice[];
  /** Two recordings of the same talk, one per AI: they play at the same time instead of one after the other. */
  together: boolean;
  /** Play the cleaned sound of the recordings (noise away, clearer, evenly loud). */
  clean?: boolean;
  /** What the sound on the timeline was laid out from (see soundPlan in talk-fit.ts): unchanged, it is kept when the reel is made again. */
  laid?: string;
  /** The still picture, made for the reel's shape (`shape`). */
  picture: string | null;
  shape?: AspectRatio;
  /** The user's own picture files it was made from (none = the picture that comes with the template). */
  sources: string[];
  /** Small line above the title. */
  line: string;
  title: string;
  look: AiTalkLook;
}

/** How text enters. "smallZoom": starts tiny and slowly grows (the "small text zoom" reel trend). */
export type TextAnimation =
  | "none"
  | "fade"
  | "pop"
  | "slideUp"
  | "slideDown"
  | "bounce"
  | "zoomOut"
  | "typewriter"
  | "wordByWord"
  | "wave"
  | "tracking"
  | "blurIn"
  | "glitch"
  | "smallZoom";

/** How text leaves (its last ~0.3 s). */
export type TextOutAnimation = "fade" | "none" | "slideUp" | "slideDown" | "zoomIn" | "shrink" | "blurOut";

export interface TextSpec {
  content: string;
  font: string;
  /** Fraction of frame height. */
  size: number;
  color: string;
  weight: number;
  align: "left" | "center" | "right";
  animation: TextAnimation;
  /** Exit animation; missing = "fade". */
  animationOut?: TextOutAnimation;
  background?: string | null;
  shadow: boolean;
  uppercase: boolean;
  letterSpacing: number;
  /** Neon glow colour around the letters (missing = no glow). */
  glow?: string | null;
  /** Drawn behind the person in the photo/video under it (needs the person cut-out). */
  behind?: boolean;
  /** Auto captions: each word's time (seconds from the clip start), in the order of the words. */
  words?: { s: number; e: number }[];
  /** Colour of the word being said (with `words`); missing = no highlight. */
  highlight?: string | null;
  /**
   * With `words`: "words" shows each word only when it is sung (the line builds up, nothing is
   * shown early), "single" shows only the word being sung, "line" (or missing) shows the whole line.
   */
  reveal?: "line" | "words" | "single";
  /** How each word comes in when it is sung (with reveal "words"/"single"). */
  wordMove?: WordMove;
  /** Words already sung are drawn at this opacity (0..1, with reveal "words"); missing = 1. */
  pastOpacity?: number;
  /** See-through letters: only a thin outline, the inside barely coloured. The word being sung is drawn solid. */
  ghost?: boolean;
  /** Inside colour strength of ghost letters (0..1, missing = 0.15). */
  ghostFill?: number;
  /** Slow movement for as long as the text is on screen. */
  drift?: TextDrift;
}

export type WordMove = "pop" | "slideUp" | "blurIn" | "bounce" | "fade" | "zoomOut";
export type TextDrift = "none" | "float" | "drift" | "sway" | "breathe" | "grow";

export type FitMode = "cover" | "contain" | "blur";

/* ------------------------------------------------------------------ */
/* Tracks & clips                                                      */
/* ------------------------------------------------------------------ */

export type TrackKind = "video" | "fx" | "text" | "audio";

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  locked: boolean;
  muted: boolean;
  solo: boolean;
  hidden: boolean;
}

export type ClipType = "media" | "text" | "fx" | "audio";

export interface GenerationMeta {
  seed: string;
  slot: number;
  section?: string;
  energy?: number;
  reason?: string;
  /** Templates from a reel: the reference shot this clip copies, and how sure its move was (0..1). */
  refShot?: number;
  refSure?: number;
  /** Matched to the reference shot by what it shows: how well (0..1), e.g. "close-up → close-up". */
  match?: number;
  matchNote?: string;
}

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  assetId?: string;
  /** Timeline position (seconds). */
  start: number;
  duration: number;
  /** Offset into the source media (seconds). */
  sourceIn: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  fit: FitMode;
  transform: Transform;
  keyframes: KeyframeMap;
  motion?: MotionSpec | null;
  /** Transition from the previous clip on the same track into this one. */
  transitionIn?: TransitionSpec | null;
  /** A part of the picture to show, on top of motion: lets a reused photo look like a new shot. */
  crop?: CropSpec | null;
  color: ColorAdjust;
  look: LookId;
  effects: ClipEffect[];
  text?: TextSpec;
  fx?: FxSpec;
  locked: boolean;
  label?: string;
  gen?: GenerationMeta;
  /** Video speed edit applied by one tap or auto-edit (see speed.ts); its keyframes are in keyframes.speed. */
  speedEdit?: string;
  /**
   * Smooth slow motion: where the video plays slower than normal, the export blends the two
   * nearest real frames instead of repeating one. Missing = on for one-tap speed edits.
   */
  smoothSlow?: boolean;
  /** Made longer for slow motion (so it isn't stretched a second time). */
  stretched?: boolean;
  /** Steady a shaky video: "auto" (default) only when it is shaky, "on" always, "off" never. */
  stabilize?: "auto" | "on" | "off";
  /** Green screen: this colour becomes see-through (for a clip on the Overlay row). */
  chroma?: ChromaSpec | null;
  /** Text/sticker follows something in the video (its x/y keyframes came from motion tracking). */
  follow?: boolean;
  /** Made by Auto captions (replaced when captions are made again; kept by Regenerate). */
  caption?: boolean;
  /** Person cut-out on a photo/video: what happens to the background, and a glow around the person. */
  cutout?: CutoutSpec | null;
  /** "Ask ChatGPT" reels: which part of the format this clip is (missing = the workout, or the user's own). */
  ask?: AskPart;
  /** Plays the cleaned sound of its file (files.voice) instead of the file's own; its own while there is none. */
  voice?: boolean;
  /** While this clip plays the song is this loud (0..1; missing = as set). */
  duck?: number;
}

/** The parts of an "Ask ChatGPT" reel that the template adds around the workout. */
export type AskPart = "hook" | "chat" | "list" | "name" | "end" | "react";

/** One line of the workout ChatGPT gave: "Shoulder press", "4×10". */
export interface AskExercise {
  name: string;
  detail: string;
}

/**
 * "Ask ChatGPT" reel: a talk with ChatGPT, the workout it gave as a card, then the workout on the
 * song's beats. The workout's videos are the project's media, one per exercise, in list order.
 */
export interface AskSetup {
  day: number;
  showDay: boolean;
  /** Start with a second of the hardest lift. */
  hook: boolean;
  chat: TalkVideo | null;
  /** ChatGPT's answer as pasted. */
  answer: string;
  listTitle: string;
  exercises: AskExercise[];
  /** The user's own picture of the list, shown instead of the card. */
  listImage?: string | null;
  endText: string;
  /** Set for a "Challenge" reel: one challenge instead of a list of exercises. */
  challenge?: ChallengeSetup;
  /** Challenge: ChatGPT's reaction to the result, at the end. */
  react?: TalkVideo | null;
}

/** A video of someone talking with ChatGPT. */
export interface TalkVideo {
  assetId: string;
  cut?: MediaCut;
  frame?: MediaFrame;
  /** Cut out the silent gaps. */
  tight: boolean;
  /** Where someone talks, in the video's seconds (missing = not listened to yet). */
  talk?: [number, number][];
  /** Use the cleaned sound (less noise, clearer, both voices as loud). */
  clean?: boolean;
}

/** The words and the outcome of a "Challenge" reel. The first of the project's media is the video of the whole challenge. */
export interface ChallengeSetup {
  workout: string;
  hookText: string;
  /** "50 squats in 2 minutes". */
  title: string;
  /** "50 reps", "60 seconds", "100 kg". */
  target: string;
  time: string;
  /** What is shown when it worked out, and when it didn't. */
  pass: string;
  fail: string;
  result: "pass" | "fail";
  /** What is counted on the video. */
  count: "reps" | "timer" | "none";
  /** When each rep was done, in the challenge video's seconds. */
  taps: number[];
  /** From here on (the video's seconds) the challenge plays uncut; missing = its last seconds. */
  finish?: number;
}

export interface ChromaSpec {
  /** The screen colour to remove, e.g. "#00ff00". */
  color: string;
  /** 0..1: how much around that colour is removed. */
  amount: number;
  /** 0..1: how soft the edge is. */
  soft: number;
}

/** keep: background unchanged (for the outline or text behind only); remove: transparent. */
export type CutoutBg = "keep" | "blur" | "dark" | "bw" | "color" | "remove";

export interface CutoutSpec {
  bg: CutoutBg;
  /** 0..1: how strong the background change is. */
  amount: number;
  /** Background colour for "color". */
  color: string;
  /** Glow colour around the person (missing = no glow). */
  outline?: string | null;
}

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

export type AssetKind = "image" | "video" | "audio";

export interface AssetScore {
  sharpness: number; // 0..1
  brightness: number; // 0..1
  colorfulness: number; // 0..1
  /** Focal point, 0..1 in source coordinates. */
  focusX: number;
  focusY: number;
  overall: number; // 0..1
  dominant: string; // hex colour
  /** Overall colour, for copying a reference reel's grade. Missing on media added before. */
  tone?: Tone;
}

/**
 * Per-moment analysis of a video, sampled every `hop` seconds: how interesting each moment is,
 * how much is moving, and where the shots change. The generator uses it to pick the best part
 * of each clip instead of a random one.
 */
export interface VideoHighlights {
  hop: number;
  /** 0..1 interest (sharp, well exposed, colourful, some movement). */
  score: number[];
  /** 0..1 amount of movement, relative to this video. */
  motion: number[];
  /** 0..1 mean brightness. */
  luma: number[];
  /** Seconds where a new shot starts (hard cuts inside the file). */
  scenes: number[];
}

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  mime: string;
  ext: string;
  size: number;
  createdAt: string;
  folder: string | null;
  order: number;
  status: "processing" | "ready" | "error";
  error?: string;
  width?: number;
  height?: number;
  duration?: number;
  fps?: number;
  hasAudio?: boolean;
  codec?: string;
  rotation?: number;
  /** Storage keys relative to the data directory. */
  files: {
    original: string;
    /** Browser-friendly copy (downscaled image or H.264 proxy). */
    preview?: string;
    /** Upright, high-resolution still used by the export renderer. */
    master?: string;
    thumb?: string;
    filmstrip?: string;
    wav?: string;
    waveform?: string;
    /** Phone build: the cleaned sound of a recording or a talking video (see lib/local/voice). */
    voice?: string;
    /** Phone build: a 1440p copy of a bigger video, which the export reads when it's sharp enough. */
    ready?: string;
  };
  /** How files.voice was made: "net" = the noise remover, "simple" = without it (an old phone). Missing = by a version before it: made again. */
  voiceMade?: "net" | "simple";
  /** What is heard in the voice alone, without the noise: how loud, and who talks when (as AiTalkVoice). */
  voiceHeard?: Pick<AiTalkVoice, "level" | "parts"> & { sure: boolean };
  /** No talking was found in it, so there is no cleaned sound: not tried again by itself. */
  voiceFailed?: boolean;
  /** Size of the ready copy (files.ready). */
  ready?: { width: number; height: number; bytes: number };
  /** Why making the ready copy failed (it isn't tried again; the export reads the original). */
  readyFailed?: string;
  filmstripFrames?: number;
  score?: AssetScore;
  highlights?: VideoHighlights;
  /** How the camera moved (measured for steadying shaky videos); missing = not measured yet. */
  stab?: StabData;
  /** The people in it, for matching footage to a reference reel's shots (missing = not measured yet). */
  subjects?: FootageSubjects;
}

/* ------------------------------------------------------------------ */
/* Audio analysis                                                      */
/* ------------------------------------------------------------------ */

export interface AnalysisBeat {
  time: number;
  strength: number;
  isDownbeat: boolean;
  bar: number;
  beatInBar: number;
  type: "strong" | "weak";
  /** Lands on a bass hit (kick / 808). Missing in analyses made before. */
  bass?: boolean;
  /** The instrument that hits on this beat (estimated). Missing in analyses made before. */
  inst?: BeatInstrument;
  /** Loudness among the song's beats: 0 softest … 1 loudest. Missing in analyses made before. */
  level?: number;
  /** Loudness in dB against the song's loudest beats (0 dB = the loudest, -6 = half as loud). Missing in analyses made before 1.0.46. */
  db?: number;
}

/** Kick drum / 808 (low), snare / clap (middle), hi-hat / cymbal (high). */
export type BeatInstrument = "kick" | "snare" | "hat";

export interface AnalysisSection {
  start: number;
  end: number;
  label: string;
  energy: number;
}

export interface BeatAnalysis {
  version: number;
  duration: number;
  sampleRate: number;
  bpm: number;
  bpmConfidence: number;
  meter: number;
  beats: AnalysisBeat[];
  downbeats: number[];
  onsets: { time: number; strength: number }[];
  energy: { hop: number; values: number[] };
  tempoCurve: { time: number; bpm: number }[];
  tempoChanges: { time: number; fromBpm: number; toBpm: number }[];
  sections: AnalysisSection[];
  /** Drum rolls (many fast hits), found from every small hit. Missing in analyses made before. */
  rolls?: { start: number; end: number; strength: number }[];
  /** Bass hits (kicks, 808s) with strength 0..1 (= how sure). Missing in analyses made before. */
  bass?: { time: number; strength: number }[];
  /** Every sound that starts: drums, but also notes and soft or very fast ones. Missing in analyses made before.
   * `bands`: how loud each of them is in every pitch (see beat-steps-heavy.ts); missing in analyses made before. */
  notes?: { time: number; strength: number; bands?: string }[];
  params: { sensitivity: number; manualBpm: number | null };
  analyzedAt: string;
}

/** An editable beat marker (what the timeline and generator actually use). */
export interface BeatMarker {
  id: string;
  time: number;
  strength: number;
  downbeat: boolean;
  locked: boolean;
  manual: boolean;
  /** On a bass hit. */
  bass?: boolean;
  /** The instrument that hits on this beat (estimated). */
  inst?: BeatInstrument;
  /** Loudness among the song's beats: 0 softest … 1 loudest. */
  level?: number;
  /** Loudness in dB against the song's loudest beats (0 = the loudest). */
  db?: number;
}

/* ------------------------------------------------------------------ */
/* Styles, generation & export                                         */
/* ------------------------------------------------------------------ */

export type BuiltinStyleId =
  | "cinematic"
  | "dynamic"
  | "trending"
  | "minimal"
  | "luxury"
  | "travel"
  | "romantic"
  | "fitness"
  | "fashion"
  | "documentary"
  | "oneTake"
  // Whole videos with a song, beat effects and text: never cut by auto-edit.
  | "simple"
  | "random"
  // Reel templates: a style plus a cut recipe (see CutRecipe in styles.ts).
  | "photoDump"
  | "beforeAfter"
  | "countdownDrop"
  | "buildUp"
  | "memories"
  | "dayInLife"
  | "lyricBeat"
  | "hypeEdit"
  // Slow-motion templates: every video gets a speed edit on the beat.
  | "slowMo"
  | "velocity"
  | "beatSwap"
  | "slowDrop"
  | "slowMix"
  | "slowWalk"
  | "travelSlow";

/** A template the user made from a reference reel (saved on their device, see user-templates.ts). */
export type UserStyleId = `my-${string}`;
export type StyleId = BuiltinStyleId | UserStyleId;

export type ReelLength = "full" | number;

export interface StyleSettings {
  /** A "Beat Glow" reel: the look its layer gets when the reel is made. */
  glow?: BeatGlowLook | null;
  presetId: StyleId | "auto";
  /**
   * A copy of the user's own template when presetId is one ("my-…"), so the project still
   * generates after the template is deleted or the project moves to another device.
   */
  custom?: StylePreset | null;
  seed: string;
  reelLength: ReelLength;
  /** Song start used when reelLength isn't "full"; null = choose automatically. */
  songStart: number | null;
  /**
   * Which part of the song a shorter reel uses when songStart is null: "start" plays it from the
   * beginning, as is (default); "best" picks the most energetic part (e.g. the drop).
   */
  songPart: "start" | "best";
  /**
   * "continue": each video plays from start to end, cut on the beats, then the next one (media bin
   * order); the reel is as long as the videos (up to the whole song).
   */
  orderMode: "library" | "shuffle" | "smart" | "continue";
  /** User override for overall energy of the edit, 0.5..1.5. */
  intensity: number;
  beatFx: boolean;
  title: string;
  /** Text template id (see text-templates.ts); "none" uses the plain title. */
  textTemplate: string;
  /** The user's text for the template's fields, by field key. */
  templateText: Record<string, string>;
  /** Use the most interesting part of each video instead of a random one. */
  smartMoments: boolean;
  /** Steady shaky videos (missing = on). */
  stabilize?: boolean;
  /** Even out brightness, saturation and white balance between clips. */
  autoColor: boolean;
  /** The filter (colour look) over the whole reel, picked by the user; missing or "auto" = the style's. */
  look?: LookId | "auto";
  /** How often to cut: "auto" lets the style decide, a number cuts every that many beats. */
  cutEvery?: CutEvery;
  /** Drum rolls and build-ups before a drop: what auto-edit puts on them ("auto": shake + zoom when the style has beat effects). */
  buildUps?: BuildUpMode;
  /** Templates from a reel: copy each reference shot's camera move onto the photos (default on). */
  copyMoves?: boolean;
  /** Templates from a reel: fill each reference shot with the footage that looks like it (framing, person, movement; default on). */
  matchShots?: boolean;
  /** Overall feel of auto-edit (missing = "auto": as the style is). */
  feel?: Feel;
  /** Light effects chosen from the music (missing = on for Cinematic, Dynamic and High energy). */
  autoLights?: boolean;
  /** Video speed edits: slow motion, speed ramps and freezes on the music (missing = on for Dynamic, Cinematic and High energy). */
  autoSpeed?: boolean;
  /** The song's words on the reel (missing = off). */
  lyrics?: LyricsStyle;
  /** Beat effects chosen by the user (the Beat FX step); missing or null = the style adds its own. */
  beatRecipe?: BeatRecipe | null;
  /** With "Continue video": each video plays in one piece (no cuts inside it) and changes on a strong beat. */
  onePiece?: boolean;
}

/** What a group of beats gets in a beat recipe: one effect, a random mix of effects, or nothing. */
export interface BeatGroupFx {
  fx: FxKind | "mix" | "none";
  /** The effects a "mix" picks from. */
  mix?: FxKind[];
}

export type BeatRecipeInst = "kick" | "snare" | "hat" | "other";

/**
 * The user's beat effects: beats grouped by how loud they are (in dB) or by instrument, an effect
 * (or a random mix) per group, how many beats get one, and hand-made changes on top.
 */
export interface BeatRecipe {
  by: "loudness" | "instrument";
  /** dB limits between the loudness groups, loudest first (0 dB = the song's loudest beats): 3 limits = 4 groups. */
  limits: number[];
  /** Effect per loudness group, loudest first (limits.length + 1 of them). */
  loud: BeatGroupFx[];
  /** Effect per instrument. */
  inst: Record<BeatRecipeInst, BeatGroupFx>;
  /** 0 = only the biggest hits … 1 = every beat whose group has an effect. */
  busy: number;
  /** Shortest time between two effects (s). */
  gap: number;
  /** Louder beats hit harder. */
  follow: boolean;
  /** One big combo hit (flash + zoom + shake) on the drop. */
  drop: boolean;
  /** Cut to the next clip on the big hits (the loudest group). */
  cutBig: boolean;
  /** Changes the random mix (Shuffle). */
  seed: string;
  /** Moments tapped along to the song (song time, s): each gets `tapFx`. */
  taps: number[];
  tapFx: FxKind;
  /** Single beats changed by hand (song time, s): their own effect, or "none" for no effect. */
  marks: { t: number; fx: FxKind | "none" }[];
  /** The quick preset it started from (shown as picked until something is changed). */
  preset?: string;
}

/** How the song's words show on the reel. */
export interface LyricsStyle {
  on: boolean;
  look: LyricLookId;
  /** Font instead of the look's own (missing = the look's). */
  font?: string | null;
  /** Where the words sit (moved on the preview): x and y like a clip's position. Missing = the look's. */
  x?: number | null;
  y?: number | null;
  /** Size, 1 = the look's. */
  scale?: number | null;
  /** How each line comes in: one move for all lines, or missing = the look's mix. */
  motion?: TextAnimation | null;
  /** How the words move on the beats; missing = the look's. */
  beat?: LyricBeatMove | null;
  /** Words appear as they are sung ("words", the default), one at a time ("single"), or the whole line at once ("line"). */
  reveal?: "line" | "words" | "single" | null;
  /** How each word comes in; missing = the look's. */
  wordMove?: WordMove | null;
  /** See-through text: 1 = solid (missing), lower = more transparent. */
  opacity?: number | null;
  /** See-through outline letters; missing = the look's. */
  ghost?: boolean | null;
  /** Slow movement while a line is on screen; missing = the look's. */
  drift?: TextDrift | null;
}

export type LyricBeatMove = "punch" | "soft" | "bounce" | "shake" | "none";

export type LyricLookId = "karaoke" | "wordPop" | "neon" | "bounce" | "cinematic" | "handwritten" | "impact" | "boxed" | "ghost";

/** One line of the song's words, in song seconds; each word's time is relative to the line start. */
export interface LyricLine {
  start: number;
  end: number;
  text: string;
  words: { s: number; e: number }[];
}

/** The words heard in the song (found on the phone by the speech model). */
export interface SongLyrics {
  /** The song they belong to. */
  assetId: string;
  language: string;
  lines: LyricLine[];
  /** The part of the song that was listened to (song seconds); missing = all of it. */
  from?: number;
  to?: number;
  /** "roman": shown in Roman letters (Hinglish); `native` keeps the words in their own letters. */
  script?: "roman" | null;
  native?: LyricLine[] | null;
  /** True when the user pasted the words (they stay exactly as pasted). */
  pasted?: boolean;
  /** With pasted words: the lines the app heard, kept for timing the next paste. */
  heard?: LyricLine[] | null;
  /** "Title · artist" when the words came from the online lyrics library. */
  library?: string | null;
  /** True while library words are not yet matched to the user's copy of the song. */
  unsynced?: boolean;
}

export type Feel = "auto" | "subtle" | "balanced" | "dynamic" | "cinematic" | "high";

export type CutEvery = "auto" | 1 | 2 | 4;

export type BuildUpMode = "auto" | "both" | "shake" | "zoom" | "off";

export interface Watermark {
  text: string;
  /** Small, see-through name in a corner through the whole reel. */
  corner: boolean;
  /** The last 1.5 s: the picture dims and the name shows big in the middle. */
  endCard: boolean;
  position: "tl" | "tr" | "bl" | "br";
}

/** A photo/video in the project's media bin. */
export interface MediaItem {
  assetId: string;
  selected: boolean;
  /** How many times auto-edit uses it (1–3, default 1). Repeats get a different crop. */
  uses?: number;
  /** Star: used 3 times and put on the strongest moments (the drop). */
  star?: boolean;
  /** The part of the video the user picked in the Cut step: only this part is used (missing = all of it). */
  cut?: MediaCut;
  /** How the user placed the picture in the frame in the Cut step (missing = centred, as it is). */
  frame?: MediaFrame;
}

/** A part of a video, in its own seconds. */
export interface MediaCut {
  in: number;
  out: number;
}

/** Zoom (1 = just fills the frame) and shift in frame widths / heights. */
export interface MediaFrame {
  zoom: number;
  x: number;
  y: number;
}

/** "frame": the user's own placing, from the Cut step. */
export type CropId = "closeUp" | "left" | "right" | "top" | "bottom" | "frame";

export interface CropSpec {
  id: CropId;
  /** Extra zoom (1 = none) and shift, in frame widths/heights, added to the clip's transform. */
  zoom: number;
  x: number;
  y: number;
}

export interface GenerationInfo {
  seed: string;
  styleId: StyleId;
  createdAt: string;
  songStart: number;
  songEnd: number;
  signature: {
    transitions: TransitionType[];
    motions: MotionPreset[];
    look: LookId;
  };
  cuts: number;
  /** The cut setting the edit was made with (see StyleSettings.cutEvery). */
  cutEvery?: CutEvery;
  /** "Ask ChatGPT" reels: what the opening was made from, so making the workout again keeps an opening edited by hand. */
  askKey?: string;
}

export type ExportQuality = "draft" | "standard" | "high" | "max";

export interface ExportSettings {
  preset: string;
  resolution: 720 | 1080 | 1440;
  fps: 30 | 60;
  quality: ExportQuality;
  /** kbps, overrides quality when set. */
  bitrate: number | null;
  aspectRatio: AspectRatio;
  audioVolume: number;
  fileName: string;
}

export interface ProjectVersion {
  id: string;
  name: string;
  createdAt: string;
  generation: GenerationInfo | null;
  tracks: Track[];
  clips: Clip[];
}

export interface Project {
  id: string;
  name: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  settings: {
    aspectRatio: AspectRatio;
    fps: 30 | 60;
    background: string;
    safeZones: boolean;
    /** Your name on the reel: small in a corner all the way, and/or a short end card. */
    watermark?: Watermark;
  };
  /** The music asset (also present as a clip on the music track). */
  audioAssetId: string | null;
  analysis: BeatAnalysis | null;
  analysisStatus: "none" | "pending" | "done" | "error";
  analysisError?: string;
  analysisJobId?: string;
  beatSettings: { sensitivity: number; manualBpm: number | null };
  beats: BeatMarker[];
  /** Ordered media bin. */
  media: MediaItem[];
  tracks: Track[];
  clips: Clip[];
  style: StyleSettings;
  /** The song's words (missing until found). */
  lyrics?: SongLyrics | null;
  /** Set for an "Ask ChatGPT" reel. */
  ask?: AskSetup | null;
  /** Set for an "AI Talk" reel. */
  talk?: AiTalkSetup | null;
  /** Set for a "Beat Steps" reel. */
  steps?: BeatStepsSetup | null;
  /** Set for a "Water drops" reel. */
  water?: WaterSetup | null;
  /** "Simple" reel without a song: the videos play their cleaned sound. */
  cleanVoice?: boolean;
  generation: GenerationInfo | null;
  exportSettings: ExportSettings;
  versions: ProjectVersion[];
  wizardStep: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  aspectRatio: AspectRatio;
  duration: number;
  clipCount: number;
  thumb: string | null;
  styleId: string | null;
  bpm: number | null;
}

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

export type JobType = "analyze" | "probe" | "render";
export type JobStatus = "queued" | "running" | "done" | "error" | "canceled";

export interface Job {
  id: string;
  type: JobType;
  status: JobStatus;
  progress: number; // 0..1
  message: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  attempts: number;
  error?: string;
  /** Seconds remaining, if known. */
  eta?: number | null;
  projectId?: string;
  assetId?: string;
  payload: Record<string, unknown>;
  result?: Record<string, unknown>;
}
