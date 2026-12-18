/**
 * Same-origin proxy to the API. Browsers that block third-party cookies (Safari, iOS in-app browsers) drop the
 * session cookie when the API is on another site — and every *.up.railway.app host is its own site. Routing calls
 * through the web origin makes the session cookie first-party. The API still does all auth; this only relays.
 */
import { NextResponse, type NextRequest } from "next/server";
import { serverRuntimeConfig } from "@/lib/runtime";

export const dynamic = "force-dynamic";

const FORWARD_REQ = ["content-type", "cookie", "authorization", "user-agent", "accept"];
const FORWARD_RES = ["content-type", "cache-control", "retry-after"];

async function relay(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const base = serverRuntimeConfig().apiUrl;
  if (!base) return NextResponse.json({ error: "offline", message: "API offline" }, { status: 503 });
  const { path } = await ctx.params;
  if (path[0] !== "v1") return NextResponse.json({ error: "not-found", message: "Not found." }, { status: 404 });
  const target = `${base}/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;

  const headers = new Headers();
  for (const h of FORWARD_REQ) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  // Client IP for the API's per-IP rate limits (the API trusts the proxy chain).
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip");
  if (ip) headers.set("x-forwarded-for", ip);

  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return NextResponse.json({ error: "offline", message: "API offline" }, { status: 502 });
  }
  const out = new NextResponse(res.status === 204 ? null : await res.arrayBuffer(), { status: res.status });
  for (const h of FORWARD_RES) { const v = res.headers.get(h); if (v) out.headers.set(h, v); }
  // Cookies are set without a Domain attribute, so the browser files them under this (web) origin.
  for (const c of res.headers.getSetCookie()) out.headers.append("set-cookie", c);
  return out;
}

export { relay as GET, relay as POST, relay as PUT, relay as PATCH, relay as DELETE };
