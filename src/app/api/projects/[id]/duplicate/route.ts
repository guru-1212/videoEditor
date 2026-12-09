import { route } from "@/lib/server/http";
import { duplicateProject } from "@/lib/server/store";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { id } = await params;
  return Response.json({ project: await duplicateProject(id) }, { status: 201 });
});
