import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { MIME_BY_EXT } from "@/lib/engine/formats";
import { route } from "@/lib/server/http";
import { HttpError, resolveKey } from "@/lib/server/store";

const EXTRA_MIME: Record<string, string> = { json: "application/json", jpg: "image/jpeg", png: "image/png", wav: "audio/wav", mp4: "video/mp4" };

/** Serve stored files with HTTP Range support (needed for video/audio seeking). */
export const GET = route<{ params: Promise<{ path: string[] }> }>(async (req, { params }) => {
  const { path: parts } = await params;
  const abs = resolveKey(parts.map(decodeURIComponent).join("/"));
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat?.isFile()) throw new HttpError(404, "File not found");
  const ext = path.extname(abs).slice(1).toLowerCase();
  const type = EXTRA_MIME[ext] ?? MIME_BY_EXT[ext] ?? "application/octet-stream";
  const url = new URL(req.url);
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": /[\\/](thumb|filmstrip|preview|master|original)\./.test(abs) ? "private, max-age=3600" : "no-cache",
  };
  if (url.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="${path.basename(abs).replace(/"/g, "")}"`;
  }
  const range = req.headers.get("range");
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      let start = m[1] ? Number(m[1]) : NaN;
      let end = m[2] ? Number(m[2]) : stat.size - 1;
      if (Number.isNaN(start)) {
        start = Math.max(0, stat.size - end);
        end = stat.size - 1;
      }
      end = Math.min(end, stat.size - 1);
      if (start > end || start >= stat.size) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
      }
      const stream = Readable.toWeb(createReadStream(abs, { start, end })) as ReadableStream;
      return new Response(stream, {
        status: 206,
        headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": String(end - start + 1) },
      });
    }
  }
  const stream = Readable.toWeb(createReadStream(abs)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, "Content-Length": String(stat.size) } });
});
