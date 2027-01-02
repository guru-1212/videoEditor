/**
 * What the real 3D scene of a "Beat Steps" reel needs for one picture, and the camera it is seen with.
 * The scene itself (three.js) is loaded only when a reel uses it and puts itself in here; without it
 * (tests, a phone without WebGL) the same reel is drawn flat by beat-steps-draw.ts. Pure.
 */
import type { Rgb } from "./beat-steps-ball";
import type { Rail, Slab } from "./beat-steps-path";
import type { SignSpot } from "./beat-steps-sign-way";
import type { Crop } from "./beat-steps-story";
import type { Toy } from "./beat-steps-toy-pose";
import type { BeatStepsLook, StepsBall, StepsKind, StepsSignStyle } from "./types";

export type V3 = [number, number, number];

export interface View3 {
  pos: V3;
  right: V3;
  up: V3;
  /** Where it looks. */
  fwd: V3;
  /** From top to bottom, in radians. */
  fov: number;
}

export interface Band {
  low: number;
  high: number;
  left: number;
  right: number;
}

export interface Block3 {
  kind: StepsKind;
  x: number;
  y: number;
  /** -1.. 0: on its way out of the wall. */
  z: number;
  len: number;
  h: number;
  d: number;
  tilt: number;
  c: Rgb;
  /** 0..1 */
  lit: number;
  size: number;
  /** Stands on arms in front of the wall. */
  arms: boolean;
  /** Words lie on its front: it stays flat. */
  words: boolean;
  /** A piece of the shape at the end. */
  small: boolean;
  /** Struck from any side: everything of it stays within its size. */
  up?: boolean;
  /** The how-many-th step it is. */
  n: number;
  /** 0..1: how far it has come out of the wall. */
  out?: number;
  /** A tile: its colour until it is hit, and the light it throws on the wall. */
  dark?: Rgb;
  shine?: Rgb;
  metal?: Rgb;
}

export interface Rail3 {
  rail: Rail;
  /** Which of its parts. */
  part: number;
  /** 0..1: how far it has come out of the wall. */
  out: number;
  c: Rgb;
  /** Quite dark while it waits (reels from before 1.0.74: a little light of its own). */
  dark?: boolean;
  /** How bright it is at a place along the rail, 0..1. */
  lit(k: number): number;
}

/** One of the figures that hit the ball. */
export interface Toy3 {
  toy: Toy;
  /** The how-many-th it is: for its colours. */
  n: number;
  /** The colour its blade glows in, and how much (0..1). */
  c: Rgb;
  lit: number;
  /** 0..1: it goes away when the shape at the end comes. */
  size: number;
  /** Where it looks. */
  ball: { x: number; y: number } | null;
  /** It stands below the picture: only its light is still seen (shadows fall down, too). */
  below: boolean;
}
export interface Toys3 {
  /** Which figure (see beat-steps-figures.ts), and the user's colours for it. More than one take turns (by Toy3.n). */
  kinds: { figure: string; wear: Readonly<Record<string, string | undefined>> }[];
  list: Toy3[];
  /** The reel's second they are seen at. */
  t: number;
}

export interface Light3 {
  x: number;
  y: number;
  z: number;
  c: Rgb;
  /** 1 = a strong hit. */
  power: number;
  reach: number;
}

/** A picture that hangs on the wall. */
export interface Art3 {
  key: string;
  /** The user's own; null while it loads. Missing = a ready drawing. */
  pic?: { image: CanvasImageSource; width: number; height: number } | null;
  x: number;
  y: number;
  size: number;
  turn: number;
}

/** The name on the wall. */
export interface Sign3 {
  text: string;
  style: StepsSignStyle;
  color?: string;
  /** The middle of its room, and how large that is. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 = not there yet, or gone: it is only made ready. */
  shown: number;
  /** 0..1: how brightly it is lit now, by the song and by the beats. */
  light: number;
}

/** The photo on the wall, piece by piece. */
export interface Panel3 {
  /** Null while it loads (or when it is gone): coloured pieces. */
  pic: CanvasImageSource | null;
  picW: number;
  picH: number;
  key: string;
  crop: Crop;
  cols: number;
  rows: number;
  /** For each piece: how much of it is seen, and how much brighter than the others it is. */
  lit: Float32Array;
  bright: number;
  /** Its middle and size. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

export interface Slab3 extends Slab {
  c: Rgb;
  /** 0..1 */
  lit: number;
}

