import { route } from "@/lib/server/http";
import { appendChunk } from "@/lib/server/upload";

/** One piece of a chunked upload: headers `x-upload-id`, `x-offset`; raw body. */
export const POST = route(async (req) => {
  const size = await appendChunk(req);
  return Response.json({ size });
});
