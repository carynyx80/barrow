import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { getAddress, isAddress, recoverMessageAddress, type Hex } from "viem";
import { generateSiweNonce, parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { z } from "zod";
import { client } from "./chain";
import { db, dbReady, DbUnavailableError } from "./db";
import { env } from "./env";
import { logger } from "./log";
import { TokenBucket } from "./ratelimit";

export const COOKIE = "sq_session";
const SESSION_SEC = 24 * 3600;
const NONCE_TTL_MS = 10 * 60_000;

const memNonces = new Map<string, number>();
setInterval(() => {
  const now = Date.now();
  for (const [n, at] of memNonces) if (now - at > NONCE_TTL_MS) memNonces.delete(n);
}, 60_000).unref();

const authLimiter = new TokenBucket(0.5, 10);

export interface Session { address: string; exp: number }

export function readSession(req: FastifyRequest): Session | null {
  const raw = req.cookies?.[COOKIE];
  if (!raw) return null;
  const un = req.unsignCookie(raw);
  if (!un.valid || !un.value) return null;
  try {
    const s = JSON.parse(Buffer.from(un.value, "base64url").toString("utf8")) as Session;
    if (typeof s.address !== "string" || !isAddress(s.address) || typeof s.exp !== "number") return null;
    if (s.exp * 1000 < Date.now()) return null;
    return { address: s.address.toLowerCase(), exp: s.exp };
  } catch {
    return null;
  }
}

/** Short-lived websocket ticket: the session, re-signed with a 60 s expiry, for sockets that cannot send the cookie. */
const TICKET_SEC = 60;
export function issueTicket(app: FastifyInstance, s: Session): string {
  const exp = Math.min(s.exp, Math.floor(Date.now() / 1000) + TICKET_SEC);
  return app.signCookie(Buffer.from(JSON.stringify({ address: s.address, exp, k: "ws" })).toString("base64url"));
}
export function sessionFromTicket(app: FastifyInstance, ticket: string | undefined): Session | null {
  if (!ticket || ticket.length > 512) return null;
  const un = app.unsignCookie(ticket);
  if (!un.valid || !un.value) return null;
  try {
    const s = JSON.parse(Buffer.from(un.value, "base64url").toString("utf8")) as Session & { k?: string };
    if (s.k !== "ws" || !isAddress(s.address) || typeof s.exp !== "number" || s.exp * 1000 < Date.now()) return null;
    return { address: s.address.toLowerCase(), exp: s.exp };
  } catch {
    return null;
  }
}

/** For the websocket upgrade: parse cookies from a raw header with the same signer. */
export function sessionFromCookieHeader(app: FastifyInstance, header: string | undefined): Session | null {
  if (!header) return null;
  const parsed = app.parseCookie(header);
  const raw = parsed[COOKIE];
  if (!raw) return null;
  const un = app.unsignCookie(raw);
  if (!un.valid || !un.value) return null;
  try {
    const s = JSON.parse(Buffer.from(un.value, "base64url").toString("utf8")) as Session;
    if (!isAddress(s.address) || s.exp * 1000 < Date.now()) return null;
    return { address: s.address.toLowerCase(), exp: s.exp };
  } catch {
    return null;
  }
}

export function requireSession(req: FastifyRequest, reply: FastifyReply): Session | null {
  const s = readSession(req);
  if (!s) {
    void reply.code(401).send({ error: "unauthorized", message: "Sign in with your wallet first." });
    return null;
  }
  return s;
}

async function storeNonce(nonce: string) {
  if (dbReady()) {
    await db().query("INSERT INTO auth_nonces (nonce) VALUES ($1)", [nonce]);
    await db().query("DELETE FROM auth_nonces WHERE created_at < now() - interval '1 day'").catch(() => undefined);
  } else memNonces.set(nonce, Date.now());
}

async function consumeNonce(nonce: string): Promise<boolean> {
  if (dbReady()) {
    const r = await db().query(
      "UPDATE auth_nonces SET used_at = now() WHERE nonce = $1 AND used_at IS NULL AND created_at > now() - interval '10 minutes' RETURNING nonce",
      [nonce],
    );
    return (r.rowCount ?? 0) > 0;
  }
  const at = memNonces.get(nonce);
  memNonces.delete(nonce);
  return at !== undefined && Date.now() - at < NONCE_TTL_MS;
}

export async function handleOf(address: string): Promise<string | null> {
  if (!dbReady()) return null;
  const r = await db().query<{ handle: string | null }>("SELECT handle FROM users WHERE address = $1", [address.toLowerCase()]);
  return r.rows[0]?.handle ?? null;
}

/** Hosts a sign-in message may name: SIWE_DOMAIN (comma-separated), else every WEB_ORIGIN host. */
function expectedDomains(): string[] {
  const list = (env.siweDomain ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (list.length) return list;
  const out: string[] = [];
  for (const o of (env.webOrigin ?? "").split(",")) {
    try { if (o.trim()) out.push(new URL(o.trim()).host.toLowerCase()); } catch { /* skip bad origin */ }
  }
  return out;
}

const RESERVED = new Set(["barrow", "squawk", "admin", "system", "support", "mod", "mods", "moderator", "official", "staff", "team", "robinhood", "help", "security"]);

const VerifyBody = z.object({ message: z.string().min(20).max(4000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });
const HandleBody = z.object({ handle: z.string() });

export function registerAuthRoutes(app: FastifyInstance) {
  app.get("/v1/auth/nonce", async (req, reply) => {
    if (!authLimiter.take(`n:${req.ip}`)) return reply.code(429).send({ error: "rate-limited", message: "Too many requests." });
    const nonce = generateSiweNonce();
    await storeNonce(nonce);
    return { nonce };
  });

  app.post("/v1/auth/verify", async (req, reply) => {
    if (!authLimiter.take(`v:${req.ip}`)) return reply.code(429).send({ error: "rate-limited", message: "Too many requests." });
    const body = VerifyBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad-request", message: "message and signature are required" });
    const { message } = body.data;
    const signature = body.data.signature as Hex;
    const parsed = parseSiweMessage(message);
    if (!parsed.address || !parsed.nonce || !parsed.domain) {
      return reply.code(400).send({ error: "bad-message", message: "Not a valid sign-in message." });
    }
    const domains = expectedDomains();
    const domain = parsed.domain.toLowerCase();
    if (domains.length && !domains.includes(domain)) {
      return reply.code(400).send({ error: "bad-domain", message: "Sign-in message is for a different site." });
    }
    if (!validateSiweMessage({ message: parsed, nonce: parsed.nonce, time: new Date(), ...(domains.length ? { domain: parsed.domain } : {}) })) {
      return reply.code(400).send({ error: "bad-message", message: "Sign-in message expired or invalid." });
    }
    if (!(await consumeNonce(parsed.nonce))) {
      return reply.code(400).send({ error: "bad-nonce", message: "Nonce unknown, used or expired. Try again." });
    }
    const address = getAddress(parsed.address);
    let valid = false;
    try {
      const recovered = await recoverMessageAddress({ message, signature });
      valid = recovered.toLowerCase() === address.toLowerCase();
    } catch {
      valid = false;
    }
    if (!valid) {
      try {
        valid = await client.verifyMessage({ address, message, signature }); // ERC-1271 / ERC-6492 smart wallets
      } catch (err) {
        logger.debug({ err: (err as Error).message?.slice(0, 120) }, "contract signature check failed");
        valid = false;
      }
    }
    if (!valid) return reply.code(401).send({ error: "bad-signature", message: "Signature does not match the address." });

    const lower = address.toLowerCase();
    let handle: string | null = null;
    if (dbReady()) {
      await db().query("INSERT INTO users (address) VALUES ($1) ON CONFLICT (address) DO NOTHING", [lower]);
      handle = await handleOf(lower);
    }
    const session: Session = { address: lower, exp: Math.floor(Date.now() / 1000) + SESSION_SEC };
    reply.setCookie(COOKIE, Buffer.from(JSON.stringify(session)).toString("base64url"), {
      signed: true, httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: SESSION_SEC,
    });
    return { address: lower, handle };
  });

  app.get("/v1/auth/ws-ticket", async (req, reply) => {
    const s = readSession(req);
    if (!s) return reply.code(401).send({ error: "unauthorized", message: "Not signed in." });
    reply.header("cache-control", "no-store");
    return { ticket: issueTicket(app, s), expiresIn: 60 };
  });

  app.get("/v1/auth/me", async (req, reply) => {
    const s = readSession(req);
    if (!s) return reply.code(401).send({ error: "unauthorized", message: "Not signed in." });
    let handle: string | null = null;
    try {
      handle = await handleOf(s.address);
    } catch {
      handle = null;
    }
    return { address: s.address, handle };
  });

  app.post("/v1/auth/logout", async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: "/", secure: true, sameSite: "none", httpOnly: true });
    return { ok: true };
  });

  /** Self-serve deletion: removes every chat line this wallet wrote. Call cards stay: they are ledger records. */
  app.delete("/v1/me/messages", async (req, reply) => {
    const s = requireSession(req, reply);
    if (!s) return;
    if (!dbReady()) throw new DbUnavailableError();
    const r = await db().query("DELETE FROM messages WHERE address = $1 AND kind = 'chat'", [s.address]);
    return { deleted: r.rowCount ?? 0 };
  });

  app.post("/v1/me/handle", async (req, reply) => {
    const s = requireSession(req, reply);
    if (!s) return;
    if (!dbReady()) throw new DbUnavailableError();
    const b = HandleBody.safeParse(req.body);
    const handle = b.success ? b.data.handle.trim().replace(/^@/, "").toLowerCase() : "";
    if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
      return reply.code(400).send({ error: "bad-handle", message: "Handles are 3 to 20 characters: letters a to z, digits 0 to 9, and underscore." });
    }
    if (RESERVED.has(handle)) return reply.code(400).send({ error: "reserved", message: "That handle is reserved." });
    try {
      await db().query(
        "INSERT INTO users (address, handle) VALUES ($1, $2) ON CONFLICT (address) DO UPDATE SET handle = EXCLUDED.handle",
        [s.address, handle],
      );
    } catch (err) {
      if ((err as { code?: string }).code === "23505") return reply.code(409).send({ error: "taken", message: "That handle is taken." });
      throw err;
    }
    return { handle };
  });
}
