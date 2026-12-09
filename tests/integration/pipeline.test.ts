/**
 * End-to-end pipeline: upload processing → beat analysis → generation → MP4 render → verification.
 * Uses a temporary DATA_DIR and synthesized sample media.
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Asset, BeatAnalysis, Job, Project } from "@/lib/engine/types";

const tmp = path.join(os.tmpdir(), `reel-it-${Date.now()}`);
process.env.DATA_DIR = path.join(tmp, "data");

type Store = typeof import("@/lib/server/store");
let store: Store;
let samples: { music: string; photos: string[]; videos: string[] };
const assets: Record<string, Asset> = {};
let musicId = "";
let analysis: BeatAnalysis;

const hasPython = existsSync(path.join(process.cwd(), "analyzer", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python"));

async function fakeCtx(job: Job) {
  const { createContext } = await import("../../worker/context");
  return createContext(job);
}

async function importFile(file: string): Promise<Asset> {
  const { kindOf, extOf, MIME_BY_EXT } = await import("@/lib/engine/formats");
  const name = path.basename(file);
  const id = store.newId("ast");
  const ext = extOf(name);
  const dest = path.join(store.assetDir(id), `original.${ext}`);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.copyFile(file, dest);
  const asset: Asset = {
    id,
    kind: kindOf(name)!,
    name,
    mime: MIME_BY_EXT[ext],
    ext,
    size: (await fs.stat(dest)).size,
    createdAt: new Date().toISOString(),
    folder: null,
    order: Object.keys(assets).length,
    status: "processing",
    files: { original: store.keyOf(dest) },
  };
  await store.saveAsset(asset);
  const job = await store.createJob("probe", { assetId: id, payload: { assetId: id } });
  const { runProbe } = await import("../../worker/jobs/probe");
  const { ctx, flush, dispose } = await fakeCtx(job);
  await runProbe(ctx);
  await flush();
  dispose();
  const ready = (await store.getAsset(id))!;
  assets[id] = ready;
  return ready;
}

async function ffprobeJson(file: string) {
  const { FFPROBE, run } = await import("@/lib/server/ffmpeg");
  const { stdout } = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]);
  return JSON.parse(stdout.toString());
}

beforeAll(async () => {
  store = await import("@/lib/server/store");
  await store.ensureDirs();
  const { makeSamples } = await import("../../scripts/make-samples");
  samples = makeSamples(path.join(tmp, "samples"), 24);
});

describe("media processing", () => {
  it("probes images: upright dimensions, previews, thumbnail and score", async () => {
    for (const p of samples.photos) await importFile(p);
    const imgs = Object.values(assets).filter((a) => a.kind === "image");
    expect(imgs.length).toBe(samples.photos.length);
    for (const a of imgs) {
      expect(a.status).toBe("ready");
      expect(a.width).toBeGreaterThan(0);
      expect(a.files.thumb).toBeTruthy();
      expect(a.files.preview).toBeTruthy();
      expect(a.files.master).toBeTruthy();
      expect(a.score?.overall).toBeGreaterThanOrEqual(0);
      expect(a.score?.focusX).toBeGreaterThan(0);
    }
    const portrait = imgs.find((a) => a.name === "photo-2.jpg")!;
    expect(portrait.height).toBeGreaterThan(portrait.width!);
  });

  it("probes videos: duration, fps, audio, filmstrip, and a proxy for MOV/HEVC when needed", async () => {
    for (const v of samples.videos) await importFile(v);
    const vids = Object.values(assets).filter((a) => a.kind === "video");
    for (const a of vids) {
      expect(a.status).toBe("ready");
      expect(a.duration).toBeGreaterThan(5);
      expect(a.fps).toBeCloseTo(30, 0);
      expect(a.hasAudio).toBe(true);
      expect(a.files.filmstrip).toBeTruthy();
      // Best-moment analysis covers the whole video.
      expect(a.highlights?.hop).toBeGreaterThan(0);
      expect(a.highlights!.score.length).toBeGreaterThanOrEqual(Math.floor(a.duration! / a.highlights!.hop) - 1);
      for (const v of a.highlights!.score) expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it("backfills best moments for videos that were uploaded before the feature", async () => {
    const v = Object.values(assets).find((a) => a.kind === "video")!;
    await store.saveAsset({ ...v, highlights: undefined });
    const job = await store.createJob("probe", { assetId: v.id, payload: { assetId: v.id, highlightsOnly: true } });
    const { runProbe } = await import("../../worker/jobs/probe");
    const { ctx, flush, dispose } = await fakeCtx(job);
    await runProbe(ctx);
    await flush();
    dispose();
    const after = (await store.getAsset(v.id))!;
    expect(after.status).toBe("ready");
    expect(after.highlights!.score.length).toBe(v.highlights!.score.length);
    expect(after.files).toEqual(v.files); // nothing else was redone
    assets[v.id] = after;
  });

  it("probes audio and rejects corrupt files with a clear error", async () => {
    const music = await importFile(samples.music);
    musicId = music.id;
    expect(music.duration).toBeCloseTo(24, 0);
    const bad = path.join(tmp, "broken.mp4");
    await fs.writeFile(bad, "not a video");
    await expect(importFile(bad)).rejects.toThrow();
    const broken = (await store.listAssets()).find((a) => a.name === "broken.mp4")!;
    expect(broken.status).toBe("error");
    expect(broken.error).toBeTruthy();
  });
});

describe("beat analysis", () => {
  it.runIf(hasPython)("detects ~124 BPM and the drop with librosa", async () => {
    const job = await store.createJob("analyze", { assetId: musicId, payload: { assetId: musicId, sensitivity: 0.5 } });
    const { runAnalyze } = await import("../../worker/jobs/analyze");
    const { ctx, flush, dispose, getResult } = await fakeCtx(job);
    await runAnalyze(ctx);
    await flush();
    dispose();
    analysis = (getResult()!.analysis as BeatAnalysis)!;
    expect(analysis.bpm).toBeGreaterThan(120);
    expect(analysis.bpm).toBeLessThan(128);
    expect(analysis.beats.length).toBeGreaterThan(40);
    expect(analysis.sections.length).toBeGreaterThanOrEqual(2);
    // Energy after the drop (~15.5s) is clearly higher than the intro.
    const e = analysis.energy.values;
    const mean = (a: number, b: number) => e.slice(a * 10, b * 10).reduce((s, x) => s + x, 0) / ((b - a) * 10);
    expect(mean(17, 23)).toBeGreaterThan(mean(2, 14));
    // A section boundary lands on the drop and the louder half is labelled as a drop/chorus.
    const after = analysis.sections.find((s) => Math.abs(s.start - 15.5) < 1);
    expect(after).toBeTruthy();
    expect(["drop", "chorus"]).toContain(after!.label);
  });

  afterAll(async () => {
    const { analyzer } = await import("../../worker/jobs/analyze");
    analyzer.dispose();
  });
});

describe("generate + export", () => {
  it("renders a verified 720p MP4 with synced audio, no black frames, correct size", async () => {
    const { createProject, markersFromAnalysis } = await import("@/lib/engine/project");
    const { generateReel } = await import("@/lib/engine/generator");
    const { fakeAnalysis } = await import("../fixtures");
    const a = analysis ?? fakeAnalysis(24, 124, 15.5);
    const project: Project = createProject("prj_test", "Integration");
    project.audioAssetId = musicId;
    project.analysis = a;
    project.analysisStatus = "done";
    project.beats = markersFromAnalysis(a);
    project.media = Object.values(assets)
      .filter((x) => x.kind !== "audio" && x.status === "ready")
      .map((x) => ({ assetId: x.id, selected: false }));
    project.style.reelLength = 12;
    project.style.title = "Summer";
    // Exercise template text (caption box + exit animation) in the real renderer.
    project.style.textTemplate = "letMeGuess";
    project.style.templateText = { reveal: "summer is back" };
    const res = generateReel(project, { ...assets }, { seed: "it-seed", styleId: "trending", mode: "full" });
    project.clips = res.clips;
    project.generation = res.generation;
    // Give one video clip audible sound to exercise the mixer.
    const vclip = project.clips.find((c) => c.assetId && assets[c.assetId]?.kind === "video");
    if (vclip) vclip.volume = 0.3;

    const { renderProject } = await import("../../worker/jobs/render");
    const out = path.join(tmp, "out", "reel.mp4");
    const progress: number[] = [];
    const t0 = Date.now();
    const r = await renderProject(project, { ...project.exportSettings, resolution: 720, fps: 30, quality: "draft", aspectRatio: "9:16" }, out, {
      onProgress: (p) => void progress.push(p),
    });
    const secs = (Date.now() - t0) / 1000;
    console.log(`rendered ${r.duration.toFixed(2)}s of video in ${secs.toFixed(1)}s (${(r.duration / secs).toFixed(2)}x realtime)`);
    expect(r.width).toBe(720);
    expect(r.height).toBe(1280);
    expect(progress.length).toBeGreaterThan(3);

    const info = await ffprobeJson(out);
    const v = info.streams.find((s: { codec_type: string }) => s.codec_type === "video");
    const au = info.streams.find((s: { codec_type: string }) => s.codec_type === "audio");
    expect(v.codec_name).toBe("h264");
    expect(v.pix_fmt).toBe("yuv420p");
    expect(eval(v.avg_frame_rate)).toBeCloseTo(30, 1);
    expect(au.codec_name).toBe("aac");
    const vDur = Number(v.duration);
    const aDur = Number(au.duration);
    const expected = res.generation.songEnd - res.generation.songStart; // ends on a beat
    expect(expected).toBeGreaterThan(11);
    expect(expected).toBeLessThanOrEqual(12.001);
    expect(Math.abs(vDur - expected)).toBeLessThan(0.1);
    expect(Math.abs(aDur - vDur)).toBeLessThan(0.1); // audio/video aligned

    // No black frames (blackdetect finds nothing longer than 0.2s).
    const { FFMPEG, run } = await import("@/lib/server/ffmpeg");
    const bd = await run(FFMPEG, ["-v", "info", "-i", out, "-vf", "blackdetect=d=0.2:pix_th=0.05", "-an", "-f", "null", "-"]);
    expect(bd.stderr).not.toMatch(/black_start/);

    // The audio is the music: loud after the drop region, not silence.
    const vol = await run(FFMPEG, ["-v", "info", "-i", out, "-af", "volumedetect", "-vn", "-f", "null", "-"]);
    const mean = Number(/mean_volume:\s*(-?[\d.]+)/.exec(vol.stderr)?.[1]);
    expect(mean).toBeGreaterThan(-40);
  });

  it("can be canceled mid-render and leaves no partial file", async () => {
    const { createProject } = await import("@/lib/engine/project");
    const { makeClip } = await import("@/lib/engine/project");
    const img = Object.values(assets).find((x) => x.kind === "image")!;
    const project = createProject("prj_cancel", "Cancel");
    project.clips = [makeClip({ trackId: "v1", type: "media", assetId: img.id, start: 0, duration: 30 })];
    const { renderProject } = await import("../../worker/jobs/render");
    const out = path.join(tmp, "out", "cancel.mp4");
    const ac = new AbortController();
    let frames = 0;
    await expect(
      renderProject(project, { ...project.exportSettings, resolution: 720, fps: 30, quality: "draft" }, out, {
        signal: ac.signal,
        onProgress: () => {
          if (++frames === 3) ac.abort();
        },
      }),
    ).rejects.toThrow(/Cancel/);
    expect(existsSync(out)).toBe(false);
  });
});
