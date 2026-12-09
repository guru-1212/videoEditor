import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { extOf, kindOf, MIME_BY_EXT } from "../engine/formats";
import type { Asset } from "../engine/types";
import { assertId, assetDir, createJob, dirs, ensureDirs, HttpError, keyOf, listAssets, newId, saveAsset } from "./store";

export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB || 2048) * 1024 * 1024;
/** Largest single piece of a chunked upload (proxies in front of the app often cap request bodies). */
export const MAX_CHUNK_BYTES = 16 * 1024 * 1024;

const partFile = (uploadId: string) => {
  assertId(uploadId);
  return path.join(dirs.tmp, `upload-${uploadId}.part`);
};

/**
 * Chunked uploads: the browser sends a big file in pieces (`x-upload-id`, `x-offset`), each
 * appended to a part file, then finishes with a normal upload request that names the upload id
 * instead of carrying the file. A piece sent twice (a retry) simply overwrites itself.
 */
export async function appendChunk(req: Request): Promise<number> {
  const uploadId = req.headers.get("x-upload-id") ?? "";
  const offset = Number(req.headers.get("x-offset"));
  if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, "Bad offset");
  if (!req.body) throw new HttpError(400, "Empty chunk");
  const file = partFile(uploadId);
  await fs.mkdir(dirs.tmp, { recursive: true });
  const size = (await fs.stat(file).catch(() => null))?.size ?? 0;
  if (offset > size) throw new HttpError(409, `Missing data before offset ${offset} (have ${size})`);
  if (offset < size) await fs.truncate(file, offset);
  let got = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      got += chunk.length;
      if (got > MAX_CHUNK_BYTES) cb(new HttpError(413, "Chunk too large"));
      else if (offset + got > MAX_UPLOAD_BYTES) cb(new HttpError(413, `File is larger than ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB`));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), limiter, createWriteStream(file, { flags: "a" }));
  } catch (e) {
    await fs.truncate(file, offset).catch(() => undefined); // drop the partial piece; the client retries it
    throw e instanceof HttpError ? e : new HttpError(400, `Upload failed: ${(e as Error).message}`);
  }
  return offset + got;
}

/** Stream a raw request body to disk with a size limit (no buffering of large videos). */
export async function streamToFile(req: Request, dest: string) {
  const uploadId = req.headers.get("x-upload-id");
  if (uploadId) {
    // Finishing a chunked upload: the file is already on disk.
    const part = partFile(uploadId);
    const st = await fs.stat(part).catch(() => null);
    if (!st || st.size === 0) throw new HttpError(400, "Upload not found or empty");
    const expected = Number(req.headers.get("x-total-size") || 0);
    if (expected && st.size !== expected) throw new HttpError(400, `Upload incomplete (${st.size} of ${expected} bytes)`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(part, dest).catch(async () => {
      await fs.copyFile(part, dest);
      await fs.rm(part, { force: true });
    });
    return st.size;
  }
  if (!req.body) throw new HttpError(400, "Empty upload");
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_UPLOAD_BYTES) throw new HttpError(413, `File is larger than ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB`);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  let size = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) cb(new HttpError(413, "File too large"));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), limiter, createWriteStream(dest));
  } catch (e) {
    await fs.rm(dest, { force: true });
    throw e instanceof HttpError ? e : new HttpError(400, `Upload failed: ${(e as Error).message}`);
  }
  if (size === 0) {
    await fs.rm(dest, { force: true });
    throw new HttpError(400, "Empty file");
  }
  return size;
}

export function fileNameFrom(req: Request): string {
  const raw = req.headers.get("x-file-name") || new URL(req.url).searchParams.get("name") || "";
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  name = name.replace(/[\\/]+/g, "_").trim().slice(0, 180);
  if (!name) throw new HttpError(400, "Missing file name");
  return name;
}

/** Accept an upload: validate type, store the original, queue processing. */
export async function acceptUpload(req: Request, opts: { folder?: string | null } = {}): Promise<Asset> {
  await ensureDirs();
  const name = fileNameFrom(req);
  const kind = kindOf(name);
  if (!kind) throw new HttpError(415, `Unsupported file type: ${name}`);
  const ext = extOf(name);
  const id = newId("ast");
  const dest = path.join(assetDir(id), `original.${ext}`);
  const size = await streamToFile(req, dest);
  const order = (await listAssets()).reduce((m, a) => Math.max(m, a.order), 0) + 1;
  const asset: Asset = {
    id,
    kind,
    name,
    mime: MIME_BY_EXT[ext] ?? "application/octet-stream",
    ext,
    size,
    createdAt: new Date().toISOString(),
    folder: opts.folder ?? null,
    order,
    status: "processing",
    files: { original: keyOf(dest) },
  };
  await saveAsset(asset);
  await createJob("probe", { assetId: id, payload: { assetId: id }, message: "Waiting to process" });
  return asset;
}
