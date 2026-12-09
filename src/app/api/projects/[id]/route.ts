import { migrateProject } from "@/lib/engine/project";
import type { Project } from "@/lib/engine/types";
import { body, route } from "@/lib/server/http";
import { deleteProject, getProject, HttpError, saveProject } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) throw new HttpError(404, "Project not found");
  return Response.json({ project });
});

export const PUT = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const { project } = await body<{ project: Project }>(req);
  if (!project || project.id !== id) throw new HttpError(400, "Project id mismatch");
  if (!Array.isArray(project.clips) || !Array.isArray(project.tracks)) throw new HttpError(400, "Malformed project");
  const saved = await saveProject(migrateProject(project));
  return Response.json({ updatedAt: saved.updatedAt });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  await deleteProject(id);
  return Response.json({ ok: true });
});
