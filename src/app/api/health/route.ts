import { route } from "@/lib/server/http";
import { DATA_DIR, readHeartbeat } from "@/lib/server/store";

export const GET = route(async () => {
  const hb = await readHeartbeat();
  const workerOnline = !!hb && Date.now() - hb.at < 10_000;
  return Response.json({ ok: true, workerOnline, worker: hb, dataDir: DATA_DIR });
});
