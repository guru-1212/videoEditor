/**
 * Load .env.local / .env like Next.js does for the web server, so the worker sees the same
 * DATA_DIR, FFMPEG_PATH, … Imported first by the worker entry points.
 */
import { existsSync } from "node:fs";
import path from "node:path";

for (const f of [".env.local", ".env"]) {
  const p = path.join(process.cwd(), f);
  if (existsSync(p)) {
    try {
      process.loadEnvFile(p); // never overrides variables that are already set
    } catch (e) {
      console.warn(`[worker] could not read ${f}: ${(e as Error).message}`);
    }
  }
}
