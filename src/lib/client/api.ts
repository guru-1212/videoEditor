/**
 * Browser-side API helpers. Every call returns parsed JSON or throws an Error carrying the
 * server's message, so UI code can show it directly.
 */
import type { Asset, ExportSettings, Job, Project, ProjectSummary } from "@/lib/engine/types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init, headers: { ...(init?.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...init?.headers } });
  } catch {
    throw new ApiError("Can't reach the server. Is `npm run dev` still running?", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  if (!res.ok) throw new ApiError((data as { error?: string })?.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

const json = (b: unknown) => JSON.stringify(b);

/** URL of a stored file (asset original/preview/thumb, render output, …). */
export function fileUrl(key: string | null | undefined, download = false): string {
  if (!key) return "";
  return `/api/files/${key.split("/").map(encodeURIComponent).join("/")}${download ? "?download=1" : ""}`;
}

export const api = {
  health: () => call<{ ok: boolean; workerOnline: boolean; worker: unknown }>("/api/health"),

  listProjects: () => call<{ projects: ProjectSummary[] }>("/api/projects").then((r) => r.projects),
  createProject: (name?: string) => call<{ project: Project }>("/api/projects", { method: "POST", body: json({ name }) }).then((r) => r.project),
  getProject: (id: string) => call<{ project: Project }>(`/api/projects/${id}`).then((r) => r.project),
  saveProject: (p: Project, keepalive = false) =>
    call<{ updatedAt: string }>(`/api/projects/${p.id}`, { method: "PUT", body: json({ project: p }), keepalive }),
  deleteProject: (id: string) => call(`/api/projects/${id}`, { method: "DELETE" }),
  duplicateProject: (id: string) => call<{ project: Project }>(`/api/projects/${id}/duplicate`, { method: "POST" }).then((r) => r.project),

  listAssets: (ids?: string[]) => call<{ assets: Asset[] }>(`/api/assets${ids ? `?ids=${ids.join(",")}` : ""}`).then((r) => r.assets),
  updateAsset: (id: string, patch: Partial<Pick<Asset, "name" | "folder" | "order">>) =>
    call<{ asset: Asset }>(`/api/assets/${id}`, { method: "PATCH", body: json(patch) }).then((r) => r.asset),
  deleteAsset: (id: string) => call(`/api/assets/${id}`, { method: "DELETE" }),
  reorderAssets: (ids: string[]) => call("/api/assets/reorder", { method: "POST", body: json({ ids }) }),

  folders: () => call<{ folders: string[] }>("/api/folders").then((r) => r.folders),
  addFolder: (name: string) => call<{ folders: string[] }>("/api/folders", { method: "POST", body: json({ name }) }).then((r) => r.folders),
  deleteFolder: (name: string) => call<{ folders: string[] }>(`/api/folders?name=${encodeURIComponent(name)}`, { method: "DELETE" }).then((r) => r.folders),

  jobs: (q: { projectId?: string; type?: string; ids?: string[] }) => {
    const s = new URLSearchParams();
    if (q.projectId) s.set("projectId", q.projectId);
    if (q.type) s.set("type", q.type);
    if (q.ids?.length) s.set("ids", q.ids.join(","));
    return call<{ jobs: Job[] }>(`/api/jobs?${s}`).then((r) => r.jobs);
  },
  job: (id: string) => call<{ job: Job }>(`/api/jobs/${id}`).then((r) => r.job),
  cancelJob: (id: string) => call(`/api/jobs/${id}/cancel`, { method: "POST" }),
  analyze: (projectId: string, assetId: string, sensitivity: number, manualBpm: number | null) =>
    call<{ job: Job }>("/api/jobs", { method: "POST", body: json({ type: "analyze", projectId, assetId, sensitivity, manualBpm }) }).then((r) => r.job),
  render: (project: Project, settings: ExportSettings) =>
    call<{ job: Job }>("/api/jobs", { method: "POST", body: json({ type: "render", project, settings }) }).then((r) => r.job),
};

export interface UploadHandle {
  promise: Promise<Asset>;
  abort: () => void;
}

/** Upload one file as a raw body with progress (fetch can't report upload progress). */
export function uploadFile(file: File, opts: { folder?: string | null; replaceId?: string; onProgress?: (fraction: number) => void } = {}): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Asset>((resolve, reject) => {
    xhr.open("POST", opts.replaceId ? `/api/assets/${opts.replaceId}/replace` : "/api/assets");
    xhr.setRequestHeader("x-file-name", encodeURIComponent(file.name));
    if (opts.folder) xhr.setRequestHeader("x-folder", encodeURIComponent(opts.folder));
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && opts.onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: { asset?: Asset; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.asset) resolve(data.asset);
      else reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed: network error", 0));
    xhr.onabort = () => reject(new ApiError("Upload cancelled", 0));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Poll a job until it finishes. Resolves with the final job (done/error/canceled). */
export async function waitForJob(id: string, onUpdate?: (j: Job) => void, signal?: AbortSignal, intervalMs = 700): Promise<Job> {
  for (;;) {
    if (signal?.aborted) throw new ApiError("Stopped waiting", 0);
    const j = await api.job(id);
    onUpdate?.(j);
    if (j.status === "done" || j.status === "error" || j.status === "canceled") return j;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
