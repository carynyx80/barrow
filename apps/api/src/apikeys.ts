/**
 * Agent API keys (replace on-chain session keys). Format `brw_<43 base64url chars>`, shown once, stored as sha256.
 * Keys may only place orders, close/reduce positions and read account/positions/calls. Never withdrawals, keys or chat.
 */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { markets, params } from "@squawk/config";
import { readSession } from "./auth";
import { db } from "./db";
import { fmt, toMicro } from "./ledger";
import { WindowLimit } from "./ratelimit";

export interface ApiKey {
  id: string;
  owner: string;
  label: string;
  prefix: string;
  maxOrderUsd: bigint; // micro
  maxLeverage: number;
  maxDailyLossUsd: bigint; // micro
  markets: string[] | null;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface Actor {
  address: string;
  key: ApiKey | null;
}

interface Row {
  id: string; owner: string; label: string; key_prefix: string; max_order_usd: string; max_leverage: string; max_daily_loss_usd: string;
  markets: string[] | null; expires_at: Date; revoked_at: Date | null; last_used_at: Date | null; created_at: Date;
}
const toKey = (r: Row): ApiKey => ({
  id: r.id, owner: r.owner, label: r.label, prefix: r.key_prefix, maxOrderUsd: BigInt(r.max_order_usd), maxLeverage: Number(r.max_leverage),
  maxDailyLossUsd: BigInt(r.max_daily_loss_usd), markets: r.markets, expiresAt: r.expires_at, revokedAt: r.revoked_at,
  lastUsedAt: r.last_used_at, createdAt: r.created_at,
});
export const keyView = (k: ApiKey) => ({
  id: k.id, label: k.label, prefix: k.prefix, maxOrderUsd: fmt(k.maxOrderUsd), maxLeverage: k.maxLeverage, maxDailyLossUsd: fmt(k.maxDailyLossUsd),
  markets: k.markets, expiresAt: k.expiresAt.toISOString(), revokedAt: k.revokedAt?.toISOString() ?? null,
  lastUsedAt: k.lastUsedAt?.toISOString() ?? null, createdAt: k.createdAt.toISOString(),
  active: !k.revokedAt && k.expiresAt.getTime() > Date.now(),
});

export const hashKey = (raw: string) => createHash("sha256").update(raw).digest("hex");

const keyReqLimit = new WindowLimit(60, 60_000);
export const keyOrderLimit = new WindowLimit(30, 3_600_000);

export class AuthFail extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function keyFromBearer(raw: string): Promise<ApiKey> {
  if (!/^(?:brw|sqk)_[A-Za-z0-9_-]{20,80}$/.test(raw)) throw new AuthFail(401, "bad-key", "Malformed API key.");
  const r = await db().query<Row>("SELECT * FROM api_keys WHERE key_hash = $1", [hashKey(raw)]);
  const row = r.rows[0];
  if (!row) throw new AuthFail(401, "bad-key", "Unknown API key.");
  const k = toKey(row);
  if (k.revokedAt) throw new AuthFail(401, "key-revoked", "This API key was revoked.");
  if (k.expiresAt.getTime() <= Date.now()) throw new AuthFail(401, "key-expired", "This API key has expired.");
  const lim = keyReqLimit.take(k.id);
  if (!lim.ok) throw new AuthFail(429, "rate-limited", `API key rate limit: 60 requests/min. Retry in ${lim.retryAfterSec}s.`);
  void db().query("UPDATE api_keys SET last_used_at = now() WHERE id = $1", [k.id]).catch(() => undefined);
  return k;
}

/**
 * Resolve who is calling: SIWE session cookie, or (only where allowKey) `Authorization: Bearer sqk_...`.
 * Sends 401/403/429 and returns null on failure.
 */
export async function requireActor(req: FastifyRequest, reply: FastifyReply, opts: { allowKey: boolean }): Promise<Actor | null> {
  const auth = req.headers.authorization;
  if (auth && /^Bearer\s+(?:brw|sqk)_/i.test(auth)) {
    if (!opts.allowKey) {
      void reply.code(403).send({ error: "key-scope", message: "API keys can only place orders, close positions and read account, positions and calls." });
      return null;
    }
    try {
      const key = await keyFromBearer(auth.replace(/^Bearer\s+/i, "").trim());
      return { address: key.owner, key };
    } catch (err) {
      if (err instanceof AuthFail) {
        void reply.code(err.status).send({ error: err.code, message: err.message });
        return null;
      }
      throw err;
    }
  }
  const s = readSession(req);
  if (!s) {
    void reply.code(401).send({ error: "unauthorized", message: "Sign in with your wallet first." });
    return null;
  }
  return { address: s.address, key: null };
}

const marketIds = markets.map((m) => m.id);
const CreateBody = z.object({
  label: z.string().trim().min(1).max(40),
  maxOrderUsd: z.union([z.number(), z.string()]),
  maxLeverage: z.number().min(1).max(params.leverage.CRYPTO.base),
  maxDailyLossUsd: z.union([z.number(), z.string()]),
  markets: z.array(z.string()).max(markets.length).optional(),
  expiresInDays: z.number().int().min(1).max(30),
});

export function registerApiKeyRoutes(app: FastifyInstance) {
  app.post("/v1/api-keys", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    const b = CreateBody.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad-request", message: b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    const maxOrder = toMicro(b.data.maxOrderUsd);
    const maxLoss = toMicro(b.data.maxDailyLossUsd);
    if (maxOrder <= 0n || maxLoss <= 0n) return reply.code(400).send({ error: "bad-request", message: "maxOrderUsd and maxDailyLossUsd must be > 0." });
    let mk: string[] | null = null;
    if (b.data.markets && b.data.markets.length) {
      mk = [];
      for (const m of b.data.markets) {
        const id = marketIds.find((x) => x.toLowerCase() === m.toLowerCase());
        if (!id) return reply.code(400).send({ error: "bad-market", message: `Unknown market ${m}.` });
        mk.push(id);
      }
    }
    const active = await db().query<{ n: number }>("SELECT count(*)::int AS n FROM api_keys WHERE owner = $1 AND revoked_at IS NULL AND expires_at > now()", [actor.address]);
    if (active.rows[0].n >= 10) return reply.code(400).send({ error: "too-many-keys", message: "At most 10 active API keys. Revoke one first." });
    const raw = `brw_${randomBytes(32).toString("base64url")}`;
    const r = await db().query<Row>(
      `INSERT INTO api_keys (owner, label, key_hash, key_prefix, max_order_usd, max_leverage, max_daily_loss_usd, markets, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(days => $9)) RETURNING *`,
      [actor.address, b.data.label, hashKey(raw), raw.slice(0, 10), maxOrder.toString(), b.data.maxLeverage, maxLoss.toString(), mk, b.data.expiresInDays],
    );
    return { key: raw, ...keyView(toKey(r.rows[0])), note: "Shown once. Barrow stores only a hash. This key can trade and read; it can never withdraw." };
  });

  app.get("/v1/api-keys", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    const r = await db().query<Row>("SELECT * FROM api_keys WHERE owner = $1 ORDER BY created_at DESC LIMIT 50", [actor.address]);
    return { keys: r.rows.map((x) => keyView(toKey(x))) };
  });

  app.delete<{ Params: { id: string } }>("/v1/api-keys/:id", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return reply.code(404).send({ error: "not-found", message: "Unknown key." });
    const r = await db().query<Row>("UPDATE api_keys SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 AND owner = $2 RETURNING *", [req.params.id, actor.address]);
    if (!r.rows[0]) return reply.code(404).send({ error: "not-found", message: "Unknown key." });
    return keyView(toKey(r.rows[0]));
  });
}
