/**
 * The phone build's "server": answers the same API calls as src/app/api (same paths, same JSON),
 * keeps everything in the device's private storage (see opfs.ts) and runs the jobs (probe,
 * analyze, render) right here in the page, one at a time per lane like worker/index.ts.
 */
import { clipPhotos } from "@/lib/engine/beat-steps-story";
import { extOf, kindOf, MIME_BY_EXT } from "@/lib/engine/formats";
import { createProject, migrateProject, hasPicture } from "@/lib/engine/project";
import { projectDuration } from "@/lib/engine/compositor";
import { validSubjects } from "@/lib/engine/shot-look";
import type { Asset, ExportSettings, Job, JobType, Project, ProjectSummary } from "@/lib/engine/types";
import { decodeAudio, monoOf, waveformOf } from "./media";
import { androidBridge } from "./mode";
import { list, prepareUrls, readFile, readJson, remove, writeFile, writeJson } from "./opfs";
import { initReadyCopies, queueReadyCopy } from "./ready-copy";

export class LocalError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
function assertId(id: string) {
  if (!SAFE_ID.test(id)) throw new LocalError(400, "Invalid id");
}
const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* Store (same layout as src/lib/server/store.ts)                       */
/* ------------------------------------------------------------------ */

const projectKey = (id: string) => `projects/${id}.json`;
const assetKey = (id: string) => `assets/${id}/asset.json`;
const jobKey = (id: string) => `jobs/${id}.json`;

async function getProject(id: string): Promise<Project | null> {
  assertId(id);
  const raw = await readJson<Project>(projectKey(id));
  return raw ? migrateProject(raw) : null;
}

async function saveProject(p: Project): Promise<Project> {
  assertId(p.id);
  const next = { ...p, updatedAt: now() };
  await writeJson(projectKey(p.id), next);
  return next;
}

async function getAsset(id: string): Promise<Asset | null> {
  assertId(id);
  return readJson<Asset>(assetKey(id));
}

const saveAsset = async (a: Asset) => {
  await writeJson(assetKey(a.id), a);
  return a;
};

