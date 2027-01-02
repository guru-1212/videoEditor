/**
 * "Beat Steps" reels: only a song is needed. A glowing ball falls from step to step and lands on one for
 * every beat; the song's words can be on the steps, it bursts at the drop, and at the end the steps turn
 * into a heart, a name, a logo…
 *
 * This file turns the song into landings (`songOf`) and makes the reel. Where the ball is at each moment
 * is in beat-steps-path.ts, the drawing in beat-steps-draw.ts. Pure.
 */
import { encodeLevels } from "./ai-talk";
import { DRAWN_SETS, newArt } from "./beat-steps-art";
import { BALL_COLORS } from "./beat-steps-ball";
import { type FigureInfo, FIGURES, figureOf, newToys, roomForToys, toysOf, wearOf } from "./beat-steps-figures";
import { heavyLevels, heavyOf, heavyWeight, knowsPitch, LINE_MIN, ROLL } from "./beat-steps-heavy";
import { ONLY_3D } from "./beat-steps-3d";
import { endingTime, goesUp, QUIET } from "./beat-steps-path";
import { STEPS_SEED } from "./beat-steps-scene";
import { beatDb } from "./beat-recipe";
import { validCut } from "./cuts";
import { chooseSongWindow, type GenerateOptions, type GenerateResult } from "./generator";
import { makeClip, meanEnergy, syntheticBeats, TRACK_IDS } from "./project";
import { BASE_TEXT } from "./text-templates";
import { ASPECT_RATIOS, DEFAULT_TRANSFORM, type Asset, type BeatAnalysis, type BeatMarker, type BeatStepsLook, type BeatStepsSetup, type BeatStepsSong, type Clip, type Project, type StepHit, type StepsCamera, type StepsKind, type StepsOn, type StepsRail, type StepsWay } from "./types";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/* ------------------------------------------------------------------ */
/* Looks                                                               */
/* ------------------------------------------------------------------ */

export const STEP_COLORS: { id: string; name: string; colors: string[] }[] = [
  { id: "cool", name: "Cool", colors: ["#6fbfe6", "#7f8cf0", "#62cdb6", "#b49ae6"] },
  { id: "play", name: "Playful", colors: ["#f2cf45", "#4a7dff", "#45d17c", "#c565f0", "#ff7454"] },
  { id: "calm", name: "Calm", colors: ["#8fd3ff", "#b9a6ff", "#8ff0d0", "#ffd3a1", "#ff9fb8"] },
  { id: "night", name: "Night", colors: ["#35e0ff", "#8a6bff", "#ff3fa4", "#ffa03c"] },
  { id: "candy", name: "Candy", colors: ["#ff6fb5", "#ffd166", "#5ce1e6", "#b388ff"] },
  { id: "gold", name: "Gold", colors: ["#ffc24d", "#fff0c2", "#ff9d3c"] },
  { id: "fire", name: "Fire", colors: ["#ff4a2e", "#ff8c2e", "#ffd23c"] },
  { id: "ice", name: "Ice", colors: ["#7fe3ff", "#4f8bff", "#c9f2ff"] },
  { id: "love", name: "Love", colors: ["#ff4d7e", "#ff86b8", "#c04dff"] },
  { id: "forest", name: "Forest", colors: ["#4dffc3", "#9dff5a", "#2ec8a0"] },
  { id: "white", name: "White", colors: ["#e9edff", "#aeb8e8"] },
  { id: "rainbow", name: "Rainbow", colors: ["#ff4a6a", "#ffb02e", "#3fe07a", "#35b8ff", "#a45cff"] },
];

/** The colours of a set in the list above. */
const tones = (id: string) => STEP_COLORS.find((c) => c.id === id)!.colors;

/** Everything starts soft and cool: less glow, a smaller ball. The sliders go up from there. */
const BASE: BeatStepsLook = {
  style: "3d",
  soft: true,
  camera: "tilt",
  rail: "ladder",
  mood: "none",
  decor: false,
  ball: "chrome",
  ballColors: BALL_COLORS.chrome,
  ballSize: 0.85,
  ballGlow: 0.5,
  trail: 0.55,
  photo: null,
  step: "chrome",
  way: "mix",
  colors: tones("cool"),
  glow: 0.68,
  hits: ["light", "sparks"],
  power: 0.6,
  wall: "plain",
  wallColor: "#66749a",
  dropColor: "#ff4fa0",
  bright: 0.42,
  burst: true,
  words: true,
  ending: "heart",
  name: "",
  nameGrid: null,
  logoGrid: null,
  loop: true,
  there: true,
};

const SOFT_RAINBOW = ["#f08aa8", "#f0cf85", "#7fd0b0", "#7fb8e8", "#b49ae6"];

/**
 * Ready looks in 3D: one tap sets the ball, the steps, the hits, the wall, the camera and the colours.
 * What is written (name, logo, words) stays.
 */
