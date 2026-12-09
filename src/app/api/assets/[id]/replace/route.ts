import fs from "node:fs/promises";
import path from "node:path";
import { extOf, kindOf, MIME_BY_EXT } from "@/lib/engine/formats";
import { route } from "@/lib/server/http";
import { assetDir, createJob, getAsset, HttpError, keyOf, saveAsset } from "@/lib/server/store";
import { fileNameFrom, streamToFile } from "@/lib/server/upload";

/** Replace an asset's file, keeping its id so every clip using it updates. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { id } = await params;
  const asset = await getAsset(id);
  if (!asset) throw new HttpError(404, "Asset not found");
  const name = fileNameFrom(req);
  const kind = kindOf(name);
  if (kind !== asset.kind) throw new HttpError(415, `Replace with another ${asset.kind} file`);
  const ext = extOf(name);
  const dir = assetDir(id);
  const tmp = path.join(dir, `incoming.${ext}`);
  const size = await streamToFile(req, tmp);
  // Remove the old original and every derived file, then move the new file in.
  for (const f of await fs.readdir(dir)) if (f !== "asset.json" && f !== path.basename(tmp)) await fs.rm(path.join(dir, f), { force: true, recursive: true });
  const dest = path.join(dir, `original.${ext}`);
  await fs.rename(tmp, dest);
  const next = await saveAsset({
    ...asset,
    name,
    ext,
    mime: MIME_BY_EXT[ext] ?? asset.mime,
    size,
    status: "processing",
    error: undefined,
    files: { original: keyOf(dest) },
    score: undefined,
    width: undefined,
    height: undefined,
    duration: undefined,
  });
  await createJob("probe", { assetId: id, payload: { assetId: id } });
  return Response.json({ asset: next });
});
