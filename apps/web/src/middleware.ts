import { NextResponse, type NextRequest } from "next/server";

/**
 * One canonical host. When CANONICAL_HOST is set (e.g. barrow.work), requests for any other host — www, the Railway
 * service domain — get a permanent redirect there, keeping path and query. Unset: no redirects.
 */
export function middleware(req: NextRequest) {
  const canonical = process.env["CANONICAL_HOST"]?.trim().toLowerCase();
  if (!canonical) return NextResponse.next();
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim().toLowerCase();
  if (!host || host === canonical || host.startsWith("localhost") || host.startsWith("127.") || host.endsWith(".railway.internal")) {
    return NextResponse.next();
  }
  const url = new URL(req.nextUrl.pathname + req.nextUrl.search, `https://${canonical}`);
  return NextResponse.redirect(url, 308);
}

// Health checks and the API relay are exempt: monitors and server-side callers hit the Railway host directly.
export const config = { runtime: "nodejs", matcher: ["/((?!healthz|sq-api|_next/static|_next/image|favicon.ico).*)"] };
