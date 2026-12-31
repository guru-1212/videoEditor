"use client";
/**
 * Procedural demo media for the galleries (templates, transitions, effects). Previews are drawn by
 * the real compositor, so what you see in a gallery is exactly what an export would produce.
 */
import { SurfacePool } from "@/lib/engine/canvas";
import { renderFrame, type RenderEnv } from "@/lib/engine/compositor";
import { buildMotionKeyframes } from "@/lib/engine/motion";
import { generateReel } from "@/lib/engine/generator";
import { createProject, defaultTracks, makeClip, markersFromAnalysis, TRACK_IDS } from "@/lib/engine/project";
import type { RefMusic } from "@/lib/engine/reference";
import { toneOfRgb } from "@/lib/engine/tone";
import { Rng } from "@/lib/engine/random";
import { findStyle, isUserStyleId, type StylePreset } from "@/lib/engine/styles";
import type { Asset, BeatAnalysis, BeatGlowLook, Clip, ClipEffectType, FxSpec, LightSpec, LookId, MotionPreset, Project, StyleId, TransitionType } from "@/lib/engine/types";
import { browserFactory } from "./preview";

const PALETTES: [string, string, string, string][] = [
  ["#ff9a5a", "#ff4f7b", "#2b1055", "#ffe3a3"], // sunset
  ["#0f9b8e", "#3cc6d6", "#062a3d", "#d8fff8"], // lagoon
  ["#7c5cff", "#c56bff", "#140a33", "#f1e6ff"], // violet night
  ["#f6d365", "#fda085", "#4a2a12", "#fff6d8"], // desert
  ["#43e97b", "#38f9d7", "#06301f", "#eafff4"], // forest
  ["#4facfe", "#00f2fe", "#08213f", "#e7f7ff"], // sky
];

let cache: { canvases: HTMLCanvasElement[]; assets: Record<string, Asset> } | null = null;