export const STEP_LOOKS: { id: string; name: string; look: Partial<BeatStepsLook> }[] = [
  { id: "toys", name: "Toy cricketers", look: { ball: "cricket", ballColors: BALL_COLORS.cricket, ballGlow: 0.1, trail: 0.2, step: "toy", rail: "curve", camera: "front", colors: ["#ff9a4a", "#43c9b8", "#9a86f0", "#f2c14e"], hits: ["light"], power: 0.5, wall: "smooth", wallColor: "#56556c", bright: 0.36, glow: 0.55 } },
  { id: "tubes", name: "Light tubes", look: { ball: "gem", ballColors: BALL_COLORS.gem, step: "tube", rail: "pins", camera: "wide", colors: tones("play"), hits: ["light"], wallColor: "#6c748a", bright: 0.43, art: newArt("pets") } },
  { id: "calm", name: "Calm tubes", look: { ball: "gem", ballColors: ["#c98a3a", "#ffc873", "#fff3dc"], step: "tube", rail: "pins", camera: "wide", colors: tones("calm"), hits: ["light"], wallColor: "#56668e", bright: 0.41, glow: 0.58, art: newArt("love") } },
  { id: "updown", name: "Up & down", look: { ball: "cricket", ballColors: BALL_COLORS.cricket, ballGlow: 0.1, trail: 0, step: "tile", way: "updown", rail: "curve", camera: "high", colors: ["#ffa21a"], tile: { dark: ["#7a140c", "#6e3212", "#1c0c0c"], shine: "#ff5a1e", metal: "#8a4a2a" }, hits: ["light"], wall: "smooth", wallColor: "#8f6548", glow: 0.55 } },
  { id: "updowncool", name: "Up & down, cool", look: { ball: "cricket", ballColors: BALL_COLORS.cricket, ballGlow: 0.1, trail: 0, step: "tile", way: "updown", rail: "curve", camera: "high", colors: ["#8fc4ff", "#a9a2ff", "#8fe0cc"], tile: { dark: ["#1d2c50", "#16343c", "#10131f"], shine: "#4a78e0", metal: "#8e99b3" }, hits: ["light"], wall: "smooth", wallColor: "#56658a", glow: 0.55 } },
  { id: "plates", name: "Curved plates", look: { ball: "swirl", ballColors: ["#2f6dff", "#43e0d2", "#ffd84a"], ballGlow: 0.28, trail: 0.1, step: "plate", rail: "curve", camera: "deep", colors: ["#c94fd8", "#45c45a", "#e0cf45", "#4f5ae0", "#e0a05a"], hits: ["light"], wall: "smooth", wallColor: "#5a5c64", bright: 0.3, glow: 0.5 } },
  { id: "chrome", name: "Chrome", look: {} },
  { id: "stage", name: "On stage", look: { ball: "gold", ballColors: BALL_COLORS.gold, step: "band", colors: ["#f08ab4", "#f0d080", "#7fd6da", "#b49ae6"], hits: ["light", "sparks", "notes"], wall: "curtain", wallColor: "#7a2440", bright: 0.42, decor: true, ending: "note" } },
  { id: "neon", name: "Neon night", look: { ball: "lightning", ballColors: BALL_COLORS.lightning, step: "neon", rail: "pipe", hits: ["light", "sparks", "lightning"], wall: "grid", wallColor: "#4a5fb0", bright: 0.36 } },
  { id: "hearts", name: "Sweet hearts", look: { ball: "rainbow", ballColors: ["#f08aa8", "#f0cf85", "#7fb8e8"], step: "rainbow", colors: SOFT_RAINBOW, hits: ["light", "sparks", "notes"], wall: "hearts", wallColor: "#4f9fb0", dropColor: "#c07ab0", bright: 0.5 } },
  { id: "home", name: "Cosy home", look: { ball: "gold", ballColors: BALL_COLORS.gold, step: "wood", colors: ["#e0a98a", "#e6cf9a", "#8fc4c8", "#b0a0d8"], wall: "brick", wallColor: "#9a6e5c", bright: 0.46, decor: true, mood: "dust", ending: "star" } },
  { id: "winter", name: "Winter night", look: { ball: "pearl", ballColors: BALL_COLORS.pearl, step: "crystal", colors: ["#9fdcf0", "#7f9cf0", "#cfeaf6"], wallColor: "#55689c", bright: 0.4, decor: true, mood: "snow", ending: "star" } },
  { id: "night", name: "Night glass", look: { ball: "swirl", ballColors: BALL_COLORS.swirl, step: "glass", wallColor: "#6470ac", bright: 0.32, mood: "none" } },
  { id: "piano", name: "Piano", look: { step: "piano", colors: ["#e88aae", "#f0a8c4", "#b48af0"], hits: ["light", "sparks", "notes"], wallColor: "#5a628c", bright: 0.38, ending: "note" } },
  { id: "drums", name: "Drums", look: { ball: "disco", ballColors: BALL_COLORS.disco, step: "drum", colors: SOFT_RAINBOW, hits: ["light", "sparks", "waves"], wall: "brick", wallColor: "#7078a0", bright: 0.42, mood: "confetti", ending: "star" } },
  { id: "love", name: "Love", look: { ball: "pearl", ballColors: ["#ffd9ec", "#e88ab8", "#ffffff"], step: "glass", colors: ["#e88aae", "#b49ae6", "#8fb4f0"], hits: ["light", "sparks", "waves"], wall: "color", wallColor: "#6a4a86", dropColor: "#a04f86", bright: 0.42, mood: "petals", camera: "swing" } },
  { id: "gold", name: "Gold party", look: { ball: "gold", ballColors: BALL_COLORS.gold, step: "chrome", colors: ["#e8c070", "#f2e4c0", "#d8a060"], hits: ["light", "sparks", "waves"], wallColor: "#5a5048", dropColor: "#c89040", bright: 0.42, mood: "confetti", ending: "star" } },
  { id: "fire", name: "Fire", look: { ball: "fire", ballColors: BALL_COLORS.fire, step: "chrome", colors: ["#e8705a", "#eba060", "#f0cf7a"], hits: ["light", "sparks", "break"], rail: "pipe", wall: "brick", wallColor: "#5c5260", dropColor: "#c8603c", bright: 0.34, ending: "star" } },
  { id: "bubble", name: "Bubble pop", look: { ball: "bubble", ballColors: BALL_COLORS.bubble, step: "bars", colors: SOFT_RAINBOW, hits: ["light", "sparks", "notes"], wall: "color", wallColor: "#4a86b8", dropColor: "#a878b8", bright: 0.48, mood: "bubbles", camera: "front" } },
  { id: "sky", name: "Among the stars", look: { ball: "ice", ballColors: BALL_COLORS.ice, step: "glass", rail: "pipe", wall: "sky", wallColor: "#3a3f8a", bright: 0.4, camera: "swing", ending: "star" } },
  { id: "holi", name: "Holi", look: { ball: "rainbow", ballColors: BALL_COLORS.rainbow, step: "rainbow", colors: SOFT_RAINBOW, hits: ["light", "powder", "sparks"], wallColor: "#767a9c", bright: 0.46 } },
  { id: "guitar", name: "Guitar café", look: { ball: "chrome", step: "guitar", colors: ["#c8845c", "#dcae74", "#a06a50", "#cf7a6a"], hits: ["light", "sparks", "notes"], wall: "wood", wallColor: "#8a6a50", bright: 0.44, decor: true, mood: "dust", ending: "note" } },
];

/** The flat look the "Glow" style starts from. */
const FLAT: Partial<BeatStepsLook> = { style: "glow", ball: "swirl", ballColors: BALL_COLORS.swirl, step: "glass", wallColor: "#8088cc", bright: 0.35 };

/** Ready looks of the flat "Glow" style. */
export const GLOW_LOOKS: { id: string; name: string; look: Partial<BeatStepsLook> }[] = [
  { id: "night", name: "Night glass", look: { bright: 0.35 } },
  { id: "neon", name: "Neon", look: { ball: "lightning", ballColors: BALL_COLORS.lightning, step: "neon", hits: ["light", "sparks", "lightning"], wallColor: "#6d6fb0", bright: 0.25 } },
  { id: "fire", name: "Fire", look: { ball: "fire", ballColors: BALL_COLORS.fire, colors: tones("fire"), hits: ["light", "sparks", "break"], wall: "brick", wallColor: "#a08a86", dropColor: "#ff5a2a", ending: "star" } },
  { id: "gold", name: "Gold party", look: { ball: "disco", ballColors: BALL_COLORS.disco, step: "disc", colors: tones("gold"), hits: ["light", "sparks", "waves"], wallColor: "#a8946e", dropColor: "#ffb02e", ending: "star" } },
  { id: "piano", name: "Piano", look: { step: "piano", colors: tones("love"), hits: ["light", "sparks"], bright: 0.3, ending: "note" } },
  { id: "love", name: "Love", look: { ballColors: ["#7a0f4a", "#ff7ab8", "#ffd0e4"], colors: tones("love"), hits: ["light", "sparks", "waves"], wall: "color", wallColor: "#7a2a6a", dropColor: "#ff3f7e" } },
  { id: "holi", name: "Holi", look: { ballColors: ["#3a1a8a", "#ffd166", "#ff5fb0"], colors: tones("candy"), hits: ["light", "powder", "sparks"] } },
  { id: "ice", name: "Ice sky", look: { ball: "ice", ballColors: BALL_COLORS.ice, step: "crystal", colors: tones("ice"), hits: ["light", "sparks", "break"], wall: "sky", wallColor: "#3a3f9a", ending: "star" } },
  { id: "laser", name: "DJ laser", look: { ball: "lightning", ballColors: ["#120a3a", "#35e0ff", "#ffffff"], step: "laser", hits: ["light", "waves", "lightning"], bright: 0.2 } },
];

export const looksOf = (style: BeatStepsLook["style"]) => (style === "3d" ? STEP_LOOKS : GLOW_LOOKS);

/** The way the user has chosen for the ball, also while a ready look's "up and down" takes its place. */
export const ownWay = (l: BeatStepsLook): StepsWay => (l.way === "updown" ? (l.wayWas ?? "updown") : l.way) ?? "mix";
/** As a ready look brings it: the next look takes it away again. */
const upDown = (l: BeatStepsLook): Partial<BeatStepsLook> => ({ way: "updown", wayWas: ownWay(l) });

/** The camera and the rail every kind of step is seen best with. */
export const viewOf = (step: StepsKind, up: boolean): { camera: StepsCamera; rail: StepsRail } =>
  step === "toy" ? { camera: "front", rail: "curve" } : step === "tube" ? { camera: "wide", rail: up ? "curve" : "pins" } : step === "plate" ? { camera: "deep", rail: "curve" } : up ? { camera: "high", rail: "curve" } : { camera: "tilt", rail: "ladder" };
