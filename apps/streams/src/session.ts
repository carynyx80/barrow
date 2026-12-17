/** Verifies the api's signed `sq_session` cookie value (@fastify/cookie format: value.base64(HMAC-SHA256)). */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

export interface Session { address: string; exp: number }

function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function verifySession(cookieHeader: string | undefined, headerValue: string | undefined): Session | null {
  if (!env.sessionSecret) return null;
  let raw = headerValue ?? parseCookie(cookieHeader, "sq_session");
  if (!raw) return null;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = raw.slice(0, dot);
  const sig = Buffer.from(raw.slice(dot + 1));
  const expected = Buffer.from(createHmac("sha256", env.sessionSecret).update(value).digest("base64").replace(/=+$/, ""));
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Session;
    if (typeof s.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(s.address) || typeof s.exp !== "number") return null;
    if (s.exp * 1000 < Date.now()) return null;
    return { address: s.address.toLowerCase(), exp: s.exp };
  } catch {
    return null;
  }
}
