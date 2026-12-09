import { body, route } from "@/lib/server/http";
import { getFolders, listAssets, setFolders, updateAsset } from "@/lib/server/store";

export const GET = route(async () => Response.json({ folders: await getFolders() }));

export const POST = route(async (req) => {
  const { name } = await body<{ name: string }>(req);
  const clean = (name ?? "").trim().slice(0, 60);
  if (!clean) return Response.json({ error: "Folder name required" }, { status: 400 });
  await setFolders([...(await getFolders()), clean]);
  return Response.json({ folders: await getFolders() });
});

export const DELETE = route(async (req) => {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  for (const a of await listAssets()) if (a.folder === name) await updateAsset(a.id, { folder: null });
  await setFolders((await getFolders()).filter((f) => f !== name));
  return Response.json({ folders: await getFolders() });
});
