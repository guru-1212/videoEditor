import { body, route } from "@/lib/server/http";
import { createNewProject, listProjects } from "@/lib/server/store";

export const GET = route(async () => Response.json({ projects: await listProjects() }));

export const POST = route(async (req) => {
  const { name } = await body<{ name?: string }>(req);
  return Response.json({ project: await createNewProject(name) }, { status: 201 });
});
