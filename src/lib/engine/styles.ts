import type { CameraTrack } from "./camera-motion";
import { Rng } from "./random";
import type { ShotLook } from "./shot-look";
import type { SpeedEdit } from "./speed";
import type { Tone } from "./tone";
import type { BuiltinStyleId, ClipEffectType, EasingName, FxKind, LookId, MotionPreset, StyleId, TextAnimation, TransitionType, UserStyleId } from "./types";

export interface StylePreset {
  id: StyleId;
  name: string;
  description: string;
  accent: string;
  /** Shot length in seconds at medium energy, and its bounds. */
  pace: { min: number; target: number; max: number };
  /** Seconds a photo stays when nothing is cut; missing = by the pace. */
  photoSecs?: number;
  /** 0..1: how strongly louder passages shorten shots. */
  energyResponse: number;
  /** 0..1: how strictly cuts prefer downbeats/strong beats. */
  beatSync: number;
  /** 0..1: share of cuts that get a visible transition (the rest are hard cuts). */
  transitionRate: number;
  transitions: Partial<Record<TransitionType, number>>;
  /** Multiplier on each transition's default length in beats. */
  transitionLength: number;
  motionIntensity: number;
  zoomIntensity: number;
  rotationIntensity: number;
  motions: Partial<Record<MotionPreset, number>>;
  motionEasing: EasingName[];
  /** Probability per strong beat (in energetic passages) of each beat effect. */
  beatFx: Partial<Record<FxKind, number>>;
  looks: Partial<Record<LookId, number>>;
  clipEffects: Partial<Record<ClipEffectType, number>>;
  /** Preferred framing for photos whose shape doesn't match the frame. */
  blurFill: number; // probability of blur-fill over crop
  letterbox: number; // 0..1 cinematic bars
  videoSpeed: [number, number];
  title: { font: string; animation: TextAnimation; weight: number; uppercase: boolean; letterSpacing: number };
  /** Play each video in one piece (no beat cuts inside it); the beat drives effects instead. */
  continuous?: boolean;
  /**
   * "Simple": the videos play whole, one after the other, exactly as they are (no cuts, moves or
   * transitions). Auto-edit only adds the song, the beat effects and the text; cuts are the user's.
   */
  whole?: boolean;
  /** Reel templates only: the structure of the edit. */
  recipe?: CutRecipe;
  /** Reel templates only: the text template that goes with it. */
  textTemplate?: string;
  /**
   * Templates made from a reference reel: its own timing, so the edit can be copied cut for cut
   * (on the same song: at the same moments; on another song: the same pattern of beats).
   */
  cues?: ReferenceCues;
  /** Follow the reference cut for cut (true), or only its feel: shot lengths within a range. */
  exact?: boolean;
  /** Templates made from a reference reel: the camera move inside each of its shots, to copy. */
  camera?: CameraTrack;
  /** Templates made from a reference reel: each of its shots, in order (copied with `exact` on). */
  shots?: RefShot[];
  /** Index of the first shot from the reveal (null or missing: no reveal). */
  shotReveal?: number | null;
  /** Templates made from a reference reel: its overall colour, matched on the user's media. */
  tone?: Tone;
}

/** One shot of a reference reel: how it comes in, how fast it plays and any words on it. */
export interface RefShot {
  /** How the shot comes in ("cut": no transition). */
  transition: TransitionType;
  /** The transition's length, s (missing: the usual length for its kind). */
  transitionLen?: number;
  /** Video speed (missing: normal). */
  speed?: number;
  text?: ShotText;
  /** What the shot shows (framing, where the person is, how they move), to fill it with footage like it. */
  look?: ShotLook;
}

export interface ShotText {
  content: string;
  place: "top" | "middle" | "bottom";
}

/** What a reference reel's edit looked like, moment by moment (see engine/reference.ts). */
export interface ReferenceCues {
  /** Length of the reference, s. */
  duration: number;
  /** Shot changes, s from the start, with how the shot changed and whether it was on the beat. */
  cuts: { t: number; kind: "cut" | "whip" | "flashCut" | "dissolve" | "fadeBlack" | "fadeWhite"; onBeat: boolean; type?: TransitionType }[];
  /** Effects inside shots (flashes, zoom punches), s from the start. */
  fx: { t: number; kind: FxKind }[];
  /** Where the edit changes gear, s (null: it doesn't). */
  reveal: number | null;
  /** The reference's sound, to recognise the same song: loudness every `hop` s (0..1). */
  hop: number;
  sound: number[];
  /** Its clearest note starts, s. */
  onsets: number[];
}

/**
 * The structure of a reel template. Shot lengths are counted in beats so the template follows any
 * song's tempo. The "reveal" is the song's drop when it falls in the reel, otherwise a bar start
 * about a third in: the moment the template builds towards.
 */
export interface CutRecipe {
  /** Shot length in beats [shortest, longest] before the reveal; louder passages get shorter shots. */
  intro: [number, number];
  /** Shot length in beats after the reveal. */
  main: [number, number];
  /** The first shot holds until the reveal (before → after). */
  holdIntro?: boolean;
  /** An effect that always hits on the reveal. */
  revealFx?: FxKind;
  /** Beat effects before the reveal too, even where the music is quiet. */
  introFx?: boolean;
  /**
   * Templates made from a reference reel: the reference song's tempo. A much slower or faster
   * song cuts in half or double time, so the shots keep the reference's speed (see fitToTempo).
   */
  refBpm?: number;
  /**
   * Slow-motion templates: the speed edit for every video shot, taken in turn (`intro` before
   * the reveal, when given; `main` otherwise). "none" leaves that shot at normal speed.
   */
  speed?: { intro?: SpeedEdit[]; main: SpeedEdit[]; /** The reel's last video gets this instead (e.g. a freeze to end on). */ last?: SpeedEdit };
  /**
   * Templates made from a reference reel: its shots in beats (halves allowed), in order, before
   * the reveal and from it. With `exact` on, a new song is cut to this pattern shot for shot: the
   * intro pattern ends on the reveal, the main pattern repeats to the end.
   */
  pattern?: { intro: number[]; main: number[] };
}

const P = (p: StylePreset) => p;

