import { route } from "@/lib/server/http";
import { getJob, HttpError } from "@/lib/server/store";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) throw new HttpError(404, "Job not found");
  return Response.json({ job: { ...job, payload: undefined } });
});