/** Whether the ball goes up and down here as soon as it is drawn in 3D. */
const ups = (l: BeatStepsLook) => goesUp({ ...l, style: "3d" });
/**
 * After another step, another way, or an idea (two balls, tower…) switched on or off: the camera and the rail that suit it.
 * What the user has set differently stays; only tubes and plates always get theirs, they stand too deep for the others.
 */
export function fitView(was: BeatStepsLook, now: BeatStepsLook): Partial<BeatStepsLook> {
  if (was.step === now.step && ups(was) === ups(now)) return {};
  // (Until 1.0.72 small tiles had theirs whichever way the ball went.)
  const usual = [viewOf(was.step, ups(was)), ...(was.step === "tile" ? [viewOf("tile", true)] : [])];
  const to = viewOf(now.step, ups(now));
  const must = was.step !== now.step && (now.step === "tube" || now.step === "plate");
  const fits = (key: "camera" | "rail", none: string) => (now[key] ?? none) === (was[key] ?? none) && (must || usual.some((v) => v[key] === (was[key] ?? none)));
  return { ...(fits("camera", "tilt") && { camera: to.camera }), ...(fits("rail", "ladder") && { rail: to.rail }) };
}
const withView = (l: BeatStepsLook, patch: Partial<BeatStepsLook>): Partial<BeatStepsLook> => ({ ...patch, ...fitView(l, { ...l, ...patch }), there: true });
/** The steps stand in other places now: then they stand there from the start, also in an older reel. */
export const moved = (was: BeatStepsLook, now: BeatStepsLook) => was.step !== now.step || was.way !== now.way || !!was.almost !== !!now.almost || (["pair", "floor", "hidden", "place"] as const).some((k) => !!was[k]?.on !== !!now[k]?.on);
/**
 * Another kind of step: the ball's way stays, up and down too. What exists only in 3D switches over. (Two balls, the
 * tower, the hidden picture, the user's own place and the near fall stay on, too: figures give way to wooden steps there, see drawnLook.)
 */
export const withStep = (l: BeatStepsLook, step: StepsKind) => withView(l, { step, ...(ONLY_3D(step) && { style: "3d" }), ...(step === "toy" && { toys: l.toys ?? newToys() }) });
/** Another figure. Its own colours are there again when the user comes back to it. */
export const withFigure = (l: BeatStepsLook, figure: string): Partial<BeatStepsLook> => ({ toys: { ...(l.toys ?? newToys()), figure } });
/** Other colours for the figure that is chosen: `wear` is put on, null takes its own colours again. */
export function withWear(l: BeatStepsLook, wear: Record<string, string | undefined> | null): Partial<BeatStepsLook> {
  const toys = l.toys ?? newToys();
  // (One from a newer version is drawn as the first one: then the colours are that one's.)
  const { id } = figureOf(toys.figure);
  const now = Object.fromEntries(Object.entries({ ...toys.wear?.[id], ...wear }).filter((x): x is [string, string] => x[1] != null));
  return { toys: { ...toys, figure: id, wear: { ...toys.wear, [id]: wear ? now : {} } } };
}
/** One of the figure's ready colours. Which hat it wears stays, unless the set has one of its own. */
export function withSet(l: BeatStepsLook, set: FigureInfo["sets"][number]): Partial<BeatStepsLook> {
  const { variant } = wearOf(l.toys);
  return withWear({ ...l, ...withWear(l, null) }, { ...(variant && { variant }), ...set.wear });
}
/** Which of them it has on now, or -1. */
export function setNow(l: BeatStepsLook): number {
  const figure = figureOf(l.toys?.figure);
  const key = ({ variant: _hat, ...wear }: Readonly<Record<string, string | undefined>>) => JSON.stringify(Object.entries(wear).sort());
  const now = key(wearOf(l.toys, figure));
  return figure.sets.findIndex((s) => key(s.wear) === now);
}
/** Light tubes in the calm colours are a choice of their own. */
export const calmTubes = (l: BeatStepsLook) => l.step === "tube" && l.colors.join() === tones("calm").join();
export function withTubes(l: BeatStepsLook, calm: boolean): Partial<BeatStepsLook> {
  const isCalm = l.colors.join() === tones("calm").join();
  return { ...withStep(l, "tube"), ...(calm !== isCalm && { colors: [...tones(calm ? "calm" : "play")], ...(l.tile && { tile: null }) }) };
}
/** Another way of the ball, chosen by the user: every ready look keeps it. */
export const withWay = (l: BeatStepsLook, way: StepsWay) => withView(l, { way, wayWas: undefined, ...(way === "updown" && { style: "3d" }) });
/** With the user's own "up and down" a look is seen the way that suits it. */
const seenUp = (l: BeatStepsLook): BeatStepsLook => (ups(l) ? { ...l, ...viewOf(l.step, true) } : l);

/** What a ready look (or "Surprise me") never changes: the user's own words and pictures. */
const own = (l: BeatStepsLook): Partial<BeatStepsLook> => ({ words: l.words, name: l.name, nameGrid: l.nameGrid, logoGrid: l.logoGrid, photo: l.photo, loop: l.loop, burst: l.burst, ballSize: l.ballSize, shift: l.shift, way: ownWay(l), style: l.style ?? "glow", hidden: l.hidden, floor: l.floor, almost: l.almost, pair: l.pair, place: l.place, ...(l.toys && { toys: l.toys }), ...(l.sign && { sign: l.sign }), ...(l.zoom != null && { zoom: l.zoom }) });
/** The user's own photos and 3D things on the wall stay there; ready drawings belong to the look. */
const artFor = (l: BeatStepsLook, next: BeatStepsLook["art"]): Partial<BeatStepsLook> => (l.art?.set === "objects" ? { art: { ...l.art, on: l.art.on || !!next || l.wall === "smooth" } } : { art: next ? { ...next, photos: l.art?.photos ?? [], ...(l.art?.set === "mine" && l.art.photos.length > 0 && { set: "mine" }) } : l.art ? { ...l.art, on: l.art.on && l.art.photos.length > 0 } : null });
/** Nothing hangs on the smooth wall; the user's photos are kept for the other ones. */
export const bare = (l: BeatStepsLook): Partial<BeatStepsLook> => ({ art: l.art ? { ...l.art, on: false } : null });
/** Of two people on two balls the first one stays as well. */
const firstOfTwo = (l: BeatStepsLook): Partial<BeatStepsLook> => (l.pair?.on && l.ball === "photo" ? { ball: l.ball, ballColors: l.ballColors } : {});

export function withPreset(look: BeatStepsLook, id: string): BeatStepsLook {
  const p = looksOf(look.style).find((x) => x.id === id);
  if (!p) return look;
  const next = seenUp({ ...BASE, ...(look.style !== "3d" && FLAT), ...p.look, ...own(look), ...(p.look.way === "updown" && upDown(look)), ...(p.look.step === "toy" && { toys: look.toys ?? newToys() }), ...artFor(look, p.look.art), ...(p.look.wall === "smooth" && bare(look)), ...firstOfTwo(look) });
  // The user's own words or picture at the end stay the end.
  if ((look.ending === "name" && look.name.trim()) || (look.ending === "logo" && look.logoGrid)) next.ending = look.ending;
  if (look.ending === "none") next.ending = "none";
  return next;
}

