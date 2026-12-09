import { checkAccess } from "./auth";
import { HttpError } from "./store";

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wrap a route handler: JSON errors with proper status codes, never an HTML 500 page. */
export function route<C>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    // Checked here as well as in proxy.ts: upload routes bypass the proxy (see src/proxy.ts).
    const denied = checkAccess(req);
    if (denied) return denied;
    try {
      return await fn(req, ctx);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) console.error("[api]", e);
      return Response.json({ error: (e as Error).message || "Server error" }, { status });
    }
  };
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}
