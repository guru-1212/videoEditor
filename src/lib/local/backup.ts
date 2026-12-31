/**
 * Project backups (phone build): one file with the project and every photo, video and song it
 * uses, with their processed copies, so a restore works at once, on this phone or another one.
 *
 * The file is a plain tar archive: `reel-studio-backup.json` (the project and its assets'
 * details) followed by `assets/<id>/<file>` for each stored file. Media is already compressed,
 * so the archive isn't; tar also needs no checksum pass over big videos.
 */
import { clipPhotos, lookPhotos } from "@/lib/engine/beat-steps-story";
import { migrateProject } from "@/lib/engine/project";
import type { Asset, Project } from "@/lib/engine/types";
import { list, readFile, readJson, writeFile, writeJson } from "./opfs";

const MANIFEST = "reel-studio-backup.json";
const FORMAT = "reel-studio-backup";
const SAFE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_NAME = /^[a-zA-Z0-9_.\- ()]{1,100}$/;

export interface BackupManifest {
  format: typeof FORMAT;
  version: 1;
  createdAt: string;
  project: Project;
  assets: Asset[];
}

/* ------------------------------------------------------------------ */
/* tar                                                                 */
/* ------------------------------------------------------------------ */

const BLOCK = 512;
const enc = new TextEncoder();
const dec = new TextDecoder();

function put(h: Uint8Array, at: number, len: number, s: string) {
  h.set(enc.encode(s).subarray(0, len), at);
}
const octal = (n: number, len: number) => n.toString(8).padStart(len - 1, "0") + "\0";

/** A ustar header block for a regular file. */
export function tarHeader(name: string, size: number, mtime = Date.now() / 1000): Uint8Array {
  if (enc.encode(name).length > 100) throw new Error(`Name too long for the backup: ${name}`);
  const h = new Uint8Array(BLOCK);
  put(h, 0, 100, name);
  put(h, 100, 8, "0000644\0");
  put(h, 108, 8, "0000000\0");
  put(h, 116, 8, "0000000\0");
  put(h, 124, 12, octal(size, 12));
  put(h, 136, 12, octal(Math.floor(mtime), 12));
  put(h, 148, 8, "        ");
  h[156] = 0x30; // "0": regular file
  put(h, 257, 6, "ustar\0");
  put(h, 263, 2, "00");
  let sum = 0;
  for (const b of h) sum += b;
  put(h, 148, 8, sum.toString(8).padStart(6, "0") + "\0 ");
  return h;
}

const padding = (size: number) => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

/** A tar archive of these files. File parts are referenced, not copied into memory. */
export function buildTar(entries: { name: string; data: Blob }[]): Blob {
  const parts: BlobPart[] = [];
  for (const e of entries) parts.push(tarHeader(e.name, e.data.size) as BlobPart, e.data, padding(e.data.size) as BlobPart);
  parts.push(new Uint8Array(BLOCK * 2) as BlobPart);
  return new Blob(parts, { type: "application/x-tar" });
}

