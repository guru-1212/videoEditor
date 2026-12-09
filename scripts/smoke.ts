/**
 * API smoke test against a running server + worker, using the same calls as the UI:
 * create project → upload music & media → beat analysis → generate (shared engine) → save →
 * export → verify the MP4.
 *
 *   npm run start   (in another terminal)  then  npm run smoke
 *   SMOKE_URL=http://localhost:3000 by default.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { generateReel } from "../src/lib/engine/generator";
import { markersFromAnalysis } from "../src/lib/engine/project";
import type { Asset, BeatAnalysis, Job, Project } from "../src/lib/engine/types";
import { FFPROBE } from "../src/lib/server/ffmpeg";

const BASE = process.env.SMOKE_URL || "http://localhost:3000";
const samples = path.resolve("samples");

// SMOKE_PASSWORD: the deployment's APP_PASSWORD, if it has one.
const AUTH: Record<string, string> = process.env.SMOKE_PASSWORD ? { authorization: `Basic ${Buffer.from(`smoke:${process.env.SMOKE_PASSWORD}`).toString("base64")}` } : {};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(BASE + url, { ...init, headers: { ...AUTH, ...(init?.headers as Record<string, string> | undefined) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${init?.method ?? "GET"} ${url} → ${r.status} ${(j as { error?: string }).error ?? ""}`);
  return j as T;
}
const json = (b: unknown) => ({ body: JSON.stringify(b), headers: { "content-type": "application/json" } });

async function upload(file: string): Promise<Asset> {
  const { asset } = await call<{ asset: Asset }>("/api/assets", {
    method: "POST",
    body: fs.readFileSync(file),
    headers: { "x-file-name": encodeURIComponent(path.basename(file)) },
  });
  return asset;
}

async function waitJob(id: string, label: string, timeout = 300_000): Promise<Job> {
  const t0 = Date.now();
  let last = "";
  for (;;) {
    const { job } = await call<{ job: Job }>(`/api/jobs/${id}`);
    const msg = `${label}: ${Math.round(job.progress * 100)}% ${job.message}`;
    if (msg !== last) console.log(`  ${msg}`);
    last = msg;
    if (job.status === "done") return job;
    if (job.status === "error" || job.status === "canceled") throw new Error(`${label} ${job.status}: ${job.error}`);
    if (Date.now() - t0 > timeout) throw new Error(`${label} timed out`);
    await new Promise((r) => setTimeout(r, 700));
  }
}

async function main() {
  const t0 = Date.now();
  const health = await call<{ workerOnline: boolean }>("/api/health");
  if (!health.workerOnline) throw new Error("Worker is offline");
  console.log("✔ server + worker online");

  const { project: created } = await call<{ project: Project }>("/api/projects", { method: "POST", ...json({ name: "Smoke test" }) });
  console.log(`✔ project ${created.id}`);

  const music = await upload(path.join(samples, "music.wav"));
  const mediaFiles = fs.readdirSync(samples).filter((f) => /\.(jpg|png|mp4|mov)$/i.test(f));
  const media = await Promise.all(mediaFiles.map((f) => upload(path.join(samples, f))));
  console.log(`✔ uploaded music + ${media.length} media`);

  // Wait for processing (thumbnails, proxies, scores).
  const ids = [music.id, ...media.map((m) => m.id)];
  let assets: Asset[] = [];
  for (let i = 0; i < 300; i++) {
    assets = (await call<{ assets: Asset[] }>(`/api/assets?ids=${ids.join(",")}`)).assets;
    if (assets.every((a) => a.status !== "processing")) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const bad = assets.filter((a) => a.status !== "ready");
  if (bad.length) throw new Error(`Processing failed: ${bad.map((a) => `${a.name}: ${a.error}`).join("; ")}`);
  console.log(`✔ all media processed (${assets.filter((a) => a.files.thumb).length} thumbnails)`);

  const { job: aj } = await call<{ job: Job }>("/api/jobs", { method: "POST", ...json({ type: "analyze", projectId: created.id, assetId: music.id, sensitivity: 0.5 }) });
  const done = await waitJob(aj.id, "analysis", 180_000);
  const analysis = done.result!.analysis as BeatAnalysis;
  console.log(`✔ analysis: ${analysis.bpm} BPM, ${analysis.beats.length} beats, sections ${analysis.sections.map((s) => s.label).join(" → ")}`);

  const byId = Object.fromEntries(assets.map((a) => [a.id, a]));
  let project: Project = {
    ...created,
    audioAssetId: music.id,
    analysis,
    analysisStatus: "done",
    beats: markersFromAnalysis(analysis),
    media: media.map((m) => ({ assetId: m.id, selected: true })),
    style: { ...created.style, presetId: "dynamic", reelLength: 15, title: "Smoke test" },
  };
  const gen = generateReel(project, byId, { seed: project.style.seed, styleId: "dynamic", mode: "full" });
  project = { ...project, clips: gen.clips, generation: gen.generation };
  await call(`/api/projects/${project.id}`, { method: "PUT", ...json({ project }) });
  const reread = (await call<{ project: Project }>(`/api/projects/${project.id}`)).project;
  if (reread.clips.length !== gen.clips.length) throw new Error("Saved project differs");
  console.log(`✔ generated + saved: ${gen.generation.cuts} cuts, style ${gen.generation.styleId}, seed ${gen.generation.seed}`);

  const settings = { ...project.exportSettings, resolution: 720, fps: 30, quality: "draft", fileName: "smoke" };
  const { job: rj } = await call<{ job: Job }>("/api/jobs", { method: "POST", ...json({ type: "render", project: reread, settings }) });
  const rendered = await waitJob(rj.id, "export", 600_000);
  const file = String(rendered.result!.file);
  const res = await fetch(`${BASE}/api/files/${file}?download=1`, { headers: AUTH });
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = path.join(samples, "output", "smoke.mp4");
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, buf);
  const probe = spawnSync(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration", "-of", "json", tmp], { encoding: "utf8" });
  const info = JSON.parse(probe.stdout);
  const codecs = info.streams.map((s: { codec_name: string }) => s.codec_name).join("+");
  if (!/h264/.test(codecs) || !/aac/.test(codecs)) throw new Error(`Unexpected codecs ${codecs}`);
  console.log(`✔ export: ${codecs}, ${info.streams[0].width}x${info.streams[0].height}, ${Number(info.format.duration).toFixed(2)}s, ${(buf.length / 1024 / 1024).toFixed(1)} MB → ${tmp}`);

  // SMOKE_KEEP=1 leaves the generated project in place (handy for looking at it in the editor).
  if (process.env.SMOKE_KEEP === "1") console.log(`  kept project ${project.id}`);
  else await call(`/api/projects/${project.id}`, { method: "DELETE" });
  console.log(`\nSmoke test passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

main().catch((e) => {
  console.error(`✖ ${e.message}`);
  process.exit(1);
});
