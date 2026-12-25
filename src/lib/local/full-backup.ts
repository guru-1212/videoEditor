/**
 * "Back up everything" (phone build): every project, every photo, video and song in the library,
 * the user's own templates and the settings, in one file. Made for the times the app has to be
 * uninstalled (a phone change, or an APK signed with a different key), which deletes all of it.
 *
 * Same tar layout as a project backup (see backup.ts): `reel-studio-everything.json` first, then
 * every stored file under its own storage path. Exported videos (renders/ and jobs/) are left out:
 * they are already in the gallery and are big.
 */
import { buildTar, readTar } from "./backup";
import { readJson, writeFile, writeJson } from "./opfs";
import { READY_FILE } from "./ready-copy";

export const FULL_MANIFEST = "reel-studio-everything.json";
const FORMAT = "reel-studio-everything";
/** Top folders that aren't worth keeping: exported videos and their export jobs. */
const SKIP = new Set(["renders", "jobs"]);
const SAFE_PART = /^[a-zA-Z0-9_.\- ()]{1,120}$/;
/** localStorage entry with the user's templates (zustand persist). Merged by id on restore. */
export const TEMPLATES_KEY = "reel-my-templates";

export interface FullBackupManifest {
  format: typeof FORMAT;
  version: 1;
  createdAt: string;
  appVersion: string;
  /** The app's localStorage: templates, settings, What's new marks… */
  storage: Record<string, string>;
  /** Stored file paths in the archive. */
  files: string[];
}

type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };

/** Every stored file, with its storage path ("projects/x.json", "assets/a/original.mp4"…). */
async function storedFiles(): Promise<{ name: string; data: Blob }[]> {
  const out: { name: string; data: Blob }[] = [];
  const walk = async (d: Dir, path: string[]) => {
    for await (const [name, h] of d.entries()) {
      if (!SAFE_PART.test(name) || (!path.length && SKIP.has(name))) continue;
      // Ready copies are made again from the originals after a restore: no need to carry them.
      if (path[0] === "assets" && name === READY_FILE) continue;
      if (h.kind === "directory") await walk(h as Dir, [...path, name]);
      else out.push({ name: [...path, name].join("/"), data: await (h as FileSystemFileHandle).getFile() });
    }
  };
  await walk((await navigator.storage.getDirectory()) as Dir, []);
  return out;
}

function localStorageCopy(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k !== null) out[k] = localStorage.getItem(k) ?? "";
  }
  return out;
}

/** The "everything" backup file and a name for it. */
export async function createFullBackup(appVersion: string): Promise<{ blob: Blob; name: string; files: number }> {
  // Paths longer than tar's 100 bytes can't be stored (none of the app's own are).
  const files = (await storedFiles()).filter((f) => new TextEncoder().encode(f.name).length <= 100);
  const manifest: FullBackupManifest = {
    format: FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    appVersion,
    storage: localStorageCopy(),
    files: files.map((f) => f.name),
  };
  const blob = buildTar([{ name: FULL_MANIFEST, data: new Blob([JSON.stringify(manifest)], { type: "application/json" }) }, ...files]);
  const day = new Date().toISOString().slice(0, 10);
  return { blob, name: `Reel Studio - everything - ${day}.tar`, files: files.length };
}

/** Is this storage path one a restore may write? (No "..", only the app's own kinds of names.) */
export function safeStoredPath(p: string): boolean {
  const parts = p.split("/");
  return parts.length >= 1 && parts.length <= 6 && parts.every((s) => SAFE_PART.test(s) && s !== "." && s !== "..") && !SKIP.has(parts[0]);
}

type PersistedTemplates = { state?: { templates?: { preset?: { id?: string } }[] }; version?: number };

/**
 * The localStorage entries to write: entries this phone doesn't have are added; templates are
 * merged (the phone's own win when both have the same id). Other entries already here are kept.
 */
export function mergeStorage(current: Record<string, string>, backup: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(backup)) {
    if (typeof v !== "string") continue;
    if (!(k in current)) {
      out[k] = v;
      continue;
    }
    if (k !== TEMPLATES_KEY) continue;
    try {
      const mine = JSON.parse(current[k]) as PersistedTemplates;
      const theirs = JSON.parse(v) as PersistedTemplates;
      const have = mine.state?.templates ?? [];
      const ids = new Set(have.map((t) => t.preset?.id));
      const add = (theirs.state?.templates ?? []).filter((t) => t?.preset?.id && !ids.has(t.preset.id));
      if (add.length) out[k] = JSON.stringify({ ...mine, state: { ...mine.state, templates: [...have, ...add] } });
    } catch {
      /* a damaged entry: keep the phone's */
    }
  }
  return out;
}

export interface FullRestoreResult {
  /** Files written (ones already on the phone are kept as they are). */
  written: number;
  skipped: number;
  projects: number;
}

/** The library's folder names: keep this phone's and add the backup's. */
async function mergeLibrary(data: Blob) {
  const mine = await readJson<{ folders?: string[] }>("library.json");
  const theirs = await data.text().then((t) => JSON.parse(t) as { folders?: string[] }).catch(() => null);
  const folders = [...new Set([...(mine?.folders ?? []), ...(theirs?.folders ?? [])])].filter((x) => typeof x === "string" && x);
  await writeJson("library.json", { ...mine, folders });
}

/** Puts everything from the backup back. Nothing on the phone is overwritten. */
export async function restoreFullBackup(file: Blob, onProgress?: (f: number) => void): Promise<FullRestoreResult> {
  const notOurs = "This isn't a “Back up everything” file. For a single reel's backup, use “Restore backup” on the Projects page.";
  const entries = await readTar(file).catch(() => {
    throw new Error(notOurs);
  });
  const head = entries.find((e) => e.name === FULL_MANIFEST);
  if (!head) throw new Error(notOurs);
  let m: FullBackupManifest;
  try {
    m = JSON.parse(await head.data.text()) as FullBackupManifest;
  } catch {
    throw new Error("The backup file is damaged.");
  }
  if (m?.format !== FORMAT || !m.storage || typeof m.storage !== "object") throw new Error(notOurs);
  if (m.version > 1) throw new Error("This backup was made by a newer version of the app. Update the app, then try again.");

  const root = await navigator.storage.getDirectory();
  const exists = async (path: string) => {
    const parts = path.split("/");
    try {
      let d = root;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
      await d.getFileHandle(parts[parts.length - 1]);
      return true;
    } catch {
      return false;
    }
  };

  const files = entries.filter((e) => e.name !== FULL_MANIFEST && safeStoredPath(e.name));
  const total = files.reduce((s, f) => s + f.data.size, 0) || 1;
  let done = 0;
  let written = 0;
  let skipped = 0;
  let projects = 0;
  for (const f of files) {
    if (f.name === "library.json" && (await exists(f.name))) {
      await mergeLibrary(f.data);
      written++;
    } else if (await exists(f.name)) skipped++;
    else {
      await writeFile(f.name, f.data);
      written++;
      if (/^projects\/[^/]+\.json$/.test(f.name)) projects++;
    }
    done += f.data.size;
    onProgress?.(Math.min(0.99, done / total));
  }
  for (const [k, v] of Object.entries(mergeStorage(localStorageCopy(), m.storage))) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* full: the files matter more */
    }
  }
  onProgress?.(1);
  return { written, skipped, projects };
}