/** The files in a tar archive, as slices of it (nothing is read until used). */
export async function readTar(tar: Blob): Promise<{ name: string; data: Blob }[]> {
  const out: { name: string; data: Blob }[] = [];
  let off = 0;
  while (off + BLOCK <= tar.size) {
    const h = new Uint8Array(await tar.slice(off, off + BLOCK).arrayBuffer());
    if (h.every((b) => b === 0)) break;
    const str = (at: number, len: number) => dec.decode(h.subarray(at, at + len)).split("\0")[0];
    if (str(257, 5) !== "ustar") throw new Error("This isn't a Reel Studio backup file.");
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (parseInt(str(148, 8).trim(), 8) !== sum) throw new Error("The backup file is damaged.");
    const size = parseInt(str(124, 12).trim() || "0", 8);
    const prefix = str(345, 155);
    const name = prefix ? `${prefix}/${str(0, 100)}` : str(0, 100);
    const type = String.fromCharCode(h[156] || 0x30);
    const start = off + BLOCK;
    if (!Number.isFinite(size) || size < 0 || start + size > tar.size) throw new Error("The backup file is incomplete.");
    if (type === "0") out.push({ name, data: tar.slice(start, start + size) });
    off = start + Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Backup                                                              */
/* ------------------------------------------------------------------ */

/** Every asset the project uses: its media, its song, and what its clips and versions show. */
export function projectAssetIds(p: Project): string[] {
  const ids = new Set<string>();
  for (const m of p.media) ids.add(m.assetId);
  if (p.audioAssetId) ids.add(p.audioAssetId);
  if (p.ask?.chat) ids.add(p.ask.chat.assetId);
  if (p.ask?.react) ids.add(p.ask.react.assetId);
  if (p.ask?.listImage) ids.add(p.ask.listImage);
  for (const v of p.talk?.voices ?? []) ids.add(v.assetId);
  for (const id of [p.talk?.picture, ...(p.talk?.sources ?? [])]) if (id) ids.add(id);
  for (const id of p.steps ? lookPhotos(p.steps.look) : []) ids.add(id);
  for (const c of [...p.clips, ...(p.versions ?? []).flatMap((v) => v.clips)]) for (const id of clipPhotos(c)) ids.add(id);
  return [...ids].filter((id) => SAFE_ID.test(id));
}

const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 _-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "reel";

/** The backup file for a project, and a name for it. */
export async function createBackup(projectId: string): Promise<{ blob: Blob; name: string; files: number }> {
  if (!SAFE_ID.test(projectId)) throw new Error("Invalid project");
  const raw = await readJson<Project>(`projects/${projectId}.json`);
  if (!raw) throw new Error("Project not found");
  const project = migrateProject(raw);
  const assets: Asset[] = [];
  const files: { name: string; data: Blob }[] = [];
  for (const id of projectAssetIds(project)) {
    const a = await readJson<Asset>(`assets/${id}/asset.json`);
    if (!a) continue; // deleted from the library: the clips show as missing, as they do now
    assets.push(a);
    for (const f of await list(`assets/${id}`)) {
      if (f === "asset.json" || !SAFE_NAME.test(f)) continue;
      const file = await readFile(`assets/${id}/${f}`);
      if (file) files.push({ name: `assets/${id}/${f}`, data: file });
    }
  }
  const manifest: BackupManifest = { format: FORMAT, version: 1, createdAt: new Date().toISOString(), project, assets };
  const blob = buildTar([{ name: MANIFEST, data: new Blob([JSON.stringify(manifest)], { type: "application/json" }) }, ...files]);
  const day = new Date().toISOString().slice(0, 10);
  return { blob, name: `Reel Studio backup - ${fileSafe(project.name)} - ${day}.tar`, files: files.length };
}

/* ------------------------------------------------------------------ */
/* Restore                                                             */
/* ------------------------------------------------------------------ */

function checkAsset(a: Asset): boolean {
  if (!a || typeof a !== "object" || !SAFE_ID.test(a.id) || !a.files || typeof a.files.original !== "string") return false;
  const prefix = `assets/${a.id}/`;
  return Object.values(a.files).every((f) => f === undefined || (typeof f === "string" && f.startsWith(prefix) && SAFE_NAME.test(f.slice(prefix.length))));
}

/**
 * Adds the backed-up project to this phone as a new project, with its media in the library.
 * Media already on the phone (same asset) is kept as is. Resolves with the new project's id.
 */
export async function restoreBackup(file: Blob, onProgress?: (f: number) => void): Promise<{ id: string; name: string }> {
  const entries = await readTar(file).catch((e: Error) => {
    throw new Error(e.message.includes("backup") ? e.message : "This isn't a Reel Studio backup file.");
  });
  const head = entries.find((e) => e.name === MANIFEST);
  if (!head) throw new Error("This isn't a Reel Studio backup file.");
  let m: BackupManifest;
  try {
    m = JSON.parse(await head.data.text()) as BackupManifest;
  } catch {
    throw new Error("The backup file is damaged.");
  }
  if (m?.format !== FORMAT || !m.project || !Array.isArray(m.project.clips) || !Array.isArray(m.assets)) throw new Error("This isn't a Reel Studio backup file.");
  if (m.version > 1) throw new Error("This backup was made by a newer version of the app. Update the app, then try again.");

  const assets = m.assets.filter(checkAsset);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const total = assets.reduce((s, a) => s + Object.values(a.files).reduce((t, f) => t + (f ? (byName.get(f)?.size ?? 0) : 0), 0), 0) || 1;
  let done = 0;
  let order = 0;
  for (const id of await list("assets")) order = Math.max(order, (await readJson<Asset>(`assets/${id}/asset.json`).catch(() => null))?.order ?? 0);
  for (const a of assets) {
    if (await readJson<Asset>(`assets/${a.id}/asset.json`)) continue; // already in this phone's library
    if (!byName.has(a.files.original)) continue; // incomplete backup: leave it missing
    for (const f of Object.values(a.files)) {
      const data = f ? byName.get(f) : undefined;
      if (!f || !data) continue;
      await writeFile(f, data);
      done += data.size;
      onProgress?.(Math.min(0.99, done / total));
    }
    const files = Object.fromEntries(Object.entries(a.files).filter(([, f]) => f && byName.has(f))) as Asset["files"];
    await writeJson(`assets/${a.id}/asset.json`, { ...a, files, order: ++order, status: a.status === "processing" ? "error" : a.status });
  }

  const id = `prj_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const exists = !!(await readJson<Project>(`projects/${m.project.id}.json`).catch(() => null));
  const now = new Date().toISOString();
  const project = migrateProject({
    ...m.project,
    id,
    name: exists ? `${m.project.name} (restored)` : m.project.name,
    updatedAt: now,
    analysisJobId: undefined,
    analysisStatus: m.project.analysisStatus === "pending" ? (m.project.analysis ? "done" : "none") : m.project.analysisStatus,
  });
  await writeJson(`projects/${id}.json`, project);
  onProgress?.(1);
  return { id, name: project.name };
}
