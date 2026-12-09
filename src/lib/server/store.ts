/**
 * Local file store. Everything lives under DATA_DIR (default ./data):
 *
 *   data/projects/<id>.json         project documents (timeline JSON)
 *   data/assets/<id>/asset.json     asset metadata
 *   data/assets/<id>/original.<ext> uploaded file (+ thumb.jpg, filmstrip.jpg, proxy.mp4, audio.wav …)
 *   data/jobs/<id>.json             background jobs (analyze / probe / render)
 *   data/renders/<jobId>/*.mp4      exports
 *   data/library.json               media-library folders
 *
 * Writes are atomic (temp file + rename) so a crash never leaves half-written JSON.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createProject, migrateProject } from "../engine/project";
import { projectDuration } from "../engine/compositor";
import type { Asset, Job, JobType, Project, ProjectSummary } from "../engine/types";

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), "data"));

export const dirs = {
  projects: path.join(DATA_DIR, "projects"),
  assets: path.join(DATA_DIR, "assets"),
  jobs: path.join(DATA_DIR, "jobs"),
  renders: path.join(DATA_DIR, "renders"),
  tmp: path.join(DATA_DIR, "tmp"),
};

let ensured = false;
export async function ensureDirs() {
  if (ensured) return;
  await Promise.all(Object.values(dirs).map((d) => fs.mkdir(d, { recursive: true })));
  ensured = true;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
export function assertId(id: string) {
  if (!SAFE_ID.test(id)) throw new HttpError(400, "Invalid id");
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/* ------------------------------------------------------------------ */
/* JSON helpers                                                        */
/* ------------------------------------------------------------------ */

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export async function writeJsonAtomic(file: string, data: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data));
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e) {
      // Windows can briefly lock a file being read; retry a few times.
      if (attempt >= 8) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
}

/** Resolve a storage key (relative path) inside DATA_DIR, refusing traversal. */
export function resolveKey(key: string): string {
  const abs = path.resolve(DATA_DIR, key);
  if (!abs.startsWith(DATA_DIR + path.sep)) throw new HttpError(400, "Invalid path");
  return abs;
}