export const STYLES: Record<BuiltinStyleId, StylePreset> = {
  cinematic: P({
    id: "cinematic",
    name: "Cinematic",
    description: "Longer shots, slow camera moves, dissolves and filmic colour.",
    accent: "#e0a458",
    pace: { min: 1.8, target: 3.6, max: 7 },
    energyResponse: 0.45,
    beatSync: 0.9,
    transitionRate: 0.6,
    transitions: { crossfade: 4, fadeBlack: 1.5, blur: 2, zoomOut: 1, iris: 0.3, directionalBlur: 0.6 },
    transitionLength: 1.4,
    motionIntensity: 0.75,
    zoomIntensity: 0.8,
    rotationIntensity: 0.3,
    motions: { kenBurns: 4, zoomIn: 3, zoomOut: 3, parallax: 2, panLeft: 1.5, panRight: 1.5, perspective: 1, driftH: 1 },
    motionEasing: ["easeInOut", "linear"],
    beatFx: { flash: 0.03, blurPulse: 0.05 },
    looks: { tealOrange: 3, film: 2, matte: 1, noir: 0.5 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 1,
    videoSpeed: [0.75, 1],
    title: { font: "Playfair Display", animation: "tracking", weight: 500, uppercase: true, letterSpacing: 0.25 },
  }),
  dynamic: P({
    id: "dynamic",
    name: "Dynamic Beat Sync",
    description: "Fast cuts locked to every beat, punch zooms, flashes and whips.",
    accent: "#ff5a5f",
    pace: { min: 0.3, target: 0.8, max: 1.8 },
    energyResponse: 0.8,
    beatSync: 1,
    transitionRate: 0.5,
    transitions: { flash: 3, zoomBlur: 3, whipLeft: 2, whipRight: 2, glitch: 1.5, spin: 1.5, pushUp: 1, zoomIn: 2 },
    transitionLength: 0.9,
    motionIntensity: 1.1,
    zoomIntensity: 1.2,
    rotationIntensity: 0.8,
    motions: { centerZoom: 3, beatPulse: 3, shake: 1.5, zoomIn: 2, rotate3D: 1, elasticPop: 1.5, dynamicScale: 2 },
    motionEasing: ["easeOut", "sharp", "backOut"],
    beatFx: { flash: 0.3, zoomPunch: 0.35, shake: 0.2, rgbSplit: 0.15 },
    looks: { punch: 2, vivid: 2, none: 1 },
    clipEffects: { motionBlur: 0.45 },
    blurFill: 0.2,
    letterbox: 0,
    videoSpeed: [1, 1.25],
    title: { font: "Anton", animation: "pop", weight: 900, uppercase: true, letterSpacing: 0.02 },
  }),
  trending: P({
    id: "trending",
    name: "Instagram Trending",
    description: "Snappy reel pacing, vertical pushes, zoom punches and vivid colour.",
    accent: "#e1306c",
    pace: { min: 0.5, target: 1.1, max: 2.4 },
    energyResponse: 0.7,
    beatSync: 0.95,
    transitionRate: 0.55,
    transitions: { zoomIn: 2, pushUp: 3, pushDown: 1, flash: 2, swipeUp: 1.5, whipLeft: 1, whipRight: 1, zoomBlur: 2, crossfade: 1, glitch: 0.5 },
    transitionLength: 1,
    motionIntensity: 1,
    zoomIntensity: 1,
    rotationIntensity: 0.6,
    motions: { zoomIn: 3, centerZoom: 2, beatPulse: 2, kenBurns: 1, panUp: 1, panDown: 1, rotateCW: 1, rotateCCW: 1, elasticPop: 1.5, springIn: 1.5 },
    motionEasing: ["easeOut", "backOut", "easeInOut"],
    beatFx: { flash: 0.2, zoomPunch: 0.25 },
    looks: { vivid: 2, warm: 1.5, film: 1, tealOrange: 1 },
    clipEffects: { motionBlur: 0.25 },
    blurFill: 0.35,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "slideUp", weight: 900, uppercase: false, letterSpacing: 0 },
  }),
  minimal: P({
    id: "minimal",
    name: "Minimal",
    description: "Clean cuts, gentle drift, no clutter.",
    accent: "#9aa5b1",
    pace: { min: 1.6, target: 3, max: 5.5 },
    energyResponse: 0.35,
    beatSync: 0.85,
    transitionRate: 0.3,
    transitions: { crossfade: 3, blur: 1, fadeWhite: 0.3 },
    transitionLength: 1.2,
    motionIntensity: 0.5,
    zoomIntensity: 0.6,
    rotationIntensity: 0,
    motions: { kenBurns: 2, zoomIn: 2, driftH: 2, driftV: 1, none: 1 },
    motionEasing: ["easeInOut", "linear"],
    beatFx: {},
    looks: { matte: 2, none: 2, cool: 1 },
    clipEffects: {},
    blurFill: 0.6,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Inter", animation: "fade", weight: 300, uppercase: true, letterSpacing: 0.35 },
  }),
  luxury: P({
    id: "luxury",
    name: "Luxury",
    description: "Slow elegant reveals, deep blacks and gold tones.",
    accent: "#c9a227",
    pace: { min: 1.8, target: 2.8, max: 5 },
    energyResponse: 0.4,
    beatSync: 0.95,
    transitionRate: 0.65,
    transitions: { crossfade: 3, fadeBlack: 1.5, blur: 2, zoomOut: 1.5, iris: 0.5, slideLeft: 0.5, flip3D: 0.5 },
    transitionLength: 1.3,
    motionIntensity: 0.7,
    zoomIntensity: 0.8,
    rotationIntensity: 0.3,
    motions: { kenBurns: 3, zoomOut: 2, perspective: 2, parallax: 2, rotate3D: 0.5, zoomIn: 1.5 },
    motionEasing: ["easeInOut"],
    beatFx: { flash: 0.04 },
    looks: { gold: 4, noir: 1, tealOrange: 1 },
    clipEffects: { glow: 0.2 },
    blurFill: 0.5,
    letterbox: 0.6,
    videoSpeed: [0.75, 1],
    title: { font: "Playfair Display", animation: "tracking", weight: 400, uppercase: true, letterSpacing: 0.3 },
  }),
  travel: P({
    id: "travel",
    name: "Travel Montage",
    description: "Whip pans, sweeping moves and sunny colour.",
    accent: "#2bb6a8",
    pace: { min: 0.8, target: 1.6, max: 3.2 },
    energyResponse: 0.6,
    beatSync: 0.9,
    transitionRate: 0.6,
    transitions: { whipLeft: 3, whipRight: 3, pushLeft: 2, pushRight: 2, crossfade: 2, zoomIn: 1.5, swipeLeft: 1, swipeRight: 1 },
    transitionLength: 1,
    motionIntensity: 0.95,
    zoomIntensity: 0.9,
    rotationIntensity: 0.3,
    motions: { panLeft: 3, panRight: 3, kenBurns: 2, zoomIn: 2, parallax: 2, driftH: 1 },
    motionEasing: ["easeInOut", "easeOut"],
    beatFx: { flash: 0.1, zoomPunch: 0.12 },
    looks: { warm: 3, tealOrange: 2, vivid: 1 },
    clipEffects: { motionBlur: 0.3 },
    blurFill: 0.25,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Oswald", animation: "slideUp", weight: 800, uppercase: true, letterSpacing: 0.08 },
  }),
  romantic: P({
    id: "romantic",
    name: "Romantic",
    description: "Soft dissolves, dreamy glow and gentle zooms.",
    accent: "#ff8fb1",
    pace: { min: 1.8, target: 3.2, max: 6 },
    energyResponse: 0.35,
    beatSync: 0.85,
    transitionRate: 0.75,
    transitions: { crossfade: 4, fadeWhite: 2, blur: 2, iris: 1 },
    transitionLength: 1.5,
    motionIntensity: 0.6,
    zoomIntensity: 0.7,
    rotationIntensity: 0.2,
    motions: { kenBurns: 3, zoomIn: 2, zoomOut: 2, driftV: 1, parallax: 1 },
    motionEasing: ["easeInOut"],
    beatFx: {},
    looks: { rose: 4, warm: 2, matte: 1 },
    clipEffects: { glow: 0.45 },
    blurFill: 0.6,
    letterbox: 0,
    videoSpeed: [0.75, 1],
    title: { font: "Dancing Script", animation: "blurIn", weight: 400, uppercase: false, letterSpacing: 0.02 },
  }),
  fitness: P({
    id: "fitness",
    name: "Fitness",
    description: "Aggressive cuts, shakes, strobes and high-contrast grade.",
    accent: "#ff3b30",
    pace: { min: 0.3, target: 0.7, max: 1.5 },
    energyResponse: 0.85,
    beatSync: 1,
    transitionRate: 0.45,
    transitions: { flash: 3, glitch: 2, zoomBlur: 3, whipLeft: 1, whipRight: 1, spin: 1 },
    transitionLength: 0.8,
    motionIntensity: 1.25,
    zoomIntensity: 1.3,
    rotationIntensity: 0.8,
    motions: { shake: 3, centerZoom: 3, beatPulse: 3, zoomIn: 1, dynamicScale: 2 },
    motionEasing: ["sharp", "easeOut"],
    beatFx: { flash: 0.35, shake: 0.3, zoomPunch: 0.35, rgbSplit: 0.2, strobe: 0.06 },
    looks: { punch: 4, noir: 1, bw: 0.5 },
    clipEffects: { motionBlur: 0.55 },
    blurFill: 0.15,
    letterbox: 0,
    videoSpeed: [1, 1.3],
    title: { font: "Bebas Neue", animation: "pop", weight: 900, uppercase: true, letterSpacing: 0.04 },
  }),
  fashion: P({
    id: "fashion",
    name: "Fashion",
    description: "Editorial flips, strobes and monochrome attitude.",
    accent: "#b38cff",
    pace: { min: 0.6, target: 1.2, max: 2.4 },
    energyResponse: 0.65,
    beatSync: 1,
    transitionRate: 0.55,
    transitions: { flash: 2, glitch: 1.5, flip3D: 2, slideLeft: 1.5, slideRight: 1.5, pushUp: 1, zoomIn: 1 },
    transitionLength: 0.9,
    motionIntensity: 1,
    zoomIntensity: 1,
    rotationIntensity: 0.7,
    motions: { rotate3D: 2, perspective: 2, centerZoom: 2, elasticPop: 2, tilt: 1.5, zoomIn: 1 },
    motionEasing: ["backOut", "easeOut", "sharp"],
    beatFx: { flash: 0.25, rgbSplit: 0.2, strobe: 0.08 },
    looks: { noir: 2, bw: 2, vivid: 1, matte: 1 },
    clipEffects: { rgbSplit: 0.15 },
    blurFill: 0.3,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Playfair Display", animation: "tracking", weight: 700, uppercase: true, letterSpacing: 0.4 },
  }),
  documentary: P({
    id: "documentary",
    name: "Documentary",
    description: "Story-first pacing, honest colour, Ken Burns on stills.",
    accent: "#8fb996",
    pace: { min: 2.2, target: 4.5, max: 8 },
    energyResponse: 0.3,
    beatSync: 0.7,
    transitionRate: 0.35,
    transitions: { crossfade: 2, fadeBlack: 1.5 },
    transitionLength: 1.4,
    motionIntensity: 0.55,
    zoomIntensity: 0.6,
    rotationIntensity: 0,
    motions: { kenBurns: 4, zoomIn: 2, panLeft: 1.5, panRight: 1.5, driftH: 1 },
    motionEasing: ["linear", "easeInOut"],
    beatFx: {},
    looks: { film: 2, matte: 2, none: 2 },
    clipEffects: {},
    blurFill: 0.7,
    letterbox: 0.3,
    videoSpeed: [1, 1],
    title: { font: "Inter", animation: "fade", weight: 600, uppercase: false, letterSpacing: 0.02 },
  }),
  oneTake: P({
    id: "oneTake",
    name: "One take (uncut)",
    description: "Each video plays in one piece — no chopping. Shakes, zoom punches and flashes hit on the beat; videos change only on a downbeat.",
    accent: "#4fd1c5",
    pace: { min: 2, target: 30, max: 600 },
    energyResponse: 0,
    beatSync: 1,
    transitionRate: 0.9,
    transitions: { zoomBlur: 2, flash: 2, crossfade: 1.5, whipLeft: 1, whipRight: 1, glitch: 0.6 },
    transitionLength: 1,
    motionIntensity: 0.8,
    zoomIntensity: 0.9,
    rotationIntensity: 0,
    motions: { beatPulse: 4, zoomIn: 1, kenBurns: 1.5 },
    motionEasing: ["easeOut", "easeInOut"],
    beatFx: { zoomPunch: 0.4, shake: 0.3, flash: 0.12, rgbSplit: 0.1 },
    looks: { vivid: 2, punch: 1, none: 2 },
    clipEffects: {},
    blurFill: 0.6,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 },
    continuous: true,
  }),
  simple: P({
    id: "simple",
    name: "Simple",
    description: "Your whole video with a song, beat effects and your text. Nothing is cut: you cut by hand if you want to.",
    accent: "#38bdf8",
    pace: { min: 2, target: 30, max: 600 },
    energyResponse: 0,
    beatSync: 1,
    transitionRate: 0,
    transitions: {},
    transitionLength: 1,
    motionIntensity: 0,
    zoomIntensity: 0,
    rotationIntensity: 0,
    motions: {},
    motionEasing: ["easeOut"],
    beatFx: { zoomPunch: 0.6, shake: 0.2, flash: 0.1 },
    looks: { none: 1 },
    clipEffects: {},
    blurFill: 1,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "pop", weight: 800, uppercase: false, letterSpacing: 0 },
    whole: true,
  }),
  random: P({
    id: "random",
    name: "Random Creative",
    description: "A surprise mix — a new creative recipe every generation.",
    accent: "#7c5cff",
    pace: { min: 0.5, target: 1.5, max: 4 },
    energyResponse: 0.6,
    beatSync: 0.9,
    transitionRate: 0.5,
    transitions: {},
    transitionLength: 1,
    motionIntensity: 1,
    zoomIntensity: 1,
    rotationIntensity: 0.5,
    motions: {},
    motionEasing: ["easeInOut", "easeOut", "backOut"],
    beatFx: {},
    looks: {},
    clipEffects: {},
    blurFill: 0.4,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "pop", weight: 900, uppercase: true, letterSpacing: 0.05 },
  }),

  /* ---------------- Reel templates: a style + a cut recipe ---------------- */

  photoDump: P({
    id: "photoDump",
    name: "Photo dump",
    description: "A new photo every beat or two with a small zoom pop, a counter on each shot and a punch on the drop.",
    accent: "#f59e0b",
    pace: { min: 0.35, target: 0.6, max: 1.2 },
    energyResponse: 0.6,
    beatSync: 1,
    transitionRate: 0.2,
    transitions: { flash: 2, zoomIn: 2, whipLeft: 1, whipRight: 1 },
    transitionLength: 0.8,
    motionIntensity: 0.9,
    zoomIntensity: 1,
    rotationIntensity: 0.3,
    motions: { centerZoom: 3, elasticPop: 2, zoomIn: 2, springIn: 1.5, beatPulse: 1 },
    motionEasing: ["easeOut", "backOut"],
    beatFx: { flash: 0.12, zoomPunch: 0.2 },
    looks: { film: 2, vivid: 1.5, warm: 1 },
    clipEffects: {},
    blurFill: 0.7,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Dancing Script", animation: "pop", weight: 700, uppercase: false, letterSpacing: 0 },
    recipe: { intro: [1, 2], main: [1, 2], revealFx: "zoomPunch" },
    textTemplate: "photoDump",
  }),
  beforeAfter: P({
    id: "beforeAfter",
    name: "Before → After",
    description: "Your first photo or video holds until the drop (the “before”), then the rest bursts in on the beat. Put the “before” shot first.",
    accent: "#22c55e",
    pace: { min: 0.4, target: 0.9, max: 2 },
    energyResponse: 0.6,
    beatSync: 1,
    transitionRate: 0.45,
    transitions: { flash: 3, zoomBlur: 3, glitch: 1.5, zoomIn: 2, whipLeft: 1, whipRight: 1 },
    transitionLength: 0.9,
    motionIntensity: 1,
    zoomIntensity: 1.1,
    rotationIntensity: 0.4,
    motions: { kenBurns: 2, zoomIn: 3, centerZoom: 2, beatPulse: 2, elasticPop: 1.5 },
    motionEasing: ["easeOut", "easeInOut"],
    beatFx: { flash: 0.15, zoomPunch: 0.25, shake: 0.1 },
    looks: { vivid: 2, punch: 1.5, none: 1 },
    clipEffects: { motionBlur: 0.3 },
    blurFill: 0.4,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "slideUp", weight: 900, uppercase: false, letterSpacing: 0 },
    recipe: { intro: [8, 16], main: [1, 2], holdIntro: true, revealFx: "flash" },
    textTemplate: "startedGoing",
  }),
  countdownDrop: P({
    id: "countdownDrop",
    name: "3, 2, 1 drop",
    description: "Steady 2-beat cuts while it counts down, then flashes and fast cuts from the drop.",
    accent: "#ef4444",
    pace: { min: 0.35, target: 0.8, max: 1.6 },
    energyResponse: 0.7,
    beatSync: 1,
    transitionRate: 0.5,
    transitions: { zoomBlur: 3, glitch: 2, flash: 2, spin: 1, pushUp: 1 },
    transitionLength: 0.9,
    motionIntensity: 1.1,
    zoomIntensity: 1.2,
    rotationIntensity: 0.6,
    motions: { centerZoom: 3, beatPulse: 3, zoomIn: 2, shake: 1, dynamicScale: 2 },
    motionEasing: ["easeOut", "sharp"],
    beatFx: { flash: 0.25, zoomPunch: 0.3, shake: 0.2 },
    looks: { punch: 2, vivid: 1, noir: 0.5 },
    clipEffects: { motionBlur: 0.4 },
    blurFill: 0.3,
    letterbox: 0,
    videoSpeed: [1, 1.2],
    title: { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 },
    recipe: { intro: [2, 2], main: [1, 2], revealFx: "flash" },
    textTemplate: "countdown",
  }),
  buildUp: P({
    id: "buildUp",
    name: "Wait for it",
    description: "Quick flashing cuts build the tension, then the drop opens into smooth, longer shots.",
    accent: "#a855f7",
    pace: { min: 0.4, target: 1.2, max: 2.5 },
    energyResponse: 0.5,
    beatSync: 1,
    transitionRate: 0.5,
    transitions: { zoomBlur: 3, crossfade: 2, whipLeft: 1.5, whipRight: 1.5, zoomOut: 1.5, blur: 1 },
    transitionLength: 1.1,
    motionIntensity: 0.9,
    zoomIntensity: 1,
    rotationIntensity: 0.3,
    motions: { zoomIn: 3, kenBurns: 2, centerZoom: 2, parallax: 1.5, panLeft: 1, panRight: 1 },
    motionEasing: ["easeOut", "easeInOut"],
    beatFx: { flash: 0.3, strobe: 0.08, zoomPunch: 0.15 },
    looks: { punch: 1.5, tealOrange: 1.5, vivid: 1 },
    clipEffects: {},
    blurFill: 0.4,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Bebas Neue", animation: "tracking", weight: 400, uppercase: true, letterSpacing: 0.12 },
    recipe: { intro: [1, 1], main: [2, 4], revealFx: "zoomPunch", introFx: true },
    textTemplate: "waitForIt",
  }),
  memories: P({
    id: "memories",
    name: "Memories slideshow",
    description: "Slow, soft and nostalgic: one photo per bar or two, gentle zooms, dissolves and a warm film look.",
    accent: "#fb7185",
    pace: { min: 1.6, target: 3.5, max: 7 },
    energyResponse: 0.3,
    beatSync: 1,
    transitionRate: 0.85,
    transitions: { crossfade: 5, fadeWhite: 1.5, blur: 1.5, zoomOut: 0.5 },
    transitionLength: 1.5,
    motionIntensity: 0.6,
    zoomIntensity: 0.7,
    rotationIntensity: 0.1,
    motions: { kenBurns: 4, zoomIn: 2, zoomOut: 2, driftH: 1, parallax: 1 },
    motionEasing: ["easeInOut", "linear"],
    beatFx: {},
    looks: { film: 2, vintage: 2, rose: 1, warm: 1 },
    clipEffects: { glow: 0.25 },
    blurFill: 0.7,
    letterbox: 0,
    videoSpeed: [0.8, 1],
    title: { font: "Dancing Script", animation: "blurIn", weight: 700, uppercase: false, letterSpacing: 0 },
    recipe: { intro: [4, 8], main: [4, 8] },
    textTemplate: "yearRecap",
  }),
  dayInLife: P({
    id: "dayInLife",
    name: "Day in my life",
    description: "Easy-going vlog pacing: 2–4 beat shots, whip pans between moments and sunny colour.",
    accent: "#38bdf8",
    pace: { min: 0.8, target: 1.6, max: 3 },
    energyResponse: 0.5,
    beatSync: 1,
    transitionRate: 0.5,
    transitions: { whipLeft: 3, whipRight: 3, pushLeft: 1.5, pushRight: 1.5, crossfade: 1.5, swipeUp: 1 },
    transitionLength: 1,
    motionIntensity: 0.85,
    zoomIntensity: 0.9,
    rotationIntensity: 0.2,
    motions: { zoomIn: 2, kenBurns: 2, panLeft: 2, panRight: 2, driftH: 1, springIn: 1 },
    motionEasing: ["easeInOut", "easeOut"],
    beatFx: { zoomPunch: 0.08 },
    looks: { warm: 3, vivid: 1, film: 1 },
    clipEffects: { motionBlur: 0.3 },
    blurFill: 0.35,
    letterbox: 0,
    videoSpeed: [1, 1.15],
    title: { font: "Montserrat", animation: "slideUp", weight: 800, uppercase: false, letterSpacing: 0 },
    recipe: { intro: [2, 4], main: [2, 4] },
    textTemplate: "pov",
  }),
  lyricBeat: P({
    id: "lyricBeat",
    name: "Words on the beat",
    description: "Your phrase pops in one big word per beat over calm 2–4 beat shots, so the words stay the star.",
    accent: "#e5e7eb",
    pace: { min: 0.8, target: 1.6, max: 3 },
    energyResponse: 0.4,
    beatSync: 1,
    transitionRate: 0.35,
    transitions: { crossfade: 3, blur: 1.5, zoomIn: 1 },
    transitionLength: 1,
    motionIntensity: 0.6,
    zoomIntensity: 0.7,
    rotationIntensity: 0,
    motions: { kenBurns: 2, zoomIn: 2, driftH: 1.5, driftV: 1 },
    motionEasing: ["easeInOut"],
    beatFx: {},
    looks: { matte: 2, bw: 1, cool: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 },
    recipe: { intro: [2, 4], main: [2, 4] },
    textTemplate: "beatWords",
  }),
  hypeEdit: P({
    id: "hypeEdit",
    name: "Hype edit",
    description: "Maximum energy: a cut on every beat after the drop, shakes, RGB splits and glitch transitions.",
    accent: "#facc15",
    pace: { min: 0.3, target: 0.6, max: 1.2 },
    energyResponse: 0.8,
    beatSync: 1,
    transitionRate: 0.4,
    transitions: { glitch: 3, zoomBlur: 3, spin: 1.5, whipLeft: 1.5, whipRight: 1.5, flash: 2 },
    transitionLength: 0.8,
    motionIntensity: 1.2,
    zoomIntensity: 1.25,
    rotationIntensity: 0.8,
    motions: { shake: 2, beatPulse: 3, centerZoom: 2, dynamicScale: 2, rotate3D: 1, elasticPop: 1.5 },
    motionEasing: ["sharp", "easeOut", "backOut"],
    beatFx: { shake: 0.3, rgbSplit: 0.25, zoomPunch: 0.3, flash: 0.15 },
    looks: { punch: 2, noir: 1, vivid: 1 },
    clipEffects: { motionBlur: 0.5, rgbSplit: 0.15 },
    blurFill: 0.2,
    letterbox: 0,
    videoSpeed: [1, 1.3],
    title: { font: "Anton", animation: "glitch", weight: 400, uppercase: true, letterSpacing: 0.02 },
    recipe: { intro: [1, 2], main: [1, 1], revealFx: "shake", introFx: true },
    textTemplate: "rateThis",
  }),
  slowMo: P({
    id: "slowMo",
    name: "All slow motion",
    description: "Every video plays at half speed with smooth in-between frames, in long shots that change on the beat.",
    accent: "#60a5fa",
    pace: { min: 1.6, target: 2.4, max: 4 },
    energyResponse: 0.2,
    beatSync: 1,
    transitionRate: 0.6,
    transitions: { crossfade: 4, blur: 2, fadeBlack: 1 },
    transitionLength: 1.3,
    motionIntensity: 0.6,
    zoomIntensity: 0.7,
    rotationIntensity: 0,
    motions: { kenBurns: 3, zoomIn: 2, zoomOut: 2, driftH: 1 },
    motionEasing: ["easeInOut"],
    beatFx: {},
    looks: { tealOrange: 2, film: 2, warm: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 1,
    videoSpeed: [1, 1],
    title: { font: "Playfair Display", animation: "tracking", weight: 500, uppercase: true, letterSpacing: 0.2 },
    recipe: { intro: [4, 4], main: [4, 4], speed: { main: ["slowmo"] } },
    textTemplate: "none",
  }),
  velocity: P({
    id: "velocity",
    name: "Velocity: fast, slow, fast",
    description: "Each video rushes in, drops into slow motion on a beat, then speeds up again.",
    accent: "#f43f5e",
    pace: { min: 1.2, target: 2, max: 3 },
    energyResponse: 0.3,
    beatSync: 1,
    transitionRate: 0.4,
    transitions: { zoomBlur: 3, whipLeft: 2, whipRight: 2, flash: 1.5 },
    transitionLength: 0.9,
    motionIntensity: 0.8,
    zoomIntensity: 1,
    rotationIntensity: 0,
    motions: { zoomIn: 3, centerZoom: 2, kenBurns: 1 },
    motionEasing: ["easeInOut"],
    beatFx: { zoomPunch: 0.12 },
    looks: { punch: 2, vivid: 2, tealOrange: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 },
    recipe: { intro: [4, 4], main: [4, 4], revealFx: "zoomPunch", speed: { main: ["ramp"] } },
    textTemplate: "none",
  }),
  beatSwap: P({
    id: "beatSwap",
    name: "Fast, slow beats",
    description: "Inside each video the speed flips with the music: one beat fast, the next in slow motion.",
    accent: "#a78bfa",
    pace: { min: 2, target: 3.5, max: 5 },
    energyResponse: 0.2,
    beatSync: 1,
    transitionRate: 0.35,
    transitions: { flash: 2, zoomBlur: 2, crossfade: 1 },
    transitionLength: 0.9,
    motionIntensity: 0.5,
    zoomIntensity: 0.7,
    rotationIntensity: 0,
    motions: { zoomIn: 2, centerZoom: 1, kenBurns: 1 },
    motionEasing: ["easeInOut"],
    beatFx: {},
    looks: { vivid: 2, punch: 1, film: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "slideUp", weight: 900, uppercase: true, letterSpacing: 0.05 },
    recipe: { intro: [8, 8], main: [8, 8], speed: { main: ["beatSwap"] } },
    textTemplate: "none",
  }),
  slowDrop: P({
    id: "slowDrop",
    name: "Slow on the drop",
    description: "Quick normal-speed shots build up, then everything from the drop plays in slow motion.",
    accent: "#38bdf8",
    pace: { min: 0.6, target: 1.6, max: 3 },
    energyResponse: 0.4,
    beatSync: 1,
    transitionRate: 0.45,
    transitions: { crossfade: 2, flash: 2, zoomIn: 2 },
    transitionLength: 1,
    motionIntensity: 0.9,
    zoomIntensity: 1,
    rotationIntensity: 0,
    motions: { zoomIn: 3, kenBurns: 2, centerZoom: 1.5 },
    motionEasing: ["easeInOut"],
    beatFx: { flash: 0.06 },
    looks: { tealOrange: 2, matte: 1, vivid: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Anton", animation: "pop", weight: 400, uppercase: true, letterSpacing: 0.02 },
    recipe: { intro: [1, 2], main: [4, 4], revealFx: "flash", speed: { intro: ["none"], main: ["slowmo"] } },
    textTemplate: "none",
  }),
  slowMix: P({
    id: "slowMix",
    name: "Slow-motion mix",
    description: "A different move on each video, in turn: slow motion on the hit, all slow, fast-slow-fast and a freeze.",
    accent: "#34d399",
    pace: { min: 1.2, target: 2, max: 3.5 },
    energyResponse: 0.3,
    beatSync: 1,
    transitionRate: 0.45,
    transitions: { whipLeft: 2, whipRight: 2, crossfade: 2, zoomBlur: 1.5, flash: 1 },
    transitionLength: 1,
    motionIntensity: 0.8,
    zoomIntensity: 0.9,
    rotationIntensity: 0,
    motions: { zoomIn: 2, kenBurns: 2, panLeft: 1, panRight: 1 },
    motionEasing: ["easeInOut"],
    beatFx: { zoomPunch: 0.08 },
    looks: { warm: 2, vivid: 1, tealOrange: 1 },
    clipEffects: {},
    blurFill: 0.5,
    letterbox: 0,
    videoSpeed: [1, 1],
    title: { font: "Montserrat", animation: "slideUp", weight: 800, uppercase: true, letterSpacing: 0.05 },
    recipe: { intro: [4, 4], main: [4, 4], speed: { main: ["dropSlow", "slowmo", "ramp", "freeze"] } },
    textTemplate: "none",
  }),
  slowWalk: P({
    id: "slowWalk",
    name: "Slow-mo walk",
    description: "The gym walk-in: normal speed until the drop, then slow motion with a big hit on it, cinema bars, a dark gym look and a freeze to end on.",
    accent: "#ef4444",
    pace: { min: 1.6, target: 2.6, max: 4.5 },
    energyResponse: 0.15,
    beatSync: 1,
    // Few, plain transitions: the walk itself is the show.
    transitionRate: 0.2,
    transitions: { fadeBlack: 2, crossfade: 1 },
    transitionLength: 0.8,
    // Barely any camera move: slow motion with a slow push in.
    motionIntensity: 0.3,
    zoomIntensity: 0.5,
    rotationIntensity: 0,
    motions: { zoomIn: 3, driftV: 1 },
    motionEasing: ["easeInOut"],
    // No random beat effects: one big combo hit on the drop (revealFx) is all it gets.
    beatFx: {},
    looks: { beastMode: 3, gymGritty: 1, monoMuscle: 1 },
    clipEffects: {},
    blurFill: 0.5,
    // Always (vertical reels halve the chance, see gradeClip).
    letterbox: 2,
    videoSpeed: [1, 1],
    title: { font: "Anton", animation: "tracking", weight: 400, uppercase: true, letterSpacing: 0.08 },
    recipe: { intro: [2, 4], main: [4, 8], revealFx: "impact", speed: { intro: ["none"], main: ["dropSlow", "slowmo"], last: "freeze" } },
    textTemplate: "walkIn",
  }),
  travelSlow: P({
    id: "travelSlow",
    name: "Slow-mo travel",
    description: "For trips and walks: normal speed until the drop, then dreamy slow motion with a soft flash, golden colours, cinema bars, the place name on the drop and a freeze to end on.",
    accent: "#f59e0b",
    pace: { min: 1.8, target: 2.8, max: 4.8 },
    energyResponse: 0.15,
    beatSync: 1,
    // Soft, filmic joins: the places are the show.
    transitionRate: 0.35,
    transitions: { crossfade: 3, fadeWhite: 1, zoomBlur: 1 },
    transitionLength: 0.9,
    // A gentle drift or push in, like a gimbal shot.
    motionIntensity: 0.35,
    zoomIntensity: 0.45,
    rotationIntensity: 0,
    motions: { zoomIn: 2, driftH: 2, kenBurns: 1 },
    motionEasing: ["easeInOut"],
    // No random beat effects: one soft flash where the slow motion starts.
    beatFx: {},
    looks: { warm: 3, tealOrange: 2, film: 1 },
    clipEffects: {},
    blurFill: 0.6,
    // Always (vertical reels halve the chance, see gradeClip).
    letterbox: 2,
    videoSpeed: [1, 1],
    title: { font: "Playfair Display", animation: "tracking", weight: 600, uppercase: true, letterSpacing: 0.18 },
    recipe: { intro: [2, 4], main: [4, 8], revealFx: "flash", speed: { intro: ["none"], main: ["dropSlow", "slowmo", "ramp"], last: "freeze" } },
    textTemplate: "travelPlace",
  }),
};

export const STYLE_IDS = Object.keys(STYLES) as BuiltinStyleId[];
/** Plain styles (pacing, motion, colour). */
export const PLAIN_STYLE_IDS = STYLE_IDS.filter((id) => !STYLES[id].recipe && !STYLES[id].whole);
/** Reel templates (a style plus a cut recipe and matching text). */
export const TEMPLATE_IDS = STYLE_IDS.filter((id) => !!STYLES[id].recipe);
/** Templates built around slow motion: every video gets a speed edit on the beat. */
export const SLOW_TEMPLATE_IDS = TEMPLATE_IDS.filter((id) => !!STYLES[id].recipe!.speed);

/* ------------------------------------------------------------------ */
/* The user's own templates                                            */
/* ------------------------------------------------------------------ */

export function isUserStyleId(id: string | null | undefined): id is UserStyleId {
  return typeof id === "string" && id.startsWith("my-");
}

/** Templates made on this device, registered by the app when it loads them (user-templates.ts). */
const userStyles = new Map<string, StylePreset>();

export function setUserStyles(list: StylePreset[]): void {
  userStyles.clear();
  for (const s of list) if (isUserStyleId(s.id)) userStyles.set(s.id, s);
}

/** A built-in style, the project's copy of a user template, or a saved user template. */
export function findStyle(id: string | null | undefined, custom?: StylePreset | null): StylePreset | null {
  if (!id) return null;
  if (id in STYLES) return STYLES[id as BuiltinStyleId];
  if (!isUserStyleId(id)) return null;
  if (custom && custom.id === id) return custom;
  return userStyles.get(id) ?? null;
}

/** Like findStyle, but never empty: a template deleted from this phone shows as such. */
export function styleOf(id: StyleId, custom?: StylePreset | null): StylePreset {
  return findStyle(id, custom) ?? { ...STYLES.trending, id, name: "Deleted template", description: "This template is no longer on this device." };
}

/**
 * Reference templates follow the user's song in beats. When that song is much slower or faster
 * than the reference (beyond about ×0.7 or ×1.4), count the shots in half or double time, so a
 * cut every 2 beats at 128 BPM stays about as quick on a 64 BPM song.
 */
export function fitToTempo(style: StylePreset, songBpm: number): StylePreset {
  const r = style.recipe;
  if (!r?.refBpm || !(songBpm > 0)) return style;
  const factor = Math.pow(2, Math.max(-2, Math.min(2, Math.round(Math.log2(songBpm / r.refBpm)))));
  if (factor === 1) return style;
  // Whole beats stay whole unless the template already used half beats.
  const step = [...r.intro, ...r.main, ...(r.pattern?.intro ?? []), ...(r.pattern?.main ?? [])].some((v) => v % 1 !== 0) || factor < 1 ? 0.5 : 1;
  const q = (v: number) => Math.max(step, Math.round((v * factor) / step) * step);
  const scale = ([a, b]: [number, number]): [number, number] => {
    const lo = q(a);
    return [lo, Math.max(lo, q(b))];
  };
  const pattern = r.pattern ? { intro: r.pattern.intro.map(q), main: r.pattern.main.map(q) } : undefined;
  return { ...style, recipe: { ...r, intro: scale(r.intro), main: scale(r.main), ...(pattern ? { pattern } : {}) } };
}

/**
 * Choose a style or template. A template brings its own text template, unless the user already
 * picked a different one by hand (anything other than "none" or another template's suggestion).
 */
export function applyStyleChoice(
  style: { presetId: StyleId | "auto"; textTemplate: string; custom?: StylePreset | null; autoSpeed?: boolean; reelLength?: number | "full" },
  id: StyleId | "auto",
): void {
  const prev = style.presetId !== "auto" ? findStyle(style.presetId, style.custom)?.textTemplate : undefined;
  const ownChoice = style.textTemplate && style.textTemplate !== "none" && style.textTemplate !== prev;
  const next = id !== "auto" ? findStyle(id, style.custom) : null;
  style.presetId = id;
  // A slow-motion template is chosen for its speed: an earlier "speed edits off" doesn't carry over.
  if (next?.recipe?.speed) delete style.autoSpeed;
  // Keep a copy of the user's own template inside the project.
  style.custom = isUserStyleId(id) && next ? structuredClone(next) : null;
  if (ownChoice) return;
  style.textTemplate = next?.textTemplate || "none";
  // A template copied from a reel starts at that reel's length (all its shots, no more).
  const reel = id !== "auto" ? findStyle(id, style.custom)?.cues?.duration : undefined;
  if (reel && style.reelLength != null) style.reelLength = Math.round(reel);
}

const ALL_TRANSITIONS: TransitionType[] = [
  "crossfade", "fadeBlack", "fadeWhite", "zoomIn", "zoomOut", "zoomBlur", "spin", "swipeLeft", "swipeRight", "swipeUp",
  "pushLeft", "pushRight", "pushUp", "whipLeft", "whipRight", "flash", "glitch", "blur", "directionalBlur", "motion",
  "rotate", "flip3D", "iris", "slideLeft", "slideRight",
];
const ALL_MOTIONS: MotionPreset[] = [
  "zoomIn", "zoomOut", "rotateCW", "rotateCCW", "driftH", "driftV", "panLeft", "panRight", "panUp", "panDown",
  "centerZoom", "dynamicScale", "shake", "bounce", "tilt", "perspective", "rotate3D", "parallax", "elasticPop",
  "springIn", "kenBurns", "beatPulse",
];
const ALL_LOOKS: LookId[] = ["tealOrange", "warm", "cool", "vintage", "bw", "noir", "vivid", "matte", "gold", "rose", "punch", "film"];

/** Random Creative: invent a coherent recipe from the seed. */
function randomRecipe(rng: Rng): StylePreset {
  const base = STYLES.random;
  const energy = rng.next(); // 0 calm … 1 wild
  const target = 3.6 - energy * 2.8;
  const pickSome = <T extends string>(all: T[], n: number) => {
    const out: Partial<Record<T, number>> = {};
    for (const k of rng.shuffle(all).slice(0, n)) out[k] = rng.range(0.5, 3);
    return out;
  };
  const fxKinds: FxKind[] = ["flash", "zoomPunch", "shake", "rgbSplit", "blurPulse"];
  const beatFx: Partial<Record<FxKind, number>> = {};
  if (energy > 0.35) for (const k of rng.shuffle(fxKinds).slice(0, rng.int(1, 3))) beatFx[k] = rng.range(0.08, 0.3) * energy;
  return {
    ...base,
    pace: { min: Math.max(0.3, target * 0.45), target, max: target * 2.1 },
    energyResponse: 0.4 + energy * 0.5,
    transitionRate: rng.range(0.35, 0.75),
    transitions: pickSome(ALL_TRANSITIONS, rng.int(4, 7)),
    transitionLength: rng.range(0.8, 1.4),
    motionIntensity: 0.6 + energy * 0.7,
    motions: pickSome(ALL_MOTIONS, rng.int(4, 7)),
    beatFx,
    looks: { [rng.pick(ALL_LOOKS)]: 1 } as Partial<Record<LookId, number>>,
    clipEffects: energy > 0.6 ? { motionBlur: 0.4 } : {},
    blurFill: rng.range(0.2, 0.7),
    letterbox: rng.chance(0.2) ? 0.7 : 0,
  };
}

/** Resolve a style for a generation: applies seed-based jitter so no two reels are identical. */
export function resolveStyle(id: StyleId, seed: string, custom?: StylePreset | null): StylePreset {
  const rng = new Rng(`${seed}::style`);
  if (id === "random") return randomRecipe(rng);
  const s = styleOf(id, custom);
  const j = (v: number, spread = 0.12) => rng.jitter(v, spread);
  return {
    ...s,
    pace: { min: s.pace.min, target: j(s.pace.target, 0.15), max: s.pace.max },
    transitionRate: Math.min(0.95, j(s.transitionRate)),
    motionIntensity: j(s.motionIntensity),
    transitionLength: j(s.transitionLength),
  };
}

/**
 * Styles that suit this music, best first, all different: used to offer a few styles to compare.
 * The first one is what Auto would choose.
 */
export function styleCandidates(bpm: number, meanEnergy: number, seed: string): StyleId[] {
  const rng = new Rng(`${seed}::candidates`);
  const fits: StyleId[] = !bpm
    ? ["trending", "cinematic", "travel"]
    : bpm >= 135 || (bpm >= 120 && meanEnergy > 0.62)
      ? ["dynamic", "fitness", "trending"]
      : bpm >= 108
        ? ["trending", "travel", "fashion"]
        : bpm < 85
          ? ["cinematic", "romantic", "luxury"]
          : ["travel", "luxury", "cinematic", "trending"];
  // One take and the templates are deliberate choices (they change what the edit is), never offered unasked.
  const rest = rng.shuffle(PLAIN_STYLE_IDS.filter((s) => s !== "random" && s !== "oneTake" && !fits.includes(s)));
  const order = [autoStyle(bpm, meanEnergy, seed), ...rng.shuffle(fits), ...rest];
  return order.filter((s, i) => order.indexOf(s) === i);
}

/** Whether the chosen template keeps every video whole ("Simple"): nothing is cut by auto-edit. */
export function keepsWhole(style: { presetId: StyleId | "auto"; custom?: StylePreset | null }): boolean {
  return style.presetId !== "auto" && !!findStyle(style.presetId, style.custom)?.whole;
}

/** "Auto": pick a style from the music's tempo and energy. */
export function autoStyle(bpm: number, meanEnergy: number, seed: string): StyleId {
  const rng = new Rng(`${seed}::auto`);
  if (!bpm) return rng.pick(["trending", "cinematic", "travel"] as StyleId[]);
  if (bpm >= 135 || (bpm >= 120 && meanEnergy > 0.62)) return rng.pick(["dynamic", "fitness", "trending"] as StyleId[]);
  if (bpm >= 108) return rng.pick(["trending", "travel", "fashion"] as StyleId[]);
  if (bpm < 85) return rng.pick(["cinematic", "romantic", "luxury"] as StyleId[]);
  return rng.pick(["travel", "luxury", "cinematic", "trending"] as StyleId[]);
}