export interface Frame3 {
  W: number;
  H: number;
  /** Radius of the ball, for the rails it lies in. */
  r: number;
  look: BeatStepsLook;
  colors: Rgb[];
  /** Colour of the wall at this moment (it changes at the drop). */
  wall: Rgb;
  view: View3;
  cam: { x: number; y: number; view: number };
  /** What of the wall is seen. Missing = a reel from before 1.0.74. */
  band?: Band;
  /** How large everything is in the video, 1 = normal. */
  zoom: number;
  t: number;
  /** How loud the song is, 0..1. */
  level: number;
  /** Of arms and rails, where the look has its own. */
  metal?: Rgb;
  blocks: Block3[];
  rails: Rail3[];
  /** The figures that hit the ball instead of steps. */
  toys?: Toys3 | null;
  panel?: Panel3 | null;
  slabs?: Slab3[];
  art?: Art3[];
  sign?: Sign3 | null;
  /** Where names hang at some time: nothing else is put there. */
  signs?: SignSpot[];
  lights: Light3[];
  ball: { x: number; y: number; r: number; /** 0..0.2: pressed flat by a landing. */ flat: number; hot: number; roll: number; tumble: number; swing: number; kind: StepsBall; photo: CanvasImageSource | null; photoKey: string } | null;
  /** The ball's last moments, oldest first. */
  trail: { x: number; y: number; a: number }[];
  /** The other one of two balls. */
  second?: { look: BeatStepsLook; ball: Frame3["ball"]; trail: Frame3["trail"] } | null;
  /** Drawn over the user's own photo: there is no wall that a shadow could fall on. */
  place?: boolean;
  /** 0..1: the big moment floods everything with light. */
  flood: number;
  /** 0..1: how far the shape at the end has come together. */
  end: number;
  seed: number;
  best: boolean;
}

export interface Steps3D {
  /** One picture; see-through where there is no wall. Null when it can't be drawn. */
  draw(f: Frame3): CanvasImageSource | null;
  /** The user is about to write a name in this style. */
  expect?(style: StepsSignStyle): void;
  /** Another reel was opened: nothing of the last one is shown in it. */
  forget?(): void;
}

let scene: Steps3D | null = null;
export const setSteps3D = (s: Steps3D | null) => void (scene = s);
export const steps3D = () => scene;

/** How far the wall is behind the ball's way: far enough for long shadows. */
export const WALL3 = -1.75;

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where the camera is. `t`: seconds into the reel; `straight` 0..1: it turns to the front, so a name can be read. */
export function view3(cam: { x: number; y: number; view: number }, camera: BeatStepsLook["camera"], t: number, straight = 0): View3 {
  // From the side, from above, and turned like a phone held at a slant (radians).
  let [side, above, roll, near] = [0, 0.32, 0, 1];
  // How far away it stands, in heights of the picture.
  const deep = camera === "wide" ? 1.08 : camera === "deep" ? 0.86 : 1.95;
  if (camera === "tilt") [side, above, roll, near] = [-0.6, 0.36, -0.1, 1.1];
  else if (camera === "close") [side, above, roll, near] = [-0.5, 0.4, -0.07, 0.72];
  else if (camera === "swing") {
    const a = Math.sin((t * Math.PI * 2) / 12);
    [side, above, roll, near] = [0.72 * a, 0.34 + 0.06 * Math.cos((t * Math.PI * 2) / 9), 0.09 * a, 1.1];
  }
  else if (camera === "wide") [side, above] = [0, 0.02];
  else if (camera === "deep") [side, above, roll] = [0.1 * Math.sin(t / 2.1), 0.02, 0.09 * Math.sin(t / 2.7)];
  else if (camera === "high") [side, above, roll] = [-0.34, 1.02, -0.13];
  const mid = (a: number, b: number) => a + (b - a) * straight;
  if (camera !== "wide") [side, above, roll, near] = [mid(side, -0.12), mid(above, 0.24), mid(roll, 0), mid(near, 1.02)];
  const dist = cam.view * deep * near;
  const pos: V3 = [cam.x + side * cam.view * near, cam.y + above * cam.view * near, Math.sqrt(Math.max(1, dist * dist - (side * cam.view * near) ** 2 - (above * cam.view * near) ** 2))];
  const fwd = unit([cam.x - pos[0], cam.y - pos[1], -pos[2]]);
  const r0 = unit(cross(fwd, [0, 1, 0]));
  const u0 = cross(r0, fwd);
  const [c, s] = [Math.cos(roll), Math.sin(roll)];
  return {
    pos,
    fwd,
    right: [r0[0] * c + u0[0] * s, r0[1] * c + u0[1] * s, r0[2] * c + u0[2] * s],
    up: [u0[0] * c - r0[0] * s, u0[1] * c - r0[1] * s, u0[2] * c - r0[2] * s],
    fov: 2 * Math.atan(1 / (2 * deep)),
  };
}

