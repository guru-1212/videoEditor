/**
 * Browser-side API helpers. Every call returns parsed JSON or throws an Error carrying the
 * server's message, so UI code can show it directly.
 */
import type { Asset, ExportSettings, Job, Project, ProjectSummary } from "@/lib/engine/types";
import { LOCAL_MODE } from "@/lib/local/mode";
import { urlFor } from "@/lib/local/opfs";

/** The phone build's on-device backend (never loaded by the server build). */
const local = () => import("@/lib/local/backend");

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  if (LOCAL_MODE) {
    const { localFetch, LocalError } = await local();
    try {
      return await localFetch<T>(url, init);
    } catch (e) {
      throw new ApiError((e as Error).message || "Something went wrong", e instanceof LocalError ? e.status : 500);
    }
  }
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
  if (LOCAL_MODE) return urlFor(key);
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
  updateAsset: (id: string, patch: Partial<Pick<Asset, "name" | "folder" | "order" | "stab" | "subjects">>) =>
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

/** Files above this go up in pieces: hosts and tunnels often reject big request bodies (HTTP 413). */
export const CHUNK_BYTES = 4 * 1024 * 1024;
const MIN_CHUNK_BYTES = 256 * 1024;

/** One XHR with upload progress (fetch can't report upload progress). Resolves with the parsed JSON. */
function send<T>(url: string, body: Blob | null, headers: Record<string, string>, onProgress: (loaded: number) => void, track: (x: XMLHttpRequest) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    track(xhr);
    xhr.open("POST", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let data: T & { error?: string } = {} as T & { error?: string };
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON: a proxy in front of the app answered */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else if (xhr.status === 413) reject(new ApiError(data.error || "Upload rejected as too large by the server or a proxy in front of it (HTTP 413)", 413));
      else if (xhr.status === 408) reject(new ApiError("Upload timed out: the connection is too slow for this file right now (HTTP 408). Try again on Wi-Fi.", 408));
      else reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed: network error", 0));
    xhr.onabort = () => reject(new ApiError("Upload cancelled", 0));
    xhr.send(body);
  });
}

/**
 * Upload one file with progress. Anything over 256 KB goes up in pieces (4 MB to start). When a
 * piece is refused as too large (413) or too slow (408, dropped connection) — typical of tunnels
 * and phone connections — the pieces get smaller and that piece is sent again.
 */
export function uploadFile(file: File, opts: { folder?: string | null; replaceId?: string; onProgress?: (fraction: number) => void } = {}): UploadHandle {
  if (LOCAL_MODE) {
    // Phone build: copy the file into device storage (no network involved).
    const promise = local().then(({ localUpload, LocalError }) =>
      localUpload(file, opts).catch((e) => {
        throw new ApiError((e as Error).message, e instanceof LocalError ? e.status : 0);
      }),
    );
    return { promise, abort: () => undefined };
  }
  let current: XMLHttpRequest | null = null;
  let aborted = false;
  const track = (x: XMLHttpRequest) => (current = x);
  const url = opts.replaceId ? `/api/assets/${opts.replaceId}/replace` : "/api/assets";
  const headers: Record<string, string> = { "x-file-name": encodeURIComponent(file.name), "content-type": file.type || "application/octet-stream" };
  if (opts.folder) headers["x-folder"] = encodeURIComponent(opts.folder);
  const total = Math.max(1, file.size);

  const run = async (): Promise<Asset> => {
    if (file.size <= MIN_CHUNK_BYTES) {
      const r = await send<{ asset?: Asset }>(url, file, headers, (l) => opts.onProgress?.(l / total), track);
      if (!r.asset) throw new ApiError("Upload failed: no asset returned", 0);
      return r.asset;
    }
    const uploadId = `up_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    let size = CHUNK_BYTES;
    for (let offset = 0; offset < file.size; ) {
      const end = Math.min(file.size, offset + size);
      const piece = file.slice(offset, end);
      for (let attempt = 1; ; attempt++) {
        if (aborted) throw new ApiError("Upload cancelled", 0);
        try {
          await send(`/api/assets/chunks`, piece, { "x-upload-id": uploadId, "x-offset": String(offset), "content-type": "application/octet-stream" }, (l) => opts.onProgress?.((offset + l) / total), track);
          offset = end;
          break;
        } catch (e) {
          if (aborted) throw e;
          const status = e instanceof ApiError ? e.status : 0;
          // Too large (413) or too slow to arrive (408 / connection dropped): smaller pieces.
          if ((status === 413 || status === 408 || status === 0) && size > MIN_CHUNK_BYTES) {
            size = Math.max(MIN_CHUNK_BYTES, Math.floor(size / 2));
            break;
          }
          // Retry timeouts, network hiccups and server errors; other 4xx won't get better.
          const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
          if (attempt >= 5 || !retryable) throw e;
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
    }
    const r = await send<{ asset?: Asset }>(url, null, { ...headers, "x-upload-id": uploadId, "x-total-size": String(file.size) }, () => undefined, track);
    if (!r.asset) throw new ApiError("Upload failed: no asset returned", 0);
    opts.onProgress?.(1);
    return r.asset;
  };
  return {
    promise: run(),
    abort: () => {
      aborted = true;
      current?.abort();
    },
  };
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
