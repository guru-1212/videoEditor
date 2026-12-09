import { route } from "@/lib/server/http";
import { requestCancel } from "@/lib/server/store";

export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { id } = await params;
  await requestCancel(id);
  return Response.json({ ok: true });
});
