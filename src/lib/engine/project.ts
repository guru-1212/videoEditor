import { newSeed } from "./random";
import type { BeatAnalysis, BeatMarker, Clip, ExportSettings, Project, Track } from "./types";
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, SCHEMA_VERSION } from "./types";

export const TRACK_IDS = {
  text: "text",
  fx: "fx",
  light: "light",
  grade: "grade",
  overlay: "v2",
  main: "v1",
  music: "a1",
  audio2: "a2",
} as const;

export function defaultTracks(): Track[] {
  const t = (id: string, kind: Track["kind"], name: string): Track => ({
    id,
    kind,
    name,
    locked: false,
    muted: false,
    solo: false,
    hidden: false,
  });
  return [
    t(TRACK_IDS.text, "text", "Titles"),
    t(TRACK_IDS.fx, "fx", "Beat FX"),
    t(TRACK_IDS.light, "fx", "Light"),
    t(TRACK_IDS.grade, "fx", "Colour"),
    t(TRACK_IDS.overlay, "video", "Overlay"),
    t(TRACK_IDS.main, "video", "Main"),
    t(TRACK_IDS.music, "audio", "Music"),
    t(TRACK_IDS.audio2, "audio", "Audio 2"),
  ];
}

export const DEFAULT_EXPORT: ExportSettings = {
  preset: "reel",
  resolution: 1080,
  fps: 30,
  quality: "high",
  bitrate: null,
  aspectRatio: "9:16",
  audioVolume: 1,
  // Empty: named after the theme, the date and the time (file-name.ts).
  fileName: "",
};

export function createProject(id: string, name: string): Project {
  const now = new Date().toISOString();
  return {
    id,
    name,
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    settings: { aspectRatio: "9:16", fps: 30, background: "#000000", safeZones: false },
    audioAssetId: null,
    analysis: null,
    analysisStatus: "none",
    beatSettings: { sensitivity: 0.5, manualBpm: null },
    beats: [],
    media: [],
    tracks: defaultTracks(),
    clips: [],
    style: {
      presetId: "auto",
      seed: newSeed(),
      reelLength: 30,
      songStart: null,
      songPart: "start",
      orderMode: "smart",
      intensity: 1,
      beatFx: true,
      title: "",
      textTemplate: "none",
      templateText: {},
      smartMoments: true,
      autoColor: true,
    },
    generation: null,
    exportSettings: { ...DEFAULT_EXPORT },
    versions: [],
    wizardStep: 0,
  };
}

