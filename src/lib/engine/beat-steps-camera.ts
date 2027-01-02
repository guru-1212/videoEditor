/**
 * From where a "Beat Steps" reel is seen at every moment. The drawing and the places of the names on the
 * wall (beat-steps-signs.ts) use the same camera, so what is found to be free there is free in the picture. Pure.
 */
import { frontView, view3, WALL3, type View3 } from "./beat-steps-3d";
import type { Search } from "./beat-steps-later";
import { ballAt, CAM_RATE, cameraAt, smooth, soften, type StepsLayout, zoomOf } from "./beat-steps-path";
import type { BeatStepsLook } from "./types";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export interface Cam {
  x: number;
  y: number;
  view: number;
}

/** A value kept 30 times a second. */
function sampled(v: Float32Array, at: number): number {
  const q = clamp(at, 0, v.length - 1);
  const i = Math.floor(q);
  return lerp(v[i], v[Math.min(v.length - 1, i + 1)], q - i);
}

/** The camera that stays near the ball: it follows its way without jumping along. `free`: how much it may. */
function closeUp(l: StepsLayout, t: number, zoom: number, free: number): Cam {
  const cam = cameraAt(l, t, zoom);
  const usual = cameraAt(l, t).view;
  let [x, y, n] = [0, 0, 0];
  for (let i = -4; i <= 4; i++) {
    // Between both, when there are two.
    for (const who of l.legs2 ? ([0, 1] as const) : ([0] as const)) {
      const p = ballAt(l, clamp(t + i * 0.14, l.start, l.end), who);
      const w = 5 - Math.abs(i);
      if (p) [x, y, n] = [x + p.x * w, y + p.y * w, n + w];
    }
  }
  // At the end it moves back like the other cameras.
  const k = n ? 0.75 * free * clamp(1 - (usual / l.view - 1) * 12, 0, 1) * (l.ending ? 1 - smooth((t - l.ending.from) / (l.ending.done - l.ending.from)) : 1) : 0;
  return n ? { x: lerp(cam.x, x / n, k), y: lerp(cam.y, y / n - (1.1 * cam.view) / usual, k), view: cam.view } : cam;
}

/** Nearer than normal the sides of the way would be out of the picture: it goes along with the ball more. */
function along(l: StepsLayout, t: number, cam: Cam, ratio: number, free: number): Cam {
  const room = Math.max(0, (cam.view * ratio) / 2 - l.r - 0.35);
  let [x, n] = [0, 0];
  for (let i = -5; i <= 5; i++) {
    const p = ballAt(l, clamp(t + i * 0.05, l.start, l.end));
    if (p) [x, n] = [x + clamp(cam.x, p.x - room, p.x + room) * (6 - Math.abs(i)), n + 6 - Math.abs(i)];
  }
  // (At the end the whole shape is in the middle.)
  const k = (l.ending ? 1 - smooth((t - l.ending.from) / (l.ending.done - l.ending.from)) : 1) * free;
  return n ? { ...cam, x: lerp(cam.x, x / n, k) } : cam;
}

/** So much of the picture is free round the ball, and round whoever hits it; and so long (pictures of the camera) before and after the beat. */
const FREE = 0.02;
const BEAT = 3;
/**
 * Figures hit the ball: from the side, from above or from near those at the edge of the way would be out of the picture.
 * So far (units to the right and up, `CAM_RATE` times a second) the camera goes along, smoothly, so that whoever hits is seen on the beat.
 */
