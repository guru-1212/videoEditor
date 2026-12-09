import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "@/lib/server/auth";

/** Applies the optional APP_PASSWORD to every page and API route. */
export function proxy(request: NextRequest) {
  return checkAccess(request) ?? NextResponse.next();
}

export const config = {
  matcher: [
    // Static build output and fonts stay public (no secrets there).
    // /api/assets/** is skipped here because a proxy buffers request bodies (10 MB cap), which would
    // break large uploads; those routes call checkAccess() themselves.
    "/((?!_next/static|_next/image|favicon.ico|fonts/|api/assets).*)",
  ],
};