/** The camera that stands straight in front of a photo. */
export const frontView = (view: number): View3 => ({ pos: [0, 0, view * 1.95], fwd: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], fov: 2 * Math.atan(1 / (2 * 1.95)) });

/** From where to where something can be seen, on the wall and as far in front of it as steps reach (`front`). `ratio`: width / height of the picture. */
export function bandOf(v: View3, ratio: number, front = 2.1): Band {
  const band = { low: Infinity, high: -Infinity, left: Infinity, right: -Infinity };
  corners(v, ratio, [WALL3, front], (x, y) => {
    band.low = Math.min(band.low, y);
    band.high = Math.max(band.high, y);
    band.left = Math.min(band.left, x);
    band.right = Math.max(band.right, x);
  });
  return band;
}
function corners(v: View3, ratio: number, depths: number[], put: (x: number, y: number, z: number) => void) {
  const k = Math.tan(v.fov / 2);
  for (const sx of [-1, 0, 1])
    for (const sy of [-1, 1]) {
      const d = [0, 1, 2].map((i) => v.fwd[i] + v.right[i] * sx * k * ratio + v.up[i] * sy * k);
      // (It never looks along the wall; that would be endless.)
      for (const z of depths) {
        const far = (v.pos[2] - z) / Math.max(0.15, -d[2]);
        put(v.pos[0] + d[0] * far, v.pos[1] + d[1] * far, z);
      }
    }
}
/** Nothing is taken away before it is this far out of the picture: its words and its shadow are gone by then too. */
const SPARE = 3;
export const inBand = (b: Band, low: number, high = low, spare = SPARE) => high > b.low - spare && low < b.high + spare;

/** Where the light stands, seen from the middle of the wall. */
export const KEY3: V3 = [7.6, 6.4, 9.2 - WALL3];
const shades = new Map<string, number>();
/** How far the shadows must reach to cover the whole picture, in heights of the picture. The same for a whole reel, so they don't swim. */
export function shadeReach(camera: BeatStepsLook["camera"], ratio: number): number {
  const key = `${camera}${ratio.toFixed(3)}`;
  let most = shades.get(key);
  if (most == null) {
    most = 0.72;
    const view = 9;
    const back = unit(KEY3);
    const side = unit(cross([0, 1, 0], back));
    const up = cross(back, side);
    for (const straight of [0, 1])
      for (let t = 0; t < (camera === "swing" || camera === "deep" ? 24 : 1); t += 1)
        corners(view3({ x: 0, y: 0, view }, camera, t, straight), ratio, [WALL3, 0.6], (x, y, z) => {
          const p: V3 = [x, y, z - WALL3];
          most = Math.max(most!, Math.abs(dot3(p, side)) / view, Math.abs(dot3(p, up)) / view);
        });
    shades.set(key, (most = Math.min(2.5, most + 0.02)));
  }
  return most;
}

const FLAT_BALL: Partial<Record<StepsBall, StepsBall>> = { chrome: "ice", gold: "disco", rainbow: "swirl", bubble: "ice", pearl: "ice", gem: "swirl", cricket: "swirl" };
const FLAT_STEP: Partial<Record<StepsKind, StepsKind>> = { chrome: "glass", rainbow: "glass", wood: "glass", drum: "disc", bars: "piano", guitar: "glass", band: "piano", tube: "disc", plate: "disc", tile: "glass", toy: "glass" };
/** Steps that exist only in 3D. */
export const ONLY_3D = (kind: StepsKind) => kind in FLAT_STEP;
/** The flat picture of something that exists only in 3D. */
export function flatLook(look: BeatStepsLook): BeatStepsLook {
  const wall = look.wall === "curtain" || look.wall === "wood" || look.wall === "hearts" ? "color" : look.wall === "grid" || look.wall === "smooth" ? "plain" : look.wall;
  return { ...look, wall, ball: FLAT_BALL[look.ball] ?? look.ball, step: FLAT_STEP[look.step] ?? look.step };
}
