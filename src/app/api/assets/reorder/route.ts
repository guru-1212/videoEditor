import { body, route } from "@/lib/server/http";
import { updateAsset } from "@/lib/server/store";

export const POST = route(async (req) => {
  const { ids } = await body<{ ids: string[] }>(req);
  if (!Array.isArray(ids)) return Response.json({ error: "ids required" }, { status: 400 });
  for (let i = 0; i < ids.length; i++) await updateAsset(ids[i], { order: i + 1 });
  return Response.json({ ok: true });
});