/** What each 3D wall looks best with. */
const ROOMS: { wall: BeatStepsLook["wall"]; colors: string[]; bright: number; moods: NonNullable<BeatStepsLook["mood"]>[]; decor?: boolean }[] = [
  { wall: "plain", colors: ["#66749a", "#55689c", "#8a88a8", "#5f7a78"], bright: 0.42, moods: ["none", "dust", "snow", "petals"], decor: true },
  { wall: "color", colors: ["#a05a78", "#4a86b8", "#6a5ab0", "#3f8a82", "#a8765a"], bright: 0.46, moods: ["none", "bubbles", "confetti", "petals"] },
  { wall: "brick", colors: ["#9a6e5c", "#7078a0", "#5c5260"], bright: 0.44, moods: ["none", "dust", "snow", "confetti"], decor: true },
  { wall: "wood", colors: ["#8a6a50", "#6e5648"], bright: 0.44, moods: ["none", "dust"], decor: true },
  { wall: "hearts", colors: ["#4f9fb0", "#a86a98", "#5a82c0"], bright: 0.5, moods: ["none", "petals", "confetti"] },
  { wall: "curtain", colors: ["#7a2440", "#4a2a80", "#1f4f78"], bright: 0.42, moods: ["none", "confetti"], decor: true },
  { wall: "grid", colors: ["#4a5fb0", "#3a8aa8", "#8a4a90"], bright: 0.36, moods: ["none", "rain"] },
  { wall: "sky", colors: ["#3a3f8a", "#4a2f70"], bright: 0.38, moods: ["none", "dust"] },
];

/** A new mix of everything that goes together. `pick`: a random number 0..1. */
export function surprise(look: BeatStepsLook, pick: () => number): BeatStepsLook {
  const one = <T,>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(pick() * list.length))];
  const ending = look.ending === "name" || look.ending === "logo" || look.ending === "none" ? look.ending : one(["heart", "star", "note"] as const);
  const kept = own(look);
  const set = one(STEP_COLORS).colors;
  if (look.style === "3d") {
    const room = one(ROOMS);
    const ball = one(["chrome", "gold", "rainbow", "bubble", "pearl", "gem", "cricket", "swirl", "lightning", "fire", "ice", "disco"] as const);
    const art = artFor(look, pick() > 0.6 && room.wall !== "sky" ? newArt(one(DRAWN_SETS)) : null);
    // Between light tubes: a plain wall, and the camera that sees deep into them.
    const plain = room.wall === "plain" || room.wall === "color";
    // Figures that hit the ball.
    if (plain && roomForToys(look) && pick() > 0.72) {
      const figure = one(FIGURES).id;
      return { ...BASE, ...kept, ball: "cricket", ballColors: BALL_COLORS.cricket, ballGlow: 0.1, trail: 0.2, step: "toy", toys: { ...(look.toys ?? newToys()), figure }, ...viewOf("toy", true), colors: set, hits: ["light"], power: 0.5, glow: 0.55, wall: "smooth", wallColor: one(ROOMS[0].colors), dropColor: set[0], bright: 0.38, mood: "none", ending, ...bare(look) };
    }
    // Up and down between small tiles, or between curved plates, in front of one smooth colour.
    if (plain && pick() > 0.6) {
      const up = pick() > 0.35 || kept.way === "updown";
      const step = up ? one(["tile", "tile", "glass", "chrome", "rainbow", "wood", "drum", "piano", "disc", "tube"] as const) : "plate";
      return { ...BASE, ...kept, ball, ballColors: BALL_COLORS[ball], ballGlow: 0.25, trail: 0.1, step, ...(up && upDown(look)), ...viewOf(step, up), colors: set, hits: ["light"], wall: "smooth", wallColor: one(ROOMS[0].colors), dropColor: set[0], bright: 0.38, mood: "none", ending, ...bare(look), ...firstOfTwo(look) };
    }
    if (plain && pick() > 0.5)
      return seenUp({ ...BASE, ...kept, ball, ballColors: BALL_COLORS[ball], step: "tube", rail: "pins", camera: "wide", colors: set, hits: ["light"], wall: room.wall, wallColor: one(room.colors), dropColor: set[0], bright: 0.36, mood: "none", ending, ...artFor(look, look.hidden?.on && look.hidden.photo ? null : newArt(one(DRAWN_SETS))), ...firstOfTwo(look) });
    // Things you strike belong to a wall of a room, lines of light to a dark one.
    const step = one(
      room.wall === "grid" || room.wall === "sky"
        ? (["neon", "glass", "chrome", "laser", "crystal", "rainbow", "disc"] as const)
        : (["chrome", "rainbow", "band", "piano", "drum", "guitar", "bars", "wood", "glass", "crystal"] as const),
    );
    return seenUp({
      ...BASE,
      ...kept,
      ball,
      ballColors: BALL_COLORS[ball],
      step,
      colors: set,
      hits: [...new Set(["light", "sparks", one(["notes", "waves", "break", "lightning", "powder", "notes"] as const)] as const)],
      wall: room.wall,
      wallColor: one(room.colors),
      dropColor: set[0],
      bright: room.bright,
      mood: one(room.moods),
      decor: !!room.decor && pick() > 0.4,
      camera: one(["tilt", "tilt", "swing", "front", "close"] as const),
      rail: one(["ladder", "pipe", "pins"] as const),
      ending,
      ...art,
      ...firstOfTwo(look),
    });
  }
  const ball = one(["swirl", "lightning", "fire", "ice", "disco"] as const);
  const second = one(["sparks", "waves", "break", "lightning", "powder"] as const);
  const wall = one(["plain", "plain", "brick", "color", "sky"] as const);
  return seenUp({
    ...BASE,
    ...FLAT,
    ...kept,
    ball,
    ballColors: BALL_COLORS[ball],
    step: one(["glass", "neon", "piano", "disc", "laser", "crystal"] as const),
    colors: set,
    hits: [...new Set(["light", "sparks", second] as const)],
    wall,
    wallColor: wall === "color" ? one(["#3a2a8a", "#7a2a6a", "#1f5a7a", "#7a3a1f"]) : wall === "sky" ? "#3a3f9a" : "#8088cc",
    dropColor: set[0],
    ending,
    ...artFor(look, null),
    ...firstOfTwo(look),
  });
}

/** What the very first reel starts with. */
export const firstSteps = (): BeatStepsSetup => ({ ...newSteps(), mainBeats: true, look: withPreset(newSteps().look, "tubes"), preset: "tubes" });

export function newSteps(): BeatStepsSetup {
  return { look: { ...BASE }, on: "beats", title: "", preset: "chrome" };
}

/* ------------------------------------------------------------------ */
/* The song                                                            */
/* ------------------------------------------------------------------ */

type SongProject = Pick<Project, "analysis" | "beats" | "audioAssetId" | "lyrics" | "steps">;
/** Are the song's words on the steps? (Figures that hit the ball have no place for them.) */
export const showsWords = (look: BeatStepsLook) => look.words && !toysOf(look);

/** Landings closer than this (seconds) can't be told apart: about 12 a second. */
const CLOSEST = 0.08;
/** In "Heavy" a soft sound this soon (seconds) after a loud one is the same one ringing on. */
const ECHO = 0.12;
/** A sound this close to a beat is the beat itself. */
const SAME = 0.05;
/** Words need a step that stays in the picture for a moment. */
const WORD_GAP = 0.28;

/** The song's biggest moment inside a part of it: where it gets loud all at once. */
export function songDrop(project: Pick<Project, "analysis" | "beats">, from: number, to: number): number | null {
  const a = project.analysis;
  if (!a) return null;
  // The sections only know it roughly: every beat is tried, by how much louder the seconds after it are.
  const named = (a.sections ?? []).filter((s, i) => i > 0 && (s.label === "drop" || s.label === "chorus"));
  let best: number | null = null;
  let most = 0.12;
  for (const b of project.beats) {
    const at = b.time;
    if (at < from + 1.5 || at > to - 2.5) continue;
    const jump = 0.6 * (meanEnergy(a, at, at + 2) - meanEnergy(a, at - 2, at - 0.05)) + 0.4 * (meanEnergy(a, at, at + 6) - meanEnergy(a, at - 6, at - 0.05));
    if (jump <= 0.06) continue;
    const near = named.find((s) => Math.abs(s.start - at) < 3);
    const score = jump + (near ? (near.label === "drop" ? 0.12 : 0.06) : 0) + (b.downbeat ? 0.02 : 0);
    if (score > most) [best, most] = [at, score];
  }
  return best;
}