export function* asideFor(l: StepsLayout, look: BeatStepsLook, ratio: number): Search<[Float32Array, Float32Array]> {
  const n = l.cam.length;
  const until = l.ending?.from ?? l.end;
  const zoom = zoomOf(look);
  // The camera may go this far at each moment: sideways, and up or down.
  const may = [0, 1].map(() => ({ least: new Float32Array(n).fill(-99), most: new Float32Array(n).fill(99) }));
  const see = (i: number, v: View3, x: number, y: number, z: number) => {
    const d = [x - v.pos[0], y - v.pos[1], z - v.pos[2]];
    const dot = (a: readonly number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
    const deep = dot(v.fwd);
    may.forEach(({ least, most }, k) => {
      const across = k ? v.up : v.right;
      const c = (1 - 2 * FREE) * Math.tan(v.fov / 2) * (k ? 1 : ratio);
      least[i] = Math.max(least[i], (dot(across) - c * deep) / (across[k] - c * v.fwd[k]));
      most[i] = Math.min(most[i], (dot(across) + c * deep) / (across[k] + c * v.fwd[k]));
    });
  };
  let first = 0;
  for (let i = 0; i < n && l.start + i / CAM_RATE <= until; i++) {
    if (i % 200 === 199) yield;
    const t = l.start + i / CAM_RATE;
    const v = view3(look.camera === "close" ? closeUp(l, t, zoom, 1) : cameraAt(l, t, zoom), look.camera ?? "tilt", t - l.start);
    const b = t < (l.steps[0]?.at ?? 0) ? null : ballAt(l, t);
    for (const side of b ? [-l.r, l.r] : []) see(i, v, b!.x + side, b!.y + side, 0);
    while (first < l.steps.length && l.steps[first].at < t - BEAT / CAM_RATE) first++;
    for (let k = first; k < l.steps.length && l.steps[k].at <= t + BEAT / CAM_RATE; k++) {
      const toy = l.toys!.list[l.steps[k].toy!];
      for (const x of [toy.body.left, toy.body.right]) for (const y of [toy.body.low, toy.body.high]) see(i, v, x, y, toy.at[2]);
    }
  }
  const out: Float32Array[] = [];
  for (const { least, most } of may) {
    let go: Float32Array = new Float32Array(n);
    for (let pass = 0; pass < 12; pass++) {
      yield;
      // (Where there is no room for both it goes between them.)
      go = soften(go.map((x, i) => (least[i] > most[i] ? (least[i] + most[i]) / 2 : clamp(x, least[i], most[i]))), 6);
    }
    const back = (i: number) => (l.ending ? 1 - smooth((l.start + i / CAM_RATE - l.ending.from) / (l.ending.done - l.ending.from)) : 1);
    out.push(soften(go, 3).map((x, i) => x * back(i)));
  }
  return [out[0], out[1]];
}

/** What is seen at a moment. `solid`: drawn by the 3D scene. */
export function seenAt(l: StepsLayout, look: BeatStepsLook, t: number, ratio: number, solid = true): { cam: Cam; seen: View3 } {
  const zoom = l.place ? 1 : zoomOf(look);
  // While the name at the start is read it stands still.
  const at = (t - l.start) * CAM_RATE;
  const free = l.hold ? 1 - sampled(l.hold.still, at) : 1;
  const far = solid && !l.place && look.camera === "close" ? closeUp(l, t, zoom, free) : cameraAt(l, t, zoom);
  const near = l.aside ? { ...far, x: far.x + sampled(l.aside[0], at) * free, y: far.y + sampled(l.aside[1], at) * free } : zoom > 1 ? along(l, t, far, ratio, free) : far;
  const cam = l.hold ? { x: near.x * free, y: near.y, view: near.view * sampled(l.hold.back, at) } : near;
  return { cam, seen: l.place ? frontView(cam.view) : view3(cam, look.camera ?? "tilt", t - l.start, l.ending ? smooth((t - l.ending.from) / Math.max(0.6, l.ending.done - l.ending.from)) : 0) };
}

/** Where a point is in the picture: 0..1 from the left and from the top. */
export function inPicture(v: View3, ratio: number, x: number, y: number, z: number): [number, number] {
  const d = [x - v.pos[0], y - v.pos[1], z - v.pos[2]];
  const dot = (a: readonly number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const k = dot(v.fwd) * Math.tan(v.fov / 2) * 2;
  return [0.5 + dot(v.right) / (k * ratio), 0.5 - dot(v.up) / k];
}
/** What of the wall a point hides: where the line from the eye through it meets the wall. */
export function onWall(v: View3, x: number, y: number, z: number): [number, number] {
  const k = (v.pos[2] - WALL3) / (v.pos[2] - z);
  return [v.pos[0] + (x - v.pos[0]) * k, v.pos[1] + (y - v.pos[1]) * k];
}
/** The place on the wall (or on the ball's way, `z` 0) that is seen there in the picture. */
export function wallAt(v: View3, ratio: number, px: number, py: number, z = WALL3): [number, number] {
  const k = 2 * Math.tan(v.fov / 2);
  const d = [0, 1, 2].map((i) => v.fwd[i] + v.right[i] * (px - 0.5) * k * ratio + v.up[i] * (0.5 - py) * k);
  const far = (z - v.pos[2]) / d[2];
  return [v.pos[0] + d[0] * far, v.pos[1] + d[1] * far];
}
