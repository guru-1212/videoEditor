import { timingSafeEqual } from "node:crypto";

/**
 * Optional site-wide password for deployments (APP_PASSWORD). Unset = open, as when running locally.
 * Uses HTTP Basic auth so every client (Chrome on Android/iOS, desktop, video tags, downloads)
 * prompts once and then sends it automatically — no login pages or accounts needed.
 */
const REALM = 'Basic realm="AI Reel Studio", charset="UTF-8"';

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Returns a 401 response when a password is configured and the request doesn't carry it, else null. */
export function checkAccess(req: Request): Response | null {
  const password = process.env.APP_PASSWORD;
  if (!password) return null;
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    // Any user name is accepted; only the password matters.
    const given = decoded.slice(decoded.indexOf(":") + 1);
    if (same(given, password)) return null;
  }
  return new Response("Password required", { status: 401, headers: { "WWW-Authenticate": REALM, "Cache-Control": "no-store" } });
}