/** Seconds the ball falls before the first beat. */
const RUN_UP = 0.6;

/** The part of the song the reel plays. "Best part" has the drop a little before the middle, so there is something to wait for. */
export function stepsWindow(project: Project): { start: number; end: number } {
  const a = project.analysis;
  if (!a) return { start: 0, end: 0 };
  const D = a.duration;
  const st = project.style;
  const len = st.reelLength === "full" ? D : Math.min(st.reelLength, D);
  if (st.songStart != null || len >= D - 0.5 || st.songPart !== "best") return chooseSongWindow(project);
  const drop = songDrop(project, len * 0.2, D - Math.min(len * 0.4, 6) + 2.5);
  let from = drop != null ? drop - len * 0.42 : chooseSongWindow(project).start;
  // It starts just before a strong beat: the ball is already falling.
  const beats = project.beats.filter((b) => b.downbeat);
  const near = (beats.length ? beats : project.beats).reduce<number | null>((x, b) => (x == null || Math.abs(b.time - RUN_UP - from) < Math.abs(x - RUN_UP - from) ? b.time : x), null);
  if (near != null) from = near - RUN_UP;
  from = clamp(from, 0, Math.max(0, D - len));
  return { start: r3(from), end: r3(Math.min(D, from + len)) };
}

type Heard = { time: number; strength: number; bands?: string };

/** The sound closest to a moment, within `far` seconds. The list is in order. */
function nearest(list: readonly Heard[], t: number, far: number): Heard | null {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].time < t - far) lo = mid + 1;
    else hi = mid;
  }
  let best: Heard | null = null;
  for (let i = lo; i < list.length && list[i].time <= t + far; i++) if (!best || Math.abs(list[i].time - t) < Math.abs(best.time - t)) best = list[i];
  return best;
}

/** Every sound of the song. Songs listened to by an older version only have the drum-like ones. */
const soundsOf = (a: BeatAnalysis): Heard[] => a.notes ?? a.onsets ?? [];

/** A beat and the sound that is meant with it: players are a little early or late. */
const PLAYED = 0.07;

/** The sound a beat of the grid stands for: close to it, and rather the loud one than a soft one next to it. */
function soundOf(sounds: readonly Heard[], t: number): Heard | null {
  const close = nearest(sounds, t, PLAYED);
  if (!close) return null;
  let best = close;
  const worth = (n: Heard) => (0.15 + n.strength) * (1 - Math.abs(n.time - t) / (PLAYED * 1.5));
  for (let i = sounds.indexOf(close) - 2; i < sounds.length && (i < 0 || sounds[i].time <= t + PLAYED); i++) {
    const n = sounds[i];
    if (n && Math.abs(n.time - t) <= PLAYED && worth(n) > worth(best)) best = n;
  }
  return best;
}

/** Something is really heard at this moment (the beat grid also runs through silent parts). */
function heard(project: SongProject, b: BeatMarker, sounds: readonly Heard[]): boolean {
  if (b.manual || b.locked) return true;
  const a = project.analysis!;
  if (meanEnergy(a, b.time - 0.1, b.time + 0.25) < 0.05) return false;
  if (!sounds.length) return true;
  return !!nearest(sounds, b.time, a.notes ? PLAYED : 0.09);
}

/** On a half, third, quarter… of the way from one beat to the next, as played notes are (an echo hardly ever is). */
function inTime(beats: BeatMarker[], t: number): boolean {
  let hi = 0;
  let to = beats.length;
  while (hi < to) {
    const mid = (hi + to) >> 1;
    if (beats[mid].time <= t) hi = mid + 1;
    else to = mid;
  }
  const [a, b] = [beats[hi - 1], beats[hi]];
  if (!a || !b || b.time - a.time > 1.2) return false;
  return [2, 3, 4, 8].some((n) => {
    const step = (b.time - a.time) / n;
    return step >= CLOSEST && Math.abs((t - a.time) / step - Math.round((t - a.time) / step)) * step < 0.016;
  });
}

/**
 * The sounds between the beats that get a landing of their own. "Notes" leaves out what isn't clearly
 * heard: the echo right after a loud hit, and single very soft sounds (soft ones in a fast run count).
 */
function between(project: SongProject, beats: BeatMarker[], landed: readonly Heard[], every: boolean): Heard[] {
  const a = project.analysis!;
  const all = soundsOf(a);
  // Beats the user deleted or moved: their sound has no landing either.
  const gone = (a.beats ?? []).filter((b) => !nearest(project.beats, b.time, 0.03));
  return all.filter((n, i) => {
    if (nearest(landed, n.time, SAME) || nearest(gone as unknown as Heard[], n.time, SAME)) return false;
    if (every) return true;
    const [was, next] = [all[i - 1], all[i + 1]];
    const [g0, g1] = [was ? n.time - was.time : 9, next ? next.time - n.time : 9];
    if (inTime(beats, n.time)) return true;
    if (g0 < 0.12 && n.strength < was.strength * 0.5 && g1 > 0.16) return false;
    const run = g0 < 0.3 && g1 < 0.3 && Math.max(g0, g1) < Math.min(g0, g1) * 1.35;
    return n.strength >= (run ? 0.09 : 0.16);
  });
}

/** Is there anything to land on in this part of the song? */
export function hasBeats(project: SongProject, from: number, to: number): boolean {
  const a = project.analysis;
  const sounds = a ? soundsOf(a) : [];
  if (project.beats.some((b) => b.time >= from && b.time < to && heard(project, b, sounds))) return true;
  // Music without a beat, such as a piano alone: its notes are enough.
  return !!a?.notes && a.notes.filter((n) => n.time >= from && n.time < to && n.strength >= 0.16).length > (to - from) / 4;
}

/** Below this the analyzer isn't sure of the beat it found (0..1). */
const SURE = 0.6;

/** Only the beats are landed on, but the analyzer isn't sure of them: with the notes too, none is missed. (A tempo typed by hand is sure.) */
export const beatUnsure = (on: StepsOn, a: BeatAnalysis): boolean => on === "beats" && (a.bpmConfidence ?? 1) < SURE && a.params?.manualBpm == null;

/** How strong each beat is among the beats around it, 0..1: a quiet verse has strong and soft beats too. */
function strengths(beats: BeatMarker[]): number[] {
  const loud = beats.map((b) => beatDb(b) + b.strength * 2);
  return beats.map((b, i) => {
    let below = 0;
    let n = 0;
    for (let k = i; k >= 0 && b.time - beats[k].time < 4.5; k--) [below, n] = [below + (loud[k] < loud[i] ? 1 : loud[k] === loud[i] ? 0.5 : 0), n + 1];
    for (let k = i + 1; k < beats.length && beats[k].time - b.time < 4.5; k++) [below, n] = [below + (loud[k] < loud[i] ? 1 : loud[k] === loud[i] ? 0.5 : 0), n + 1];
    const rank = n > 1 ? (below - 0.5) / (n - 1) : 0.6;
    const quiet = clamp(1 + (beatDb(b) + 14) / 26, 0.55, 1);
    return clamp((0.2 + 0.55 * rank + (b.downbeat ? 0.2 : 0) + (b.bass ? 0.08 : 0)) * quiet, 0.12, 1);
  });
}

type Hit = StepHit & { keep: boolean };