export function keyOf(abs: string): string {
  return path.relative(DATA_DIR, abs).split(path.sep).join("/");
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

const projectFile = (id: string) => path.join(dirs.projects, `${id}.json`);

export async function getProject(id: string): Promise<Project | null> {
  assertId(id);
  const raw = await readJson<Project>(projectFile(id));
  return raw ? migrateProject(raw) : null;
}

export async function saveProject(p: Project): Promise<Project> {
  assertId(p.id);
  await ensureDirs();
  const next = { ...p, updatedAt: new Date().toISOString() };
  await writeJsonAtomic(projectFile(p.id), next);
  return next;
}

export async function createNewProject(name?: string): Promise<Project> {
  await ensureDirs();
  const p = createProject(newId("prj"), name?.trim() || "Untitled reel");
  return saveProject(p);
}

export async function duplicateProject(id: string): Promise<Project> {
  const p = await getProject(id);
  if (!p) throw new HttpError(404, "Project not found");
  const copy: Project = {
    ...structuredClone(p),
    id: newId("prj"),
    name: `${p.name} (copy)`,
    createdAt: new Date().toISOString(),
    analysisJobId: undefined,
  };
  return saveProject(copy);
}

export async function deleteProject(id: string) {
  assertId(id);
  await fs.rm(projectFile(id), { force: true });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await ensureDirs();
  const files = (await fs.readdir(/*turbopackIgnore: true*/ dirs.projects)).filter((f) => f.endsWith(".json"));
  const out: ProjectSummary[] = [];
  for (const f of files) {
    const p = await readJson<Project>(path.join(dirs.projects, f)).catch(() => null);
    if (!p) continue;
    const proj = migrateProject(p);
    const first = proj.clips.filter((c) => c.trackId === "v1").sort((a, b) => a.start - b.start)[0] ?? proj.clips.find((c) => c.type === "media");
    let thumb: string | null = null;
    if (first?.assetId) {
      const a = await getAsset(first.assetId).catch(() => null);
      thumb = a?.files.thumb ?? null;
    } else if (proj.media[0]) {
      const a = await getAsset(proj.media[0].assetId).catch(() => null);
      thumb = a?.files.thumb ?? null;
    }
    out.push({
      id: proj.id,
      name: proj.name,
      createdAt: proj.createdAt,
      updatedAt: proj.updatedAt,
      aspectRatio: proj.settings.aspectRatio,
      duration: projectDuration(proj),
      clipCount: proj.clips.filter((c) => c.type === "media").length,
      thumb,
      styleId: proj.generation?.styleId ?? null,
      bpm: proj.analysis?.bpm ?? null,
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

export const assetDir = (id: string) => path.join(dirs.assets, id);
const assetFile = (id: string) => path.join(assetDir(id), "asset.json");

export async function getAsset(id: string): Promise<Asset | null> {
  assertId(id);
  return readJson<Asset>(assetFile(id));
}

export async function saveAsset(a: Asset): Promise<Asset> {
  assertId(a.id);
  await writeJsonAtomic(assetFile(a.id), a);
  return a;
}

export async function updateAsset(id: string, patch: Partial<Asset>): Promise<Asset> {
  const a = await getAsset(id);
  if (!a) throw new HttpError(404, "Asset not found");
  return saveAsset({ ...a, ...patch, id: a.id });
}

export async function listAssets(): Promise<Asset[]> {
  await ensureDirs();
  const ids = await fs.readdir(/*turbopackIgnore: true*/ dirs.assets);
  const out: Asset[] = [];
  for (const id of ids) {
    const a = await readJson<Asset>(assetFile(id)).catch(() => null);
    if (a) out.push(a);
  }
  return out.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

export async function deleteAsset(id: string) {
  assertId(id);
  await fs.rm(assetDir(id), { recursive: true, force: true });
}

/* ------------------------------------------------------------------ */
/* Library folders                                                     */
/* ------------------------------------------------------------------ */

const libraryFile = () => path.join(DATA_DIR, "library.json");

export async function getFolders(): Promise<string[]> {
  const lib = await readJson<{ folders: string[] }>(libraryFile());
  const assets = await listAssets();
  const set = new Set([...(lib?.folders ?? []), ...assets.map((a) => a.folder).filter((f): f is string => !!f)]);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export async function setFolders(folders: string[]) {
  await writeJsonAtomic(libraryFile(), { folders: [...new Set(folders)].filter(Boolean) });
}

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

const jobFile = (id: string) => path.join(dirs.jobs, `${id}.json`);
export const cancelFile = (id: string) => path.join(dirs.jobs, `${id}.cancel`);

export async function createJob(type: JobType, init: Partial<Job> & { payload: Record<string, unknown> }): Promise<Job> {
  await ensureDirs();
  const job: Job = {
    id: newId("job"),
    type,
    status: "queued",
    progress: 0,
    message: "Queued",
    createdAt: new Date().toISOString(),
    attempts: 0,
    ...init,
  };
  await writeJsonAtomic(jobFile(job.id), job);
  return job;
}

export async function getJob(id: string): Promise<Job | null> {
  assertId(id);
  return readJson<Job>(jobFile(id));
}

export async function saveJob(job: Job) {
  await writeJsonAtomic(jobFile(job.id), job);
}

export async function listJobs(filter: { projectId?: string; type?: JobType; status?: Job["status"][] } = {}): Promise<Job[]> {
  await ensureDirs();
  const files = (await fs.readdir(/*turbopackIgnore: true*/ dirs.jobs)).filter((f) => f.endsWith(".json"));
  const out: Job[] = [];
  for (const f of files) {
    const j = await readJson<Job>(path.join(dirs.jobs, f)).catch(() => null);
    if (!j) continue;
    if (filter.projectId && j.projectId !== filter.projectId) continue;
    if (filter.type && j.type !== filter.type) continue;
    if (filter.status && !filter.status.includes(j.status)) continue;
    out.push(j);
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function requestCancel(id: string) {
  const job = await getJob(id);
  if (!job) throw new HttpError(404, "Job not found");
  if (job.status === "queued") {
    await saveJob({ ...job, status: "canceled", message: "Canceled", finishedAt: new Date().toISOString() });
  } else if (job.status === "running") {
    await fs.writeFile(cancelFile(id), "1");
  }
}

export function isCancelRequested(id: string): boolean {
  return existsSync(cancelFile(id));
}

/* ------------------------------------------------------------------ */
/* Worker heartbeat                                                    */
/* ------------------------------------------------------------------ */

const heartbeatFile = () => path.join(DATA_DIR, "worker.json");

export async function writeHeartbeat(info: Record<string, unknown>) {
  await writeJsonAtomic(heartbeatFile(), { ...info, at: Date.now() });
}

export async function readHeartbeat(): Promise<{ at: number; [k: string]: unknown } | null> {
  return readJson(heartbeatFile());
}
