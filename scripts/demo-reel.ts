/**
 * Builds a complete sample reel end-to-end, exactly like the app does:
 *   synthesize samples → process uploads → librosa beat analysis → generate → export MP4
 *
 * Usage: npx tsx scripts/demo-reel.ts [--style trending] [--res 1080] [--fps 30] [--length 15] [--aspect 9:16]
 * Output: samples/output/demo-<style>.mp4 (+ analysis.json and project.json for inspection)
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};

async function main() {
  const style = arg("style", "trending");
  const res = Number(arg("res", "1080")) as 720 | 1080 | 1440;
  const fps = Number(arg("fps", "30")) as 30 | 60;
  const length = Number(arg("length", "15"));
  const aspect = arg("aspect", "9:16") as "9:16" | "16:9" | "1:1" | "4:5";
  const outDir = path.resolve("samples", "output");
  process.env.DATA_DIR = path.join(os.tmpdir(), `reel-demo-${Date.now()}`);

  const store = await import("../src/lib/server/store");
  const { makeSamples } = await import("./make-samples");
  const { kindOf, extOf, MIME_BY_EXT } = await import("../src/lib/engine/formats");
  const { createContext } = await import("../worker/context");
  const { runProbe } = await import("../worker/jobs/probe");
  const { runAnalyze } = await import("../worker/jobs/analyze");
  const { renderProject } = await import("../worker/jobs/render");
  const { createProject, markersFromAnalysis } = await import("../src/lib/engine/project");
  const { generateReel } = await import("../src/lib/engine/generator");
  type Asset = import("../src/lib/engine/types").Asset;
  type BeatAnalysis = import("../src/lib/engine/types").BeatAnalysis;

  await store.ensureDirs();
  const step = (m: string) => console.log(`\n▶ ${m}`);
  step("Synthesizing sample music, photos and videos");
  const samples = makeSamples(path.join(process.env.DATA_DIR, "samples"), 30);

  const assets: Record<string, Asset> = {};
  const runJob = async (job: Awaited<ReturnType<typeof store.createJob>>, fn: (c: ReturnType<typeof createContext>["ctx"]) => Promise<void>) => {
    const c = createContext(job);
    await fn(c.ctx);
    await c.flush();
    c.dispose();
    return c.getResult();
  };
  step("Processing uploads (probe, thumbnails, previews, scoring)");
  for (const file of [samples.music, ...samples.photos, ...samples.videos]) {
    const name = path.basename(file);
    const id = store.newId("ast");
    const ext = extOf(name);
    const dest = path.join(store.assetDir(id), `original.${ext}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(file, dest);
    await store.saveAsset({ id, kind: kindOf(name)!, name, mime: MIME_BY_EXT[ext], ext, size: 0, createdAt: new Date().toISOString(), folder: null, order: 0, status: "processing", files: { original: store.keyOf(dest) } });
    await runJob(await store.createJob("probe", { payload: { assetId: id } }), runProbe);
    assets[id] = (await store.getAsset(id))!;
    console.log(`  ${name.padEnd(14)} ${assets[id].kind.padEnd(6)} ${assets[id].width ?? ""}x${assets[id].height ?? ""} ${assets[id].duration ? `${assets[id].duration}s` : ""} score=${assets[id].score?.overall ?? "-"}`);
  }
  const music = Object.values(assets).find((a) => a.kind === "audio")!;

  step("Analyzing music with librosa");
  const t0 = Date.now();
  const result = await runJob(await store.createJob("analyze", { payload: { assetId: music.id, sensitivity: 0.5 } }), runAnalyze);
  const analysis = result!.analysis as BeatAnalysis;
  console.log(`  ${analysis.bpm} BPM · ${analysis.beats.length} beats · ${analysis.downbeats.length} downbeats · sections: ${analysis.sections.map((s) => `${s.label}@${s.start.toFixed(1)}s`).join(", ")} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  step(`Generating a "${style}" reel (${length}s, ${aspect})`);
  const project = createProject("prj_demo", `Demo ${style}`);
  project.settings.aspectRatio = aspect;
  project.audioAssetId = music.id;
  project.analysis = analysis;
  project.analysisStatus = "done";
  project.beats = markersFromAnalysis(analysis);
  project.media = Object.values(assets).filter((a) => a.kind !== "audio").map((a) => ({ assetId: a.id, selected: false }));
  project.style.reelLength = length;
  project.style.title = "AI Reel Studio";
  const gen = generateReel(project, assets, { seed: "demo-2026", styleId: style as never, mode: "full" });
  project.clips = gen.clips;
  project.generation = gen.generation;
  const main = project.clips.filter((c) => c.trackId === "v1");
  console.log(`  ${main.length} cuts · song ${gen.generation.songStart.toFixed(2)}–${gen.generation.songEnd.toFixed(2)}s · style ${gen.generation.styleId} · look ${gen.generation.signature.look}`);
  console.log(`  transitions: ${gen.generation.signature.transitions.join(", ")} · motions: ${gen.generation.signature.motions.join(", ")}`);

  step(`Exporting ${res}p ${fps}fps H.264/AAC`);
  await fs.mkdir(outDir, { recursive: true });
  const out = path.join(outDir, `demo-${style}.mp4`);
  const r0 = Date.now();
  let last = -1;
  const r = await renderProject(project, { ...project.exportSettings, resolution: res, fps, aspectRatio: aspect, quality: "high" }, out, {
    onProgress: (p, msg) => {
      const pct = Math.floor(p * 10);
      if (pct !== last) {
        last = pct;
        process.stdout.write(`  ${Math.round(p * 100)}% ${msg}\n`);
      }
    },
  });
  const secs = (Date.now() - r0) / 1000;
  await fs.writeFile(path.join(outDir, `demo-${style}.project.json`), JSON.stringify(project, null, 2));
  await fs.writeFile(path.join(outDir, "analysis.json"), JSON.stringify(analysis, null, 2));
  console.log(`\n✔ ${out}\n  ${r.width}x${r.height} @ ${r.fps}fps · ${r.duration.toFixed(2)}s · ${(r.size / 1024 / 1024).toFixed(1)} MB · rendered in ${secs.toFixed(1)}s (${(r.duration / secs).toFixed(2)}x realtime)`);
  await fs.rm(process.env.DATA_DIR, { recursive: true, force: true });
}

// The warm analyzer process would otherwise keep the script alive after it finishes.
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