async function listAssets(): Promise<Asset[]> {
  const out: Asset[] = [];
  for (const id of await list("assets")) {
    const a = await readJson<Asset>(assetKey(id)).catch(() => null);
    if (a) out.push(a);
  }
  return out.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

async function listProjects(): Promise<ProjectSummary[]> {
  const out: ProjectSummary[] = [];
  for (const f of (await list("projects")).filter((f) => f.endsWith(".json"))) {
    const raw = await readJson<Project>(`projects/${f}`).catch(() => null);
    if (!raw) continue;
    const p = migrateProject(raw);
    const first = p.clips.filter((c) => c.trackId === "v1").sort((a, b) => a.start - b.start)[0] ?? p.clips.find((c) => c.type === "media");
    const thumbAsset = first?.assetId ?? p.media[0]?.assetId;
    const a = thumbAsset ? await getAsset(thumbAsset).catch(() => null) : null;
    out.push({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      aspectRatio: p.settings.aspectRatio,
      duration: projectDuration(p),
      clipCount: p.clips.filter((c) => c.type === "media").length,
      thumb: a?.files.thumb ?? null,
      styleId: p.generation?.styleId ?? null,
      bpm: p.analysis?.bpm ?? null,
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function getFolders(): Promise<string[]> {
  const lib = await readJson<{ folders: string[] }>("library.json");
  const assets = await listAssets();
  const set = new Set([...(lib?.folders ?? []), ...assets.map((a) => a.folder).filter((f): f is string => !!f)]);
  return [...set].sort((a, b) => a.localeCompare(b));
}

const setFolders = (folders: string[]) => writeJson("library.json", { folders: [...new Set(folders)].filter(Boolean) });

/* ------------------------------------------------------------------ */
/* Jobs                                                                 */
/* ------------------------------------------------------------------ */

/** Live job state (the stored JSON is written a few times a second at most). */
const live = new Map<string, Job>();
const controllers = new Map<string, AbortController>();

async function getJob(id: string): Promise<Job | null> {
  assertId(id);
  return live.get(id) ?? (await readJson<Job>(jobKey(id)));
}

async function listJobs(filter: { projectId?: string; type?: JobType; status?: Job["status"][] } = {}): Promise<Job[]> {
  const out: Job[] = [];
  for (const f of (await list("jobs")).filter((f) => f.endsWith(".json"))) {
    const id = f.slice(0, -5);
    const j = live.get(id) ?? (await readJson<Job>(`jobs/${f}`).catch(() => null));
    if (!j) continue;
    if (filter.projectId && j.projectId !== filter.projectId) continue;
    if (filter.type && j.type !== filter.type) continue;
    if (filter.status && !filter.status.includes(j.status)) continue;
    out.push(j);
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function saveJob(j: Job) {
  live.set(j.id, j);
  await writeJson(jobKey(j.id), j);
}

async function createJob(type: JobType, init: Partial<Job> & { payload: Record<string, unknown> }): Promise<Job> {
  const job: Job = { id: newId("job"), type, status: "queued", progress: 0, message: "Queued", createdAt: now(), attempts: 0, ...init };
  await saveJob(job);
  wake();
  return job;
}

const LANES: { types: JobType[]; busy: boolean }[] = [
  { types: ["probe", "analyze"], busy: false },
  { types: ["render"], busy: false },
];

let started = false;
let pumping = false;

/** Called on first use: recover jobs a closed page left behind, then start running the queue. */
async function start() {
  if (started) return;
  started = true;
  initReadyCopies({ getAsset, saveAsset, listAssets, exportBusy: () => LANES[1].busy });
  for (const j of await listJobs({ status: ["running"] })) {
    const retry = j.type !== "render" && j.attempts < 2;
    await saveJob({
      ...j,
      status: retry ? "queued" : "error",
      message: retry ? "Retrying" : "Interrupted",
      error: retry ? undefined : "The app was closed while this was running. Please try again.",
      finishedAt: retry ? undefined : now(),
    });
  }
  wake();
}

function wake() {
  if (!started || pumping) return;
  pumping = true;
  void (async () => {
    try {
      const queued = await listJobs({ status: ["queued"] });
      for (const lane of LANES) {
        if (lane.busy) continue;
        const job = queued.find((j) => lane.types.includes(j.type));
        if (!job) continue;
        lane.busy = true;
        void runJob(job).finally(() => {
          lane.busy = false;
          wake();
        });
      }
    } finally {
      pumping = false;
    }
  })();
}

async function runJob(job: Job) {
  const ac = new AbortController();
  controllers.set(job.id, ac);
  job = { ...job, status: "running", attempts: job.attempts + 1, startedAt: now(), message: "Starting", progress: 0 };
  await saveJob(job);
  let lastWrite = 0;
  const update = (progress: number, message: string, eta: number | null = null) => {
    job = { ...job, progress: Math.max(0, Math.min(1, progress)), message, eta };
    live.set(job.id, job);
    const t = Date.now();
    if (t - lastWrite > 1000) {
      lastWrite = t;
      void writeJson(jobKey(job.id), job).catch(() => undefined);
    }
  };
  try {
    const result = await HANDLERS[job.type](job, update, ac.signal);
    job = { ...job, status: "done", progress: 1, result, eta: 0 };
  } catch (e) {
    if (ac.signal.aborted) job = { ...job, status: "canceled", message: "Canceled" };
    else {
      const msg = (e as Error)?.message || String(e);
      console.error(`[local] ${job.type} ${job.id} failed`, e);
      job = { ...job, status: "error", error: msg.slice(0, 1000), message: "Failed" };
    }
  } finally {
    controllers.delete(job.id);
    job = { ...job, finishedAt: now() };
    await saveJob(job);
  }
}

type Handler = (job: Job, update: (p: number, msg: string, eta?: number | null) => void, signal: AbortSignal) => Promise<Record<string, unknown>>;

const HANDLERS: Record<JobType, Handler> = {
  async probe(job, update, signal) {
    const { probeAsset, probeHighlights } = await import("./probe");
    const assetId = String(job.payload.assetId ?? job.assetId);
    const asset = await getAsset(assetId);
    if (!asset) throw new Error("Asset not found");
    if (job.payload.highlightsOnly) {
      await saveAsset(await probeHighlights(asset, signal));
      return { assetId };
    }
    try {
      const next = await probeAsset(asset, update, signal);
      // The user may have renamed or moved it meanwhile.
      const fresh = (await getAsset(assetId)) ?? asset;
      await saveAsset({ ...next, name: fresh.name, folder: fresh.folder, order: fresh.order });
      // A 4K video gets its 1440p ready copy in the background, for faster exports.
      queueReadyCopy(assetId);
    } catch (e) {
      if (!signal.aborted) await saveAsset({ ...asset, status: "error", error: (e as Error).message.slice(0, 400) });
      throw e;
    }
    return { assetId };
  },

  async analyze(job, update, signal) {
    const { assetId, sensitivity = 0.5, manualBpm = null } = job.payload as { assetId: string; sensitivity?: number; manualBpm?: number | null };
    const asset = await getAsset(assetId);
    if (!asset) throw new Error("Audio file not found");
    const file = await readFile(asset.files.original);
    if (!file) throw new Error("Audio file not found");
    update(0.03, "Decoding audio");
    const SR = 22050;
    const buf = await decodeAudio(file, SR, 1).catch(() => {
      throw new Error("This phone can't decode this audio file. Try an MP3 or M4A.");
    });
    if (signal.aborted) throw new Error("Cancelled");
    const mono = monoOf(buf);
    update(0.08, "Detecting beats");
    const { analyzeInBackground } = await import("./analyze-runner");
    const analysis = await analyzeInBackground(mono, SR, { sensitivity, manualBpm }, (f, msg) => update(0.08 + 0.85 * f, msg || "Analysing"), signal);
    update(0.94, "Computing waveform");
    const waveform = `assets/${asset.id}/waveform.json`;
    await writeJson(waveform, waveformOf(mono, SR));
    await writeJson(`assets/${asset.id}/analysis.json`, analysis);
    const fresh = (await getAsset(assetId)) ?? asset;
    await saveAsset({ ...fresh, duration: fresh.duration ?? analysis.duration, files: { ...fresh.files, waveform } });
    update(1, `Found ${analysis.beats.length} beats at ${analysis.bpm} BPM`);
    return { analysis, waveform, analysisFile: `assets/${asset.id}/analysis.json` };
  },

  async render(job, update, signal) {
    const { renderLocal } = await import("./render");
    const { project, settings } = job.payload as { project: Project; settings: ExportSettings };
    const safeName = (settings.fileName || project.name || "reel").replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "reel";
    const assets: Record<string, Asset> = {};
    for (const id of new Set(project.clips.flatMap(clipPhotos))) {
      const a = await getAsset(id);
      if (a) assets[id] = a;
    }
    const out = `renders/${job.id}/${safeName}.mp4`;
    // A sleeping phone pauses the page, and with it the export.
    androidBridge()?.keepScreenOn?.(true);
    try {
      const res = await renderLocal(project, settings, assets, out, (p, m, eta) => update(p, m, eta), signal);
      update(1, "Export ready", 0);
      return { ...res };
    } catch (e) {
      await remove(`renders/${job.id}`).catch(() => undefined);
      throw e;
    } finally {
      androidBridge()?.keepScreenOn?.(false);
    }
  },
};

/* ------------------------------------------------------------------ */
/* Router: the same paths and answers as src/app/api                    */
/* ------------------------------------------------------------------ */

const slim = <T extends { payload?: unknown }>(j: T) => ({ ...j, payload: undefined });

/** blob: URLs for every stored file an answer mentions, so `fileUrl()` works synchronously. */
async function withUrls<T>(data: T): Promise<T> {
  const keys: string[] = [];
  const visit = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(visit);
    const o = v as Record<string, unknown>;
    if (o.files && typeof o.files === "object") keys.push(...(Object.values(o.files as Record<string, unknown>).filter((x) => typeof x === "string") as string[]));
    if (typeof o.thumb === "string") keys.push(o.thumb);
    if (o.result && typeof o.result === "object") {
      const r = o.result as Record<string, unknown>;
      if (typeof r.file === "string") keys.push(r.file);
      if (typeof r.waveform === "string") keys.push(r.waveform);
    }
    for (const k of ["asset", "assets", "projects", "jobs", "job"]) if (k in o) visit(o[k]);
  };
  visit(data);
  await prepareUrls(keys);
  return data;
}

export async function localFetch<T>(url: string, init?: RequestInit): Promise<T> {
  await start();
  const u = new URL(url, "http://local");
  const method = (init?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  const seg = u.pathname.replace(/^\/api\//, "").split("/").filter(Boolean).map(decodeURIComponent);
  const q = u.searchParams;
  const out = await route(seg, method, body, q);
  return (await withUrls(out)) as T;
}

async function route(seg: string[], method: string, body: Record<string, unknown> | null, q: URLSearchParams): Promise<unknown> {
  const [res, id, sub] = seg;
  if (res === "health") return { ok: true, workerOnline: true, worker: { local: true }, dataDir: "device" };

  if (res === "projects") {
    if (!id) {
      if (method === "GET") return { projects: await listProjects() };
      if (method === "POST") {
        const name = typeof body?.name === "string" ? body.name : "";
        return { project: await saveProject(createProject(newId("prj"), name.trim() || "Untitled reel")) };
      }
    } else if (sub === "duplicate" && method === "POST") {
      const p = await getProject(id);
      if (!p) throw new LocalError(404, "Project not found");
      return { project: await saveProject({ ...structuredClone(p), id: newId("prj"), name: `${p.name} (copy)`, createdAt: now(), analysisJobId: undefined }) };
    } else if (!sub) {
      if (method === "GET") {
        const project = await getProject(id);
        if (!project) throw new LocalError(404, "Project not found");
        return { project };
      }
      if (method === "PUT") {
        const project = body?.project as Project | undefined;
        if (!project || project.id !== id) throw new LocalError(400, "Project id mismatch");
        if (!Array.isArray(project.clips) || !Array.isArray(project.tracks)) throw new LocalError(400, "Malformed project");
        const saved = await saveProject(migrateProject(project));
        return { updatedAt: saved.updatedAt };
      }
      if (method === "DELETE") {
        assertId(id);
        await remove(projectKey(id));
        return { ok: true };
      }
    }
  }

  if (res === "assets") {
    if (!id && method === "GET") {
      let assets = await listAssets();
      const ids = q.get("ids");
      if (ids) {
        const set = new Set(ids.split(","));
        assets = assets.filter((a) => set.has(a.id));
      }
      return { assets };
    }
    if (id === "reorder" && method === "POST") {
      const ids = (body?.ids ?? []) as string[];
      for (let i = 0; i < ids.length; i++) {
        const a = await getAsset(ids[i]);
        if (a) await saveAsset({ ...a, order: i + 1 });
      }
      return { ok: true };
    }
    if (id && !sub) {
      const a = await getAsset(id);
      if (method === "GET") {
        if (!a) throw new LocalError(404, "Asset not found");
        return { asset: a };
      }
      if (method === "PATCH") {
        if (!a) throw new LocalError(404, "Asset not found");
        const patch = body ?? {};
        const next = { ...a };
        if (typeof patch.name === "string" && patch.name.trim()) next.name = patch.name.trim().slice(0, 180);
        if (patch.folder === null || typeof patch.folder === "string") next.folder = (patch.folder as string) || null;
        if (typeof patch.order === "number") next.order = patch.order;
        if (patch.stab && typeof patch.stab === "object") next.stab = patch.stab as Asset["stab"];
        if (validSubjects(patch.subjects)) next.subjects = patch.subjects;
        return { asset: await saveAsset(next) };
      }
      if (method === "DELETE") {
        await remove(`assets/${id}`);
        return { ok: true };
      }
    }
  }

  if (res === "folders") {
    if (method === "GET") return { folders: await getFolders() };
    if (method === "POST") {
      const clean = String(body?.name ?? "").trim().slice(0, 60);
      if (!clean) throw new LocalError(400, "Folder name required");
      await setFolders([...(await getFolders()), clean]);
      return { folders: await getFolders() };
    }
    if (method === "DELETE") {
      const name = q.get("name") ?? "";
      for (const a of await listAssets()) if (a.folder === name) await saveAsset({ ...a, folder: null });
      await setFolders((await getFolders()).filter((f) => f !== name));
      return { folders: await getFolders() };
    }
  }

  if (res === "jobs") {
    if (!id && method === "GET") {
      const ids = q.get("ids")?.split(",").filter(Boolean);
      let jobs = await listJobs({ projectId: q.get("projectId") ?? undefined, type: (q.get("type") as JobType) ?? undefined });
      if (ids?.length) jobs = jobs.filter((j) => ids.includes(j.id));
      return { jobs: jobs.map(slim) };
    }
    if (!id && method === "POST") return { job: slim(await createFromBody(body ?? {})) };
    if (id && !sub && method === "GET") {
      const job = await getJob(id);
      if (!job) throw new LocalError(404, "Job not found");
      return { job: slim(job) };
    }
    if (id && sub === "cancel" && method === "POST") {
      const job = await getJob(id);
      if (!job) throw new LocalError(404, "Job not found");
      if (job.status === "queued") await saveJob({ ...job, status: "canceled", message: "Canceled", finishedAt: now() });
      else controllers.get(id)?.abort();
      return { ok: true };
    }
  }
  throw new LocalError(404, "Not found");
}

async function createFromBody(b: Record<string, unknown>): Promise<Job> {
  if (b.type === "analyze") {
    const assetId = String(b.assetId ?? "");
    const asset = await getAsset(assetId);
    if (!asset || asset.kind !== "audio") throw new LocalError(400, "Analyze needs an audio asset");
    const sensitivity = Math.min(1, Math.max(0, Number(b.sensitivity ?? 0.5)));
    const manualBpm = b.manualBpm ? Math.min(300, Math.max(30, Number(b.manualBpm))) : null;
    return createJob("analyze", { projectId: String(b.projectId), assetId, message: "Waiting for analyzer", payload: { assetId, sensitivity, manualBpm } });
  }
  if (b.type === "render") {
    const project = b.project as Project | undefined;
    const s = b.settings as ExportSettings;
    if (!project?.id || !Array.isArray(project.clips)) throw new LocalError(400, "Missing project");
    if (![720, 1080, 1440].includes(s.resolution)) throw new LocalError(400, "Resolution must be 720, 1080 or 1440");
    if (![30, 60].includes(s.fps)) throw new LocalError(400, "Frame rate must be 30 or 60");
    if (!hasPicture(project.clips)) throw new LocalError(400, "The timeline has no video or image clips");
    const active = await listJobs({ projectId: project.id, type: "render", status: ["queued", "running"] });
    if (active.length >= 1) throw new LocalError(429, "An export is already running for this project");
    return createJob("render", { projectId: project.id, message: "Queued for rendering", payload: { project, settings: s } });
  }
  throw new LocalError(400, "Unknown job type");
}

/* ------------------------------------------------------------------ */
/* Uploads: copy the picked file into device storage                    */
/* ------------------------------------------------------------------ */

const EXT_BY_MIME: Record<string, string> = Object.fromEntries(Object.entries(MIME_BY_EXT).map(([e, m]) => [m, e]));

/** Gallery pickers sometimes give names without an extension ("1000012345"). */
function nameWithExt(file: File): string {
  const name = file.name || "file";
  if (kindOf(name)) return name;
  const ext = EXT_BY_MIME[file.type] ?? (file.type.startsWith("video/") ? "mp4" : file.type.startsWith("audio/") ? "m4a" : file.type.startsWith("image/") ? "jpg" : "");
  return ext ? `${name}.${ext}` : name;
}

export async function localUpload(file: File, opts: { folder?: string | null; replaceId?: string; onProgress?: (f: number) => void }): Promise<Asset> {
  await start();
  const name = nameWithExt(file);
  const kind = kindOf(name);
  if (!kind) throw new LocalError(415, `Unsupported file type: ${file.name}`);
  const ext = extOf(name);
  opts.onProgress?.(0.05);
  if (opts.replaceId) {
    const old = await getAsset(opts.replaceId);
    if (!old) throw new LocalError(404, "Asset not found");
    if (old.kind !== kind) throw new LocalError(415, `Replace with another ${old.kind} file`);
    for (const f of await list(`assets/${old.id}`)) if (f !== "asset.json") await remove(`assets/${old.id}/${f}`);
    const original = `assets/${old.id}/original-${Date.now().toString(36)}.${ext}`;
    await writeFile(original, file);
    const next = await saveAsset({
      ...old,
      name,
      ext,
      mime: MIME_BY_EXT[ext] ?? old.mime,
      size: file.size,
      status: "processing",
      error: undefined,
      files: { original },
      score: undefined,
      highlights: undefined,
      width: undefined,
      height: undefined,
      duration: undefined,
      voiceMade: undefined,
      voiceHeard: undefined,
      voiceFailed: undefined,
    });
    await createJob("probe", { assetId: old.id, payload: { assetId: old.id } });
    opts.onProgress?.(1);
    return withUrls(next);
  }
  const id = newId("ast");
  const original = `assets/${id}/original.${ext}`;
  await writeFile(original, file);
  opts.onProgress?.(0.95);
  const order = (await listAssets()).reduce((m, a) => Math.max(m, a.order), 0) + 1;
  const asset = await saveAsset({
    id,
    kind,
    name,
    mime: MIME_BY_EXT[ext] ?? "application/octet-stream",
    ext,
    size: file.size,
    createdAt: now(),
    folder: opts.folder ?? null,
    order,
    status: "processing",
    files: { original },
  });
  await createJob("probe", { assetId: id, payload: { assetId: id }, message: "Waiting to process" });
  opts.onProgress?.(1);
  return withUrls(asset);
}

/** The stored file behind a key (for saving an export to the phone). */
export const localFile = (key: string) => readFile(key);

/** Starts the phone build's job queues (and ready copies) without an API call, e.g. for Settings. */
export const startLocal = () => start();