/** One sound in "Heavy": how loud it is in the chosen pitch (dB, 0 = the loudest), and whether it gets a step. */
export interface HeavySound {
  time: number;
  level: number;
  on: boolean;
  /** A beat the user set by hand: it is always landed on. */
  keep?: boolean;
}

/**
 * The sounds of a song, each with how loud it is in this pitch. Right after a loud one a much softer one is
 * often found where it only rings on or swings lower: that is the same sound, so it has no step of its own.
 */
function heavyHeard(a: BeatAnalysis, low: number, high: number): { sounds: Heard[]; levels: number[] } {
  const all = soundsOf(a);
  const level = heavyLevels(all, low, high);
  const sounds: Heard[] = [];
  const levels: number[] = [];
  all.forEach((n, i) => {
    for (let k = sounds.length - 1; knowsPitch(all) && k >= 0 && n.time - sounds[k].time < ECHO; k--) {
      if (sounds[k].strength <= 2 * n.strength || levels[k] < level[i] - 6) continue;
      levels[k] = Math.max(levels[k], level[i]);
      return;
    }
    sounds.push(n);
    levels.push(level[i]);
  });
  return { sounds, levels };
}

/** Every sound of the song as "Heavy" sees it, in order. */
export function heavySounds(project: SongProject): HeavySound[] {
  const a = project.analysis!;
  const { line, low, high } = heavyOf(project.steps!);
  const { sounds, levels } = heavyHeard(a, low, high);
  const own = project.beats.filter((b) => b.manual || b.locked);
  // Beats the user deleted or moved: their sound has no landing either.
  const gone = new Set((a.beats ?? []).filter((b) => !nearest(project.beats, b.time, 0.03)).map((b) => soundOf(sounds, b.time)));
  const out: HeavySound[] = sounds.map((n, i) => ({ time: n.time, level: levels[i], on: levels[i] >= line && !gone.has(n) && !nearest(own, n.time, SAME) }));
  for (const b of own) {
    const n = nearest(sounds, b.time, SAME);
    out.push({ time: b.time, level: n ? levels[sounds.indexOf(n)] : -Infinity, on: true, keep: true });
  }
  // Of two that fall together the louder one is landed on. (From the loudest down: a lower line never takes a step away.)
  const landed: number[] = [];
  const strong = new Map(sounds.map((n) => [n.time, n.strength]));
  for (const n of out.filter((n) => n.on).sort((x, y) => Number(!!y.keep) - Number(!!x.keep) || y.level - x.level || (strong.get(y.time) ?? 0) - (strong.get(x.time) ?? 0))) {
    if (!n.keep && landed.some((t) => Math.abs(t - n.time) < CLOSEST)) n.on = false;
    else landed.push(n.time);
  }
  return out.sort((x, y) => x.time - y.time);
}

/** The landings of "Heavy": only what reaches the line, and what the user set by hand. */
function heavyHits(project: SongProject): Hit[] {
  const { line } = heavyOf(project.steps!);
  const bass = project.analysis!.bass ?? [];
  return heavySounds(project)
    .filter((n) => n.on)
    .map((n) => ({ t: r3(n.time), p: r2(Math.max(n.keep ? 0.6 : 0, heavyWeight(n.level, line))), keep: !!n.keep, ...(nearest(bass, n.time, SAME) && { bass: true }) }));
}

/** The landings of every other choice: the beats, and the sounds between them. `from`..`to`: the part the reel plays. */
function beatHits(project: SongProject, from: number, to: number): Hit[] {
  const a = project.analysis!;
  const setup = project.steps!;
  const sounds = soundsOf(a);
  const inPart = (b: { time: number }) => b.time >= from && b.time < to;
  let all = project.beats;
  const silent = !hasBeats(project, from, to);
  // Nothing to land on in the whole part: an even beat, so there is a ball at all.
  if (silent && !all.some(inPart)) all = [...all, ...syntheticBeats(a.duration, a.bpm || 120).filter((b) => !all.length || inPart(b))].sort((x, y) => x.time - y.time);
  const beats = all.filter((b) => !project.beats.length || (silent && inPart(b)) || heard(project, b, sounds));
  const p = strengths(beats);
  // On the sound itself, not on the grid next to it. A beat set by hand stays where it was put.
  const exact = (b: BeatMarker) => r3((b.manual || b.locked || !a.notes ? null : soundOf(a.notes, b.time))?.time ?? b.time);
  const landed = beats.map((b) => ({ time: exact(b), strength: b.strength })).sort((x, y) => x.time - y.time);
  const markers = new Map<StepHit, BeatMarker>();
  let hits: Hit[] = beats.map((b, i) => {
    const h = { t: exact(b), p: r2(p[i]), keep: b.manual || b.locked, ...(b.bass && { bass: true }) };
    markers.set(h, b);
    return h;
  });

  // Fewer landings: every second beat, or only the strong ones.
  const gaps = all.slice(1).map((b, i) => b.time - all[i].time).sort((x, y) => x - y);
  const gap = gaps[gaps.length >> 1] || 0.5;
  // Counted by time from beat to beat: one that was deleted, moved or added by hand doesn't change the others.
  const sinceDown = new Map<BeatMarker, number>();
  let before: BeatMarker | null = null;
  for (const b of all) {
    if (b.manual) continue;
    sinceDown.set(b, b.downbeat || !before ? 0 : sinceDown.get(before)! + Math.max(1, Math.round((b.time - before.time) / gap)));
    before = b;
  }
  if (setup.on === "half") hits = hits.filter((h) => h.keep || (sinceDown.get(markers.get(h)!) ?? 0) % 2 === 0);
  if (setup.on === "strong") hits = hits.filter((h) => h.keep || h.p >= 0.62 || markers.get(h)!.downbeat);

  // Everything else that is heard: fast notes, fills and rolls between the beats.
  if (setup.on === "auto" || setup.on === "all")
    for (const n of between(project, all, landed, setup.on === "all")) hits.push({ t: r3(n.time), p: r2(clamp(0.14 + 0.42 * n.strength, 0.14, 0.56)), keep: false });
  return hits.sort((x, y) => x.t - y.t);
}

