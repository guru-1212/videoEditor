import { body, route } from "@/lib/server/http";
import { validSubjects } from "@/lib/engine/shot-look";
import { deleteAsset, getAsset, HttpError, updateAsset } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const asset = await getAsset(id);
  if (!asset) throw new HttpError(404, "Asset not found");
  return Response.json({ asset });
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const patch = await body<{ name?: string; folder?: string | null; order?: number; subjects?: unknown }>(req);
  const allowed: Record<string, unknown> = {};
  if (typeof patch.name === "string" && patch.name.trim()) allowed.name = patch.name.trim().slice(0, 180);
  if (patch.folder === null || typeof patch.folder === "string") allowed.folder = patch.folder || null;
  if (typeof patch.order === "number") allowed.order = patch.order;
  if (validSubjects(patch.subjects)) allowed.subjects = patch.subjects;
  return Response.json({ asset: await updateAsset(id, allowed) });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  await deleteAsset(id);
  return Response.json({ ok: true });
});
