/**
 * Phone storage: the browser's private file system (OPFS), laid out like the server's data folder
 * (projects/<id>.json, assets/<id>/…, jobs/<id>.json, renders/<jobId>/…, library.json).
 *
 * Media elements need URLs, so every stored file a screen can show gets a blob: URL. They are
 * created before an API answer is returned (see `withUrls`), which keeps `fileUrl()` synchronous.
 */

let rootPromise: Promise<FileSystemDirectoryHandle> | null = null;

function root(): Promise<FileSystemDirectoryHandle> {
  if (!rootPromise) {
    if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
      return Promise.reject(new Error("This browser can't store files on the device (no Origin Private File System)."));
    }
    // Ask the browser not to clear our files when the device runs low on space.
    void navigator.storage.persist?.().catch(() => false);
    rootPromise = navigator.storage.getDirectory();
  }
  return rootPromise;
}

const SAFE_PART = /^[a-zA-Z0-9_.\- ()]{1,120}$/;

function parts(key: string): string[] {
  const p = key.split("/").filter(Boolean);
  if (!p.length || p.some((s) => s === "." || s === ".." || !SAFE_PART.test(s))) throw new Error(`Invalid storage key: ${key}`);
  return p;
}

async function dir(path: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
  let d = await root();
  for (const name of path) {
    try {
      d = await d.getDirectoryHandle(name, { create });
    } catch (e) {
      if (!create && (e as DOMException).name === "NotFoundError") return null;
      throw e;
    }
  }
  return d;
}

export async function writeFile(key: string, data: Blob | BufferSource | string): Promise<void> {
  const p = parts(key);
  const d = (await dir(p.slice(0, -1), true))!;
  const fh = await d.getFileHandle(p[p.length - 1], { create: true });
  const w = await fh.createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => undefined);
    throw e;
  }
  forgetUrl(key);
}

/** Open a file for writing in pieces (big exports). */
export async function openWritable(key: string): Promise<FileSystemWritableFileStream> {
  const p = parts(key);
  const d = (await dir(p.slice(0, -1), true))!;
  const fh = await d.getFileHandle(p[p.length - 1], { create: true });
  forgetUrl(key);
  return fh.createWritable();
}

export async function readFile(key: string): Promise<File | null> {
  const p = parts(key);
  const d = await dir(p.slice(0, -1), false);
  if (!d) return null;
  try {
    return await (await d.getFileHandle(p[p.length - 1])).getFile();
  } catch (e) {
    if ((e as DOMException).name === "NotFoundError" || (e as DOMException).name === "TypeMismatchError") return null;
    throw e;
  }
}

export async function readJson<T>(key: string): Promise<T | null> {
  const f = await readFile(key);
  if (!f) return null;
  try {
    return JSON.parse(await f.text()) as T;
  } catch {
    return null;
  }
}

export const writeJson = (key: string, data: unknown) => writeFile(key, JSON.stringify(data));

/** Remove a file or a whole folder. Missing paths are fine. */
export async function remove(key: string): Promise<void> {
  const p = parts(key);
  const d = await dir(p.slice(0, -1), false);
  if (!d) return;
  for (const k of [...urls.keys()]) if (k === key || k.startsWith(`${key}/`)) forgetUrl(k);
  await d.removeEntry(p[p.length - 1], { recursive: true }).catch((e: DOMException) => {
    if (e.name !== "NotFoundError") throw e;
  });
}

/** Names inside a folder (files and folders). */
export async function list(folder: string): Promise<string[]> {
  const d = await dir(parts(folder), false);
  if (!d) return [];
  const out: string[] = [];
  for await (const name of (d as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(name);
  return out;
}

/* ------------------------------------------------------------------ */
/* blob: URLs for stored files                                          */
/* ------------------------------------------------------------------ */

const urls = new Map<string, string>();

function forgetUrl(key: string) {
  const u = urls.get(key);
  if (u) URL.revokeObjectURL(u);
  urls.delete(key);
}

/** URL for a stored file, or "" when it hasn't been prepared (see `prepareUrls`). */
export function urlFor(key: string): string {
  return urls.get(key) ?? "";
}

/** Create blob: URLs for these keys (cheap: the File is backed by storage, not memory). */
export async function prepareUrls(keys: Iterable<string | null | undefined>): Promise<void> {
  const todo = [...new Set([...keys].filter((k): k is string => !!k && !urls.has(k)))];
  await Promise.all(
    todo.map(async (k) => {
      const f = await readFile(k).catch(() => null);
      if (f && !urls.has(k)) urls.set(k, URL.createObjectURL(f));
    }),
  );
}