/** The song as the ball needs it: the landings of the whole song (the part can be moved or made longer on the timeline), what is sung on them, the drop and how loud it is. `from`..`to`: the part the reel plays. */
export function songOf(project: SongProject, from: number, to: number): BeatStepsSong {
  const a = project.analysis!;
  const setup = project.steps!;
  const heavy = setup.on === "heavy";
  let hits = heavy ? heavyHits(project) : beatHits(project, from, to);

  const words = showsWords(setup.look) ? sungWords(project) : [];
  // Singing without a beat: the ball lands on the words. (In "Heavy" it rolls there.)
  const more: typeof hits = [];
  for (let i = -1; i < hits.length && words.length && !heavy; i++) {
    const [s, e] = [i < 0 ? 0 : hits[i].t, hits[i + 1]?.t ?? a.duration];
    if (e - s <= QUIET) continue;
    let last = i < 0 ? s - 1 : s;
    for (const w of words) if (w.t > s && w.t >= last + 0.6 && w.t <= e - 0.45) more.push({ t: r3((last = w.t)), p: 0.32, keep: false });
  }
  hits = [...hits, ...more].sort((x, y) => x.t - y.t);

  // Two hits that fall together: the stronger one (a beat set by hand always stays).
  const out: typeof hits = [];
  for (const h of hits) {
    const last = out[out.length - 1];
    if (!last || h.t - last.t >= CLOSEST) out.push(h);
    else if (!last.keep && (h.keep || h.p > last.p)) out[out.length - 1] = h;
  }

  // The words sung from each landing to the next. In fast runs only some steps stay long enough to be read.
  const bearer: number[] = [];
  out.forEach((h, i) => {
    if (!bearer.length || h.t - out[bearer[bearer.length - 1]].t >= WORD_GAP) bearer.push(i);
  });
  let k = -1;
  const said = new Map<number, string[]>();
  for (const w of words) {
    while (k + 1 < bearer.length && out[bearer[k + 1]].t <= w.t + 0.14) k++;
    // Sung just before the first landing: it still belongs there.
    const i = k < 0 ? (out[0] && out[0].t - w.t < 0.6 ? 0 : -1) : bearer[k];
    if (i < 0 || w.t - out[i].t > 2.5) continue;
    said.set(i, [...(said.get(i) ?? []), w.text]);
  }

  // The drop is one of the landings, before the steps become the shape at the end.
  const last = to - endingTime(to - from);
  const big = songDrop(project, from, last + 2.5);
  let drop: number | null = null;
  if (big != null) {
    const near = out.reduce<StepHit | null>((x, h) => (!x || Math.abs(h.t - big) < Math.abs(x.t - big) ? h : x), null);
    if (near && Math.abs(near.t - big) < 0.4) drop = near.t;
  }
  if (drop == null) {
    // A song that is even all the way: its strongest beat after the middle.
    const [s, e] = [from + (to - from) * 0.42, Math.min(last, from + (to - from) * 0.72)];
    const strong = out.filter((h) => h.t >= s && h.t <= e).sort((x, y) => y.p - x.p || x.t - y.t)[0];
    if (strong && strong.p >= 0.6 && to - from > 8) drop = strong.t;
  }

  const { hop, values } = a.energy;
  const top = Math.max(0.05, ...values);
  const level = Array.from({ length: Math.ceil(a.duration / 0.1) + 1 }, (_, i) => (values[Math.min(values.length - 1, Math.round((i * 0.1) / hop))] ?? 0) / top);
  return {
    assetId: project.audioAssetId!,
    from: r3(from),
    hits: out.map(({ keep: _keep, ...h }, i) => ({ ...h, ...(h.t === drop && { p: 1 }), ...(said.has(i) && { word: said.get(i)!.join(" ") }) })),
    drop,
    level: encodeLevels(level),
    ...(heavy && { roll: ROLL }),
  };
}

/** Every word of the song with its second in the song, in order. */
function sungWords(project: SongProject): { text: string; t: number }[] {
  const l = project.lyrics;
  if (!l || l.assetId !== project.audioAssetId || l.unsynced) return [];
  return l.lines
    .flatMap((line) => {
      const texts = line.text.split(" ").filter(Boolean);
      const each = (line.end - line.start) / Math.max(1, texts.length);
      return texts.map((text, i) => ({ text: text.replace(/^["“”(\[]+|["“”)\],.;:]+$/g, ""), t: line.start + (texts.length === line.words.length ? line.words[i].s : i * each) }));
    })
    .filter((w) => w.text)
    .sort((a, b) => a.t - b.t);
}

/* ------------------------------------------------------------------ */
/* The reel                                                            */
/* ------------------------------------------------------------------ */

const mine = (c: Clip) => !!c.gen?.seed.startsWith(STEPS_SEED);
export const stepsClips = (clips: readonly Clip[]) => clips.filter((c) => c.fx?.kind === "beatSteps" && c.fx.steps);

/** The song's part that is on the timeline now. */
function partOnTimeline(project: Project): { from: number; to: number } {
  const music = project.clips.filter((c) => c.type === "audio" && c.assetId === project.audioAssetId);
  if (!music.length) return { from: project.generation?.songStart ?? 0, to: project.generation?.songEnd ?? project.analysis?.duration ?? 0 };
  return { from: Math.min(...music.map((c) => c.sourceIn)), to: Math.max(...music.map((c) => c.sourceIn + c.duration * (c.speed || 1))) };
}

/** The ball still follows another song than the reel's: the reel has to be made again. */
export const staleSteps = (p: Project) => !!p.steps && !!p.audioAssetId && stepsClips(p.clips).some((c) => c.fx!.steps!.song.assetId !== p.audioAssetId);

/**
 * After the beats or the words changed: the same reel with new landings. The clips themselves when
 * nothing has to change.
 */
export function refreshSteps(project: Project): Clip[] {
  if (!project.steps || !project.analysis || !project.audioAssetId || !stepsClips(project.clips).length || staleSteps(project)) return project.clips;
  const { from, to } = partOnTimeline(project);
  const song = songOf(project, from, to);
  return project.clips.map((c) => (c.fx?.kind === "beatSteps" && c.fx.steps ? { ...c, fx: { ...c.fx, steps: { ...c.fx.steps, song } } } : c));
}

/** The words above the ball. */
function titleClip(project: Project, total: number, gen: Clip["gen"]): Clip | null {
  const title = project.steps!.title.trim();
  if (!title) return null;
  const { w, h } = ASPECT_RATIOS[project.settings.aspectRatio];
  const longest = Math.max(...title.split("\n").map((l) => (l.length > 22 ? l.length / 2 + 2 : l.length)));
  const size = r3(clamp((0.84 * (w / h)) / (0.62 * Math.max(8, longest)), 0.018, w < h ? 0.036 : 0.05));
  return makeClip({
    trackId: TRACK_IDS.text,
    type: "text",
    start: 0,
    duration: total,
    label: title,
    text: { ...BASE_TEXT, font: "Montserrat", weight: 800, animation: "fade", animationOut: "fade", content: title, size },
    // Clear of Instagram's bar at the top.
    transform: { ...DEFAULT_TRANSFORM, y: w < h ? -0.335 : -0.4 },
    gen,
  });
}

/**
 * The reel after the look was changed from `before`: the same clips with the new ball, steps, wall…
 * The landings are only worked out again when what counts for them was changed.
 */
export function restyleSteps(before: BeatStepsSetup, project: Project, assets: Record<string, Asset>): Clip[] {
  const setup = project.steps!;
  const balls = stepsClips(project.clips);
  if (!balls.length) return project.clips;
  let clips = project.clips.map((c) => {
    if (c.fx?.kind !== "beatSteps" || !c.fx.steps) return c;
    const { assetId: _photo, ...rest } = c;
    return { ...rest, ...(setup.look.photo && { assetId: setup.look.photo }), fx: { ...c.fx, steps: { ...setup.look, song: c.fx.steps.song } } };
  });
  const hears = (s: BeatStepsSetup) => [s.on, showsWords(s.look), ...(s.on === "heavy" ? Object.values(heavyOf(s)) : [])].join();
  if (hears(setup) !== hears(before)) clips = refreshSteps({ ...project, clips });
  const gen = balls[0].gen ?? { seed: STEPS_SEED, slot: -1 };
  const total = Math.max(...balls.map((c) => c.start + c.duration));
  const rows = clips.filter((c) => c.trackId === TRACK_IDS.main && c.type === "media");
  if (setup.look.wall === "video" && !rows.length) clips = [...clips, ...ownVideo(project, assets, total, gen)];
  // Behind another wall nobody would see them.
  if (setup.look.wall !== "video" && before.look.wall === "video") clips = clips.filter((c) => !(mine(c) && c.trackId === TRACK_IDS.main));
  if (setup.title.trim() !== before.title.trim()) {
    const old = clips.find((c) => mine(c) && c.type === "text");
    const next = titleClip(project, total, gen);
    // A title that was moved or restyled keeps that.
    clips = old && next ? clips.map((c) => (c === old ? { ...c, label: next.label, text: { ...c.text!, content: next.text!.content } } : c)) : [...clips.filter((c) => c !== old), ...(next ? [next] : [])];
  }
  return clips;
}

/** The own videos behind the ball laid again, after one was added or taken away. What was put there by hand stays. */
export function layVideo(project: Project, assets: Record<string, Asset>): Clip[] {
  const balls = stepsClips(project.clips);
  if (!balls.length || project.steps?.look.wall !== "video") return project.clips;
  const total = Math.max(...balls.map((c) => c.start + c.duration));
  return [...project.clips.filter((c) => !(mine(c) && c.trackId === TRACK_IDS.main)), ...ownVideo(project, assets, total, balls[0].gen ?? { seed: STEPS_SEED, slot: -1 })];
}

