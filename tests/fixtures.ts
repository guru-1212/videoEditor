import { createProject, markersFromAnalysis } from "@/lib/engine/project";
import type { Asset, BeatAnalysis, Project } from "@/lib/engine/types";

/** Synthetic analysis: steady tempo, 4/4, quiet intro then a loud drop. */
export function fakeAnalysis(duration = 60, bpm = 120, dropAt = 20): BeatAnalysis {
  const period = 60 / bpm;
  const beats = [];
  for (let i = 0, t = 0.25; t < duration; i++, t = 0.25 + i * period) {
    beats.push({
      time: Math.round(t * 1000) / 1000,
      strength: i % 4 === 0 ? 0.95 : i % 2 === 0 ? 0.6 : 0.35,
      isDownbeat: i % 4 === 0,
      bar: Math.floor(i / 4) + 1,
      beatInBar: (i % 4) + 1,
      type: (i % 4 === 0 ? "strong" : "weak") as "strong" | "weak",
    });
  }
  const values = Array.from({ length: Math.round(duration / 0.1) }, (_, i) => (i * 0.1 < dropAt ? 0.3 : 0.9));
  return {
    version: 1,
    duration,
    sampleRate: 22050,
    bpm,
    bpmConfidence: 0.9,
    meter: 4,
    beats,
    downbeats: beats.filter((b) => b.isDownbeat).map((b) => b.time),
    onsets: [],
    energy: { hop: 0.1, values },
    tempoCurve: [],
    tempoChanges: [],
    sections: [
      { start: 0, end: dropAt, label: "intro", energy: 0.3 },
      { start: dropAt, end: duration, label: "drop", energy: 0.9 },
    ],
    params: { sensitivity: 0.5, manualBpm: null },
    analyzedAt: new Date(0).toISOString(),
  };
}

export function fakeAssets(n = 8, video = 0): Record<string, Asset> {
  const out: Record<string, Asset> = {};
  for (let i = 0; i < n + video; i++) {
    const isVideo = i >= n;
    const id = `asset${i}`;
    out[id] = {
      id,
      kind: isVideo ? "video" : "image",
      name: `${isVideo ? "clip" : "photo"}-${i}`,
      mime: isVideo ? "video/mp4" : "image/jpeg",
      ext: isVideo ? "mp4" : "jpg",
      size: 1000,
      createdAt: new Date(0).toISOString(),
      folder: null,
      order: i,
      status: "ready",
      width: i % 3 === 0 ? 1920 : 1080,
      height: i % 3 === 0 ? 1080 : 1920,
      duration: isVideo ? 12 : undefined,
      files: { original: `assets/${id}/original` },
      score: { sharpness: (i % 5) / 5, brightness: 0.5, colorfulness: 0.5, focusX: 0.5, focusY: 0.4, overall: (i % 7) / 7, dominant: "#888888" },
    };
  }
  return out;
}

export function fakeProject(opts: { assets?: Record<string, Asset>; duration?: number; reelLength?: Project["style"]["reelLength"] } = {}): {
  project: Project;
  assets: Record<string, Asset>;
} {
  const assets = opts.assets ?? fakeAssets();
  const project = createProject("p1", "Test");
  const analysis = fakeAnalysis(opts.duration ?? 60);
  project.audioAssetId = "music";
  assets.music = { ...Object.values(assets)[0], id: "music", kind: "audio", name: "song", duration: analysis.duration, width: undefined, height: undefined };
  project.analysis = analysis;
  project.analysisStatus = "done";
  project.beats = markersFromAnalysis(analysis);
  project.media = Object.values(assets)
    .filter((a) => a.kind !== "audio")
    .map((a) => ({ assetId: a.id, selected: false }));
  project.style.reelLength = opts.reelLength ?? 30;
  return { project, assets };
}
