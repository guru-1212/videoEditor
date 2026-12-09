/**
 * Chunked uploads through the real route handlers: pieces, a retried piece, a gap, and finishing
 * both a new upload and a file replacement. Uses a temporary DATA_DIR.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const tmp = path.join(os.tmpdir(), `reel-up-${Date.now()}`);
process.env.DATA_DIR = path.join(tmp, "data");

const CHUNK = 1024 * 1024;
const file = randomBytes(CHUNK * 3 + 12345); // 3 full pieces and a partial one
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function chunk(id: string, offset: number, data: Buffer) {
  const { POST } = await import("@/app/api/assets/chunks/route");
  return POST(new Request("http://x/api/assets/chunks", { method: "POST", headers: { "x-upload-id": id, "x-offset": String(offset) }, body: new Uint8Array(data) }), undefined as never);
}

async function sendAll(id: string) {
  for (let off = 0; off < file.length; off += CHUNK) {
    const r = await chunk(id, off, file.subarray(off, off + CHUNK));
    expect(r.status).toBe(200);
  }
}

afterAll(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe("chunked upload", () => {
  it("joins the pieces into the original file and queues processing", async () => {
    await sendAll("up_test1");
    // Retrying a piece that already arrived must not duplicate data.
    expect((await chunk("up_test1", CHUNK, file.subarray(CHUNK, CHUNK * 2))).status).toBe(200);
    // …but it truncated everything after it, so send the rest again.
    for (let off = CHUNK * 2; off < file.length; off += CHUNK) await chunk("up_test1", off, file.subarray(off, off + CHUNK));

    const { POST } = await import("@/app/api/assets/route");
    const res = await POST(
      new Request("http://x/api/assets", { method: "POST", headers: { "x-file-name": "clip.mp4", "x-upload-id": "up_test1", "x-total-size": String(file.length) } }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    const { asset } = (await res.json()) as { asset: { id: string; size: number; files: { original: string } } };
    expect(asset.size).toBe(file.length);
    const { resolveKey, listJobs } = await import("@/lib/server/store");
    expect(sha(await fs.readFile(resolveKey(asset.files.original)))).toBe(sha(file));
    expect((await listJobs({ type: "probe" })).some((j) => j.assetId === asset.id)).toBe(true);
  });

  it("rejects a piece that would leave a gap, and an incomplete finish", async () => {
    expect((await chunk("up_test2", 0, file.subarray(0, CHUNK))).status).toBe(200);
    const gap = await chunk("up_test2", CHUNK * 2, file.subarray(CHUNK * 2, CHUNK * 3));
    expect(gap.status).toBe(409);
    const { POST } = await import("@/app/api/assets/route");
    const res = await POST(
      new Request("http://x/api/assets", { method: "POST", headers: { "x-file-name": "clip.mp4", "x-upload-id": "up_test2", "x-total-size": String(file.length) } }),
      undefined as never,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/incomplete/i);
  });

  it("rejects unsafe upload ids", async () => {
    expect((await chunk("../../evil", 0, file.subarray(0, 10))).status).toBe(400);
  });

  it("finishes a replacement from pieces too", async () => {
    const { POST: create } = await import("@/app/api/assets/route");
    const small = randomBytes(2000);
    const first = await create(new Request("http://x/api/assets", { method: "POST", headers: { "x-file-name": "a.mp4" }, body: new Uint8Array(small) }), undefined as never);
    const { asset } = (await first.json()) as { asset: { id: string } };
    await sendAll("up_test3");
    const { POST: replace } = await import("@/app/api/assets/[id]/replace/route");
    const res = await replace(
      new Request(`http://x/api/assets/${asset.id}/replace`, { method: "POST", headers: { "x-file-name": "b.mp4", "x-upload-id": "up_test3", "x-total-size": String(file.length) } }),
      { params: Promise.resolve({ id: asset.id }) },
    );
    expect(res.status).toBe(200);
    const { resolveKey, getAsset } = await import("@/lib/server/store");
    const after = (await getAsset(asset.id))!;
    expect(after.size).toBe(file.length);
    expect(sha(await fs.readFile(resolveKey(after.files.original)))).toBe(sha(file));
  });
});