/** The user's own videos and photos one after the other, again from the start until the song ends. */
function ownVideo(project: Project, assets: Record<string, Asset>, total: number, gen: Clip["gen"]): Clip[] {
  const list = project.media.flatMap((m) => {
    const a = assets[m.assetId];
    if (!m.selected || a?.status !== "ready" || a.kind === "audio") return [];
    if (a.kind === "image") return [{ id: a.id, in: 0, len: 4 }];
    const cut = validCut(m.cut, a);
    const len = cut ? cut.out - cut.in : (a.duration ?? 0);
    return len > 0.3 ? [{ id: a.id, in: cut?.in ?? 0, len }] : [];
  });
  const out: Clip[] = [];
  let at = 0;
  for (let i = 0; list.length && at < total - 0.05 && i < 200; i++) {
    const v = list[i % list.length];
    // One photo alone stays for the whole reel.
    const len = r3(Math.min(total - at, list.length === 1 && assets[v.id].kind === "image" ? total : v.len));
    out.push(makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: v.id, start: r3(at), duration: len, sourceIn: r3(v.in), volume: 0, gen }));
    at += len;
  }
  return out;
}

export function generateSteps(project: Project, assets: Record<string, Asset>, opts: Pick<GenerateOptions, "seed" | "mode" | "fresh">): GenerateResult {
  const setup = project.steps!;
  const id = project.audioAssetId;
  const a = project.analysis;
  if (!id || !assets[id]) throw new Error("Add your song first.");
  if (!a) throw new Error(project.analysisStatus === "error" ? "The beats of this song couldn't be found. Open the Song step and try again." : "The music is still being analysed. Try again in a moment.");
  const old = project.clips.filter(mine);
  const info = (start: number, end: number): GenerateResult["generation"] => ({
    seed: opts.seed,
    styleId: "simple",
    createdAt: new Date().toISOString(),
    songStart: start,
    songEnd: end,
    signature: { transitions: [], motions: [], look: "none" },
    cuts: 0,
  });

  if (opts.mode !== "full" && stepsClips(project.clips).length) {
    // The words changed: new words on the steps, and the title. Everything else stays.
    const clips = opts.mode === "text" ? refreshSteps(project) : project.clips;
    return { clips, generation: project.generation ?? info(0, a.duration), warnings: [] };
  }

  const warnings: string[] = [];
  const heavy = setup.on === "heavy";
  if (!heavy && !project.beats.length && !hasBeats(project, 0, a.duration)) warnings.push("No beats were found in this song: the ball follows an even beat.");
  const win = stepsWindow(project);
  if (!heavy && project.beats.length && !hasBeats(project, win.start, win.end)) warnings.push("No beats are heard in this part of the song: the ball follows an even beat. Try “Best part” in the Song step.");
  const total = r3(win.end - win.start);
  if (total < 1) throw new Error("This part of the song is too short.");
  const gen = { seed: `${STEPS_SEED}-${opts.seed}`, slot: -1 };
  const song = songOf(project, win.start, win.end);
  if (heavy && !song.hits.some((h) => h.t >= win.start && h.t < win.end))
    warnings.push(
      heavySounds(project).some((n) => n.time >= win.start && n.time < win.end && n.level >= LINE_MIN)
        ? "No sound reaches your line in this part of the song, so the ball only rolls. Pull the line down under “The ball lands on”."
        : "There are no such sounds in this part of the song, so the ball only rolls. Choose Middle or All under “The ball lands on”, or another part of the song.",
    );
  // Music without a beat, such as a piano alone.
  if (!heavy && !song.hits.some((h) => h.t >= win.start && h.t < win.end)) warnings.push("No beat is heard in this part of the song, so the ball has nothing to land on. Choose Notes under “The ball lands on”.");
  const clips: Clip[] = [
    makeClip({
      trackId: TRACK_IDS.music,
      type: "audio",
      assetId: id,
      start: 0,
      duration: total,
      sourceIn: win.start,
      fadeIn: win.start > 0.5 ? 0.08 : 0,
      fadeOut: win.end < a.duration - 0.5 ? 0.35 : 0,
      label: assets[id].name,
      gen,
    }),
    // The ball's own picture is the clip's asset, so it is loaded, exported and backed up like any other.
    makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: total, label: "Beat steps", gen, ...(setup.look.photo && { assetId: setup.look.photo }), fx: { kind: "beatSteps", intensity: 1, steps: { ...setup.look, there: true, song } } }),
  ];
  if (setup.look.wall === "video") {
    const video = ownVideo(project, assets, total, gen);
    if (video.length) clips.push(...video);
    else warnings.push("Add a video or photo in the Look step to see it behind the ball.");
  }
  const title = titleClip(project, total, gen);
  if (title) clips.push(title);
  // What the user added by hand stays; so does a title they changed ("New variation").
  const hand = project.clips.filter((c) => !mine(c) && !(c.type === "audio" && c.trackId === TRACK_IDS.music));
  const was = Math.max(0, ...stepsClips(old).map((c) => c.start + c.duration));
  const texts = old.filter((c) => c.type === "text");
  // As long as the reel is now: one that ran to the end still does.
  const fit = (list: Clip[]) => list.filter((c) => c.start < total - 0.3).map((c) => (c.start + c.duration > Math.min(total, was ? was - 0.1 : total) ? { ...c, duration: r3(total - c.start) } : c));
  const kept = !opts.fresh && texts.length ? fit(texts) : null;
  const added = fit(hand);
  if (added.length < hand.length) warnings.push("What you had added after the new end was left out. It is still in Versions.");
  return { clips: [...(kept ? [...clips.filter((c) => c.type !== "text"), ...kept.map((c) => ({ ...c, gen }))] : clips), ...added], generation: info(win.start, win.end), warnings };
}

/** The song under the look's preview before there is a reel: the project as "Make" would lay it out. */
export function previewSteps(project: Project, assets: Record<string, Asset>): Clip[] {
  try {
    // The same ids every time: the song and the videos then play on while the look is changed.
    return generateSteps({ ...project, clips: [] }, assets, { seed: "preview", mode: "full", fresh: true }).clips.map((c, i) => ({ ...c, id: `steps-preview-${c.type}-${c.assetId ?? ""}-${i}` }));
  } catch {
    return [];
  }
}

/** A made-up song for the little pictures of the choices (and for a look without a song): even beats, 100 a minute. */
export function sampleSong(seconds = 12): BeatStepsSong {
  const words = ["my", "heart", "beats", "for", "you", "all", "night", "long"];
  const hits = Array.from({ length: Math.floor((seconds - 0.6) / 0.6) + 1 }, (_, i): StepHit => ({ t: r3(0.6 + i * 0.6), p: [0.95, 0.45, 0.75, 0.5][i % 4], ...(i % 2 === 0 && { bass: true }), word: words[i % words.length] }));
  return { assetId: "sample", from: 0, hits, drop: null, level: encodeLevels(Array.from({ length: seconds * 10 + 1 }, (_, i) => 0.5 + 0.3 * Math.sin(i / 4))) };
}

/** A timeline with only the ball on it, for a picture of a look. */
export function sampleClips(look: BeatStepsLook, song: BeatStepsSong = sampleSong(), seconds = 12, seed = "sample"): Clip[] {
  return [makeClip({ trackId: TRACK_IDS.light, type: "fx", start: 0, duration: seconds, gen: { seed: `${STEPS_SEED}-${seed}`, slot: -1 }, ...(look.photo && { assetId: look.photo }), fx: { kind: "beatSteps", intensity: 1, steps: { ...look, song } } })];
}