let idCounter = 0;
export function uid(prefix = "c"): string {
  idCounter = (idCounter + 1) % 1e6;
  const rnd = Math.floor(Math.random() * 1e9).toString(36);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rnd}`;
}

/** A blank clip with all defaults; callers override what they need. */
export function makeClip(partial: Partial<Clip> & Pick<Clip, "trackId" | "type" | "start" | "duration">): Clip {
  return {
    id: uid("clip"),
    sourceIn: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    fit: "cover",
    transform: { ...DEFAULT_TRANSFORM },
    keyframes: {},
    motion: null,
    transitionIn: null,
    color: { ...DEFAULT_COLOR },
    look: "none",
    effects: [],
    locked: false,
    ...partial,
  };
}

/** Is there something to see: a photo or video, or a falling ball (which needs none)? */
export const hasPicture = (clips: readonly Pick<Clip, "type" | "fx">[]): boolean => clips.some((c) => c.type === "media" || c.fx?.kind === "beatSteps");

/** Bring older/partial project JSON up to the current schema (tolerant loader). */
export function migrateProject(raw: Partial<Project> & { id: string; name: string }): Project {
  const base = createProject(raw.id, raw.name);
  const p: Project = {
    ...base,
    ...raw,
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    style: { ...base.style, ...(raw.style ?? {}) },
    // ("my-reel" was every reel's name before 1.0.71, not one the user wrote.)
    exportSettings: { ...base.exportSettings, ...(raw.exportSettings ?? {}), ...(raw.exportSettings?.fileName === "my-reel" && { fileName: "" }) },
    beatSettings: { ...base.beatSettings, ...(raw.beatSettings ?? {}) },
    tracks: raw.tracks?.length ? raw.tracks : base.tracks,
    clips: (raw.clips ?? []).map((c) => makeClip({ ...c })),
    media: raw.media ?? [],
    beats: raw.beats ?? [],
    versions: raw.versions ?? [],
    schemaVersion: SCHEMA_VERSION,
  };
  // Ensure every default track exists (older projects may predate some).
  for (const t of base.tracks) if (!p.tracks.some((x) => x.id === t.id)) p.tracks.push(t);
  const order = base.tracks.map((t) => t.id);
  p.tracks.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
  return p;
}

/* ------------------------------------------------------------------ */
/* Beat markers                                                        */
/* ------------------------------------------------------------------ */

/**
 * Convert a fresh analysis into editable markers, preserving markers the user locked or
 * added by hand.
 */
export function markersFromAnalysis(analysis: BeatAnalysis, previous: BeatMarker[] = []): BeatMarker[] {
  const keep = previous.filter((m) => m.locked || m.manual);
  const out: BeatMarker[] = keep.map((m) => ({ ...m }));
  for (const b of analysis.beats) {
    if (keep.some((m) => Math.abs(m.time - b.time) < 0.07)) continue;
    out.push({
      id: uid("beat"),
      time: b.time,
      strength: b.strength,
      downbeat: b.isDownbeat,
      locked: false,
      manual: false,
      ...(b.bass ? { bass: true } : {}),
      ...(b.inst ? { inst: b.inst } : {}),
      ...(b.level != null ? { level: b.level } : {}),
      ...(b.db != null ? { db: b.db } : {}),
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Median beat period near time t (seconds per beat). */
export function beatPeriodAt(beats: { time: number }[], t: number, fallback = 0.5): number {
  if (beats.length < 2) return fallback;
  let i = beats.findIndex((b) => b.time >= t);
  if (i < 0) i = beats.length - 1;
  const lo = Math.max(1, i - 4);
  const hi = Math.min(beats.length - 1, i + 4);
  const gaps: number[] = [];
  for (let k = lo; k <= hi; k++) gaps.push(beats[k].time - beats[k - 1].time);
  gaps.sort((a, b) => a - b);
  const m = gaps[Math.floor(gaps.length / 2)];
  return m > 0.1 && m < 3 ? m : fallback;
}

export function nearestBeat(beats: { time: number }[], t: number): number | null {
  let best: number | null = null;
  let bd = Infinity;
  for (const b of beats) {
    const d = Math.abs(b.time - t);
    if (d < bd) {
      bd = d;
      best = b.time;
    }
  }
  return best;
}

/** Normalised energy 0..1 at a song time. */
export function energyAt(analysis: BeatAnalysis | null, songTime: number): number {
  if (!analysis || !analysis.energy.values.length) return 0.5;
  const { hop, values } = analysis.energy;
  const i = Math.max(0, Math.min(values.length - 1, Math.round(songTime / hop)));
  return values[i];
}

/** Mean energy over [a, b] in song time. */
export function meanEnergy(analysis: BeatAnalysis | null, a: number, b: number): number {
  if (!analysis || !analysis.energy.values.length) return 0.5;
  const { hop, values } = analysis.energy;
  const i0 = Math.max(0, Math.floor(a / hop));
  const i1 = Math.min(values.length, Math.max(i0 + 1, Math.ceil(b / hop)));
  let s = 0;
  for (let i = i0; i < i1; i++) s += values[i];
  return s / Math.max(1, i1 - i0);
}

/** Synthetic beat grid used when there is no music. */
export function syntheticBeats(duration: number, bpm = 120): BeatMarker[] {
  const period = 60 / bpm;
  const out: BeatMarker[] = [];
  for (let i = 0, t = 0; t < duration; i++, t = i * period) {
    out.push({ id: uid("beat"), time: Math.round(t * 1000) / 1000, strength: i % 4 === 0 ? 0.9 : 0.5, downbeat: i % 4 === 0, locked: false, manual: false });
  }
  return out;
}