function paint(i: number, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const [a, b, dark, light] = PALETTES[i % PALETTES.length];
  const rng = new Rng(`demo${i}`);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, b);
  sky.addColorStop(0.55, a);
  sky.addColorStop(1, dark);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  // sun / moon
  const sx = w * rng.range(0.25, 0.75);
  const sy = h * rng.range(0.22, 0.42);
  const sr = Math.min(w, h) * rng.range(0.1, 0.16);
  const glow = g.createRadialGradient(sx, sy, sr * 0.3, sx, sy, sr * 3);
  glow.addColorStop(0, `${light}cc`);
  glow.addColorStop(1, `${light}00`);
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  g.fillStyle = light;
  g.beginPath();
  g.arc(sx, sy, sr, 0, Math.PI * 2);
  g.fill();
  // mountain layers
  for (let layer = 0; layer < 3; layer++) {
    const base = h * (0.58 + layer * 0.12);
    g.fillStyle = layer === 2 ? dark : `${dark}${["88", "bb", "ff"][layer]}`;
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(0, base);
    const n = 5 + layer * 2;
    for (let k = 0; k <= n; k++) {
      const x = (k / n) * w;
      const y = base - rng.range(0.02, 0.16) * h * (1 - layer * 0.25);
      g.lineTo(x, y);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
  }
  // big letter so transitions read clearly
  g.fillStyle = "#ffffffe6";
  g.font = `900 ${Math.round(h * 0.2)}px Inter, system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "#0008";
  g.shadowBlur = h * 0.02;
  g.fillText(String.fromCharCode(65 + i), w / 2, h * 0.8);
  return c;
}

export function demoMedia() {
  if (cache) return cache;
  const canvases: HTMLCanvasElement[] = [];
  const assets: Record<string, Asset> = {};
  for (let i = 0; i < PALETTES.length; i++) {
    const w = i % 3 === 2 ? 640 : 432;
    const h = i % 3 === 2 ? 432 : 768; // one landscape image per 3 to show framing
    canvases.push(paint(i, w, h));
    const id = `demo${i}`;
    assets[id] = {
      id,
      kind: "image",
      name: `Demo ${i + 1}`,
      mime: "image/png",
      ext: "png",
      size: 0,
      createdAt: "",
      folder: null,
      order: i,
      status: "ready",
      width: w,
      height: h,
      files: { original: "" },
    };
  }
  cache = { canvases, assets };
  return cache;
}

type Scene = Pick<Project, "tracks" | "clips" | "settings">;

const ATHLETE = "athlete";
let athleteCache: { picture: HTMLCanvasElement; mask: HTMLCanvasElement } | null = null;

/** Someone doing a pull-up in front of a brick wall, seen from behind: drawn by code, with the mask of who is in it. */
function athlete() {
  if (athleteCache) return athleteCache;
  const [w, h] = [432, 768];
  const make = () => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return [c, c.getContext("2d")!] as const;
  };
  const [mask, m] = make();
  const limb = (g: CanvasRenderingContext2D, pts: number[][], width: number) => {
    g.lineWidth = width;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const both = (draw: (s: number) => void) => [-1, 1].forEach(draw);
  const X = (s: number, d: number) => w / 2 + s * d;
  const torso = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(w / 2, 248);
    g.bezierCurveTo(w / 2 + 40, 252, w / 2 + 84, 262, w / 2 + 88, 296);
    g.bezierCurveTo(w / 2 + 84, 350, w / 2 + 52, 400, w / 2 + 50, 452);
    g.lineTo(w / 2 - 50, 452);
    g.bezierCurveTo(w / 2 - 52, 400, w / 2 - 84, 350, w / 2 - 88, 296);
    g.bezierCurveTo(w / 2 - 84, 262, w / 2 - 40, 252, w / 2, 248);
    g.fill();
  };
  const body = (g: CanvasRenderingContext2D, skin: string, cloth: string, hair: string) => {
    g.fillStyle = g.strokeStyle = skin;
    both((s) => {
      limb(g, [[X(s, 74), 280], [X(s, 142), 250]], 42);
      limb(g, [[X(s, 142), 250], [X(s, 128), 152]], 31);
      limb(g, [[X(s, 127), 150], [X(s, 127), 136]], 34);
      limb(g, [[X(s, 26), 590], [X(s, 20), 672]], 32);
    });
    torso(g);
    limb(g, [[w / 2, 262], [w / 2, 222]], 42);
    g.fillStyle = g.strokeStyle = cloth;
    both((s) => limb(g, [[X(s, 25), 462], [X(s, 27), 585]], 56));
    both((s) => limb(g, [[X(s, 19), 678], [X(s, 17), 704]], 34));
    g.fillStyle = hair;
    g.beginPath();
    g.ellipse(w / 2, 196, 33, 41, 0, 0, Math.PI * 2);
    g.fill();
  };
  body(m, "#fff", "#fff", "#fff");

  const [picture, g] = make();
  const rng = new Rng("athlete");
  g.fillStyle = "#4c5055";
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < 17; y++)
    for (let x = -1; x < 6; x++) {
      const v = Math.round(rng.range(84, 116));
      g.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      g.fillRect(x * 88 + (y & 1 ? 44 : 0), y * 40, 85, 37);
    }
  g.fillStyle = "#33363b";
  g.fillRect(0, 680, w, 90);
  g.fillStyle = "#9aa0a8";
  g.fillRect(0, 138, w, 13);
  g.fillStyle = "#5b6068";
  g.fillRect(0, 146, w, 5);
  // The body, then its muscles as soft light and shade, kept inside the body.
  const [who, p] = make();
  body(p, "#b57f5e", "#1d2026", "#2b211c");
  p.globalCompositeOperation = "source-atop";
  p.filter = "blur(7px)";
  both((s) => {
    p.strokeStyle = "rgba(255,214,180,0.75)";
    limb(p, [[X(s, 58), 284], [X(s, 46), 330], [X(s, 30), 378]], 15);
    limb(p, [[X(s, 84), 268], [X(s, 138), 242]], 13);
    limb(p, [[X(s, 134), 236], [X(s, 122), 160]], 10);
    p.strokeStyle = "rgba(60,28,16,0.8)";
    limb(p, [[X(s, 7), 276], [X(s, 6), 440]], 8);
    limb(p, [[X(s, 82), 312], [X(s, 56), 402]], 13);
    limb(p, [[X(s, 92), 292], [X(s, 146), 266]], 9);
  });
  g.drawImage(who, 0, 0);
  athleteCache = { picture, mask };
  return athleteCache;
}

/** "Beat Glow" on a drawn athlete, 120 BPM; the last second is the big moment. */
export function glowScenePreview(look: BeatGlowLook): { scene: Scene; length: number } {
  const hits = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((t, i) => ({ t, p: 0.9, ...(i % 2 && { clap: true }) }));
  const c = makeClip({ id: "athlete", trackId: TRACK_IDS.main, type: "media", assetId: ATHLETE, start: 0, duration: 4 });
  const l = makeClip({ id: "glow", trackId: TRACK_IDS.light, type: "fx", start: 0, duration: 4, fx: { kind: "beatGlow", intensity: 1, glow: { ...look, song: { assetId: "", from: 0, hits, drop: { from: 2.5, to: 4 } } } } });
  return { scene: scene([c, l]), length: 4 };
}

export function demoEnv(W: number, H: number): RenderEnv {
  const { canvases, assets } = demoMedia();
  return {
    pool: new SurfacePool(browserFactory, W, H),
    factory: browserFactory,
    assets: { ...assets, [ATHLETE]: { ...assets.demo0, id: ATHLETE, name: "Demo athlete" } },
    quality: "preview",
    getMask: (_clip, asset) => (asset.id === ATHLETE ? athlete().mask : null),
    getFrame: (_clip, asset) => {
      if (asset.id === ATHLETE) {
        const c = athlete().picture;
        return { image: c, width: c.width, height: c.height };
      }
      const c = canvases[Number(asset.id.slice(4))];
      return c ? { image: c, width: c.width, height: c.height } : null;
    },
  };
}

function scene(clips: Clip[]): Scene {
  return { tracks: defaultTracks(), clips, settings: { aspectRatio: "9:16", fps: 30, background: "#000", safeZones: false } };
}

function media(i: number, start: number, duration: number, extra: Partial<Clip> = {}): Clip {
  return makeClip({ id: `m${i}-${start}`, trackId: TRACK_IDS.main, type: "media", assetId: `demo${i % PALETTES.length}`, start, duration, ...extra });
}

/** Two shots with a transition at t = 1.2 s (loop 0..2.4 s). */
export function transitionScene(type: TransitionType, duration = 0.8): { scene: Scene; length: number } {
  return {
    scene: scene([media(0, 0, 1.2), media(1, 1.2, 1.2, { transitionIn: { type, duration, easing: "easeInOut", intensity: 1 } })]),
    length: 2.4,
  };
}

export function motionScene(preset: MotionPreset, length = 2.4, imageIndex = 2): { scene: Scene; length: number } {
  const c = media(imageIndex, 0, length, { fit: "cover" });
  c.motion = { preset, intensity: 1 };
  c.keyframes = buildMotionKeyframes(c.motion, { duration: length, beats: [0.6, 1.2, 1.8], seed: preset });
  return { scene: scene([c]), length };
}

export function lookScene(look: LookId, imageIndex = 0): { scene: Scene; length: number } {
  const c = media(imageIndex, 0, 2.4, { look });
  c.motion = { preset: "kenBurns", intensity: 0.5 };
  c.keyframes = buildMotionKeyframes(c.motion, { duration: 2.4, seed: look });
  return { scene: scene([c]), length: 2.4 };
}

export function fxScene(fx: FxSpec, imageIndex = 3): { scene: Scene; length: number } {
  const base = media(imageIndex, 0, 2.4);
  const hits = [0.3, 1.0, 1.7].map((t, k) =>
    makeClip({ id: `fx${k}`, trackId: TRACK_IDS.fx, type: "fx", start: t, duration: fx.kind === "adjust" ? 2.4 - t : 0.45, fx }),
  );
  // A blur layer: blurred for most of the clip, clearing at its end.
  if (fx.kind === "blur") return { scene: scene([base, { ...hits[0], start: 0, duration: 1.8, fadeOut: 0.6 }]), length: 2.4 };
  return { scene: scene(fx.kind === "adjust" ? [base, { ...hits[0], start: 0, duration: 2.4 }] : [base, ...hits]), length: 2.4 };
}

/** A photo with a light layer over it (Effects › Light & atmosphere). */
export function lightScene(light: LightSpec, intensity = 1, imageIndex = 0): { scene: Scene; length: number } {
  const c = media(imageIndex, 0, 3);
  c.motion = { preset: "kenBurns", intensity: 0.5 };
  c.keyframes = buildMotionKeyframes(c.motion, { duration: 3, seed: light.kind });
  const l = makeClip({ id: "light", trackId: TRACK_IDS.light, type: "fx", start: 0, duration: 3, fx: { kind: "light", intensity, opacity: 1, light } });
  return { scene: scene([c, l]), length: 3 };
}

export function renderScene(canvas: HTMLCanvasElement, s: Scene, t: number, env: RenderEnv) {
  renderFrame({ canvas, ctx: canvas.getContext("2d")!, width: canvas.width, height: canvas.height }, s, t, env);
}

/** A short reel generated by the real generator for a style, from the demo images (no music: 120 BPM grid). */
export function styleScene(
  styleId: StyleId | "auto",
  seed = "preview",
  length = 8,
  title = "",
  textTemplate = "none",
  templateText: Record<string, string> = {},
  /** A user template that may not be saved yet (or the project's copy of one). */
  custom: StylePreset | null = null,
): { scene: Scene; length: number } {
  const { assets } = demoMedia();
  const p = createProject("demo", "Demo");
  p.media = Object.keys(assets).map((assetId) => ({ assetId, selected: true }));
  p.style = { ...p.style, presetId: styleId, seed, reelLength: length, title, textTemplate, templateText, custom: isUserStyleId(styleId) ? (custom?.id === styleId ? custom : findStyle(styleId)) : null };
  try {
    const res = generateReel(p, assets, { seed, styleId, mode: "full" });
    return { scene: scene(res.clips), length: Math.max(1, Math.max(...res.clips.map((c) => c.start + c.duration))) };
  } catch {
    return { scene: scene([media(0, 0, length)]), length };
  }
}

/**
 * The template's copy of its own reel, on the reel's own music with sample photos: what the reel
 * editor shows next to the original, moment for moment.
 */
export function copyScene(custom: StylePreset, music: RefMusic, duration: number): { scene: Scene; length: number } {
  const { canvases, assets: samples } = demoMedia();
  // With their colour measured, so a copied grade shows on the sample photos too.
  const assets: Record<string, Asset> = Object.fromEntries(
    Object.entries(samples).map(([id, a]) => {
      const small = document.createElement("canvas");
      small.width = 32;
      small.height = 32;
      const g = small.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(canvases[Number(id.slice(4))], 0, 0, 32, 32);
      const tone = toneOfRgb(g.getImageData(0, 0, 32, 32).data.filter((_, i) => i % 4 !== 3));
      return [id, { ...a, score: { sharpness: 0.5, brightness: tone.y, colorfulness: tone.sat, focusX: 0.5, focusY: 0.5, overall: 0.5, dominant: "#808080", tone } }];
    }),
  );
  const p = createProject("demo", "Demo");
  p.media = Object.keys(assets).map((assetId) => ({ assetId, selected: true }));
  p.style = { ...p.style, presetId: custom.id, seed: "copy", reelLength: Math.max(2, Math.round(duration)), textTemplate: "none", custom, orderMode: "library" };
  if (music) {
    const analysis: BeatAnalysis = { version: 1, duration, sampleRate: 22050, bpm: music.bpm, bpmConfidence: 1, meter: 4, beats: music.beats, downbeats: music.downbeats, onsets: music.onsets ?? [], energy: music.energy, tempoCurve: [], tempoChanges: [], sections: music.sections, params: { sensitivity: 0.5, manualBpm: null }, analyzedAt: "" };
    p.audioAssetId = "music";
    p.analysis = analysis;
    p.analysisStatus = "done";
    p.beats = markersFromAnalysis(analysis);
    assets.music = { ...assets.demo0, id: "music", kind: "audio", duration };
  }
  try {
    const res = generateReel(p, assets, { seed: "copy", styleId: custom.id, mode: "full" });
    return { scene: scene(res.clips.filter((c) => c.type !== "audio")), length: duration };
  } catch {
    return { scene: scene([media(0, 0, duration)]), length: duration };
  }
}

export function clipEffectScene(type: ClipEffectType): { scene: Scene; length: number } {
  const c = media(4, 0, 2.4, { effects: [{ id: "e", type, enabled: true, amount: 0.85 }] });
  c.motion = { preset: type === "motionBlur" ? "panRight" : "zoomIn", intensity: 1.3 };
  c.keyframes = buildMotionKeyframes(c.motion, { duration: 2.4, seed: type });
  return { scene: scene([c]), length: 2.4 };
}
