import { route } from "@/lib/server/http";
import { acceptUpload } from "@/lib/server/upload";
import { listAssets } from "@/lib/server/store";

export const GET = route(async (req) => {
  const ids = new URL(req.url).searchParams.get("ids");
  let assets = await listAssets();
  if (ids) {
    const set = new Set(ids.split(","));
    assets = assets.filter((a) => set.has(a.id));
  }
  return Response.json({ assets });
});

/** Raw-body upload: headers `x-file-name`, optional `x-folder`. */
export const POST = route(async (req) => {
  const folder = req.headers.get("x-folder");
  const asset = await acceptUpload(req, { folder: folder ? decodeURIComponent(folder) : null });
  return Response.json({ asset }, { status: 201 });
});
