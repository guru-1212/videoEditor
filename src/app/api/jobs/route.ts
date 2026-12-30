import { hasPicture } from "@/lib/engine/project";
import type { ExportSettings, JobType, Project } from "@/lib/engine/types";
import { body, route } from "@/lib/server/http";
import { createJob, getAsset, HttpError, listJobs } from "@/lib/server/store";

/** Jobs are returned without their (potentially large) payload. */
const slim = <T extends { payload?: unknown }>(j: T) => ({ ...j, payload: undefined });

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const ids = q.get("ids")?.split(",").filter(Boolean);
  let jobs = await listJobs({ projectId: q.get("projectId") ?? undefined, type: (q.get("type") as JobType) ?? undefined });
  if (ids?.length) jobs = jobs.filter((j) => ids.includes(j.id));
  return Response.json({ jobs: jobs.map(slim) });
});

type CreateBody =
  | { type: "analyze"; projectId: string; assetId: string; sensitivity?: number; manualBpm?: number | null }
  | { type: "render"; project: Project; settings: ExportSettings };

export const POST = route(async (req) => {
  const b = await body<CreateBody>(req);
  if (b.type === "analyze") {
    const asset = await getAsset(b.assetId);
    if (!asset || asset.kind !== "audio") throw new HttpError(400, "Analyze needs an audio asset");
    const sensitivity = Math.min(1, Math.max(0, Number(b.sensitivity ?? 0.5)));
    const manualBpm = b.manualBpm ? Math.min(300, Math.max(30, Number(b.manualBpm))) : null;
    const job = await createJob("analyze", {
      projectId: b.projectId,
      assetId: b.assetId,
      message: "Waiting for analyzer",
      payload: { assetId: b.assetId, sensitivity, manualBpm },
    });
    return Response.json({ job: slim(job) }, { status: 201 });
  }
  if (b.type === "render") {
    if (!b.project?.id || !Array.isArray(b.project.clips)) throw new HttpError(400, "Missing project");
    const s = b.settings;
    if (![720, 1080, 1440].includes(s.resolution)) throw new HttpError(400, "Resolution must be 720, 1080 or 1440");
    if (![30, 60].includes(s.fps)) throw new HttpError(400, "Frame rate must be 30 or 60");
    if (!hasPicture(b.project.clips)) throw new HttpError(400, "The timeline has no video or image clips");
    const active = await listJobs({ projectId: b.project.id, type: "render", status: ["queued", "running"] });
    if (active.length >= 3) throw new HttpError(429, "Too many exports queued for this project");
    const job = await createJob("render", { projectId: b.project.id, message: "Queued for rendering", payload: { project: b.project, settings: s } });
    return Response.json({ job: slim(job) }, { status: 201 });
  }
  throw new HttpError(400, "Unknown job type");
});
