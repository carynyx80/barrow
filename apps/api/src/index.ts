import Fastify, { type FastifyBaseLogger } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { z } from "zod";
import { tokens } from "@squawk/config";
import { parseUtterance } from "@squawk/voice-grammar";
import { registerAiRoutes } from "./ai";
import { registerApiKeyRoutes } from "./apikeys";
import { registerAuthRoutes } from "./auth";
import { depositStatus, startDepositWatcher, stopDepositWatcher } from "./deposits";
import { startPayouts, stopPayouts } from "./payouts";
import { startEngine, stopEngine } from "./engine";
import { registerTradingRoutes } from "./trading";
import { getBlockNumber } from "./chain";
import { closeDb, dbPing, DbUnavailableError, initDb } from "./db";
import { allowedOrigins, env } from "./env";
import { ApiError, registerGangRoutes } from "./gangs";
import { logger } from "./log";
import { candles, getMarket, listMarkets, rpcHealthy, startPoller, stopPoller } from "./markets";
import { getProof } from "./proof";
import { TokenBucket } from "./ratelimit";
import { registerWs, startWsTimers, stopWsTimers } from "./ws";

if (env.generatedSecret) {
  logger.warn("SESSION_SECRET is not set: generated a random one for this process; sessions will not survive a restart");
}

const app = Fastify({
  loggerInstance: logger as unknown as FastifyBaseLogger,
  trustProxy: true,
  bodyLimit: 64 * 1024,
  disableRequestLogging: false,
});

const origins = allowedOrigins();
await app.register(cors, {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // same-origin / server-to-server / curl
    const o = origin.replace(/\/$/, "");
    cb(null, origins.includes(o));
  },
  credentials: true,
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: ["content-type", "authorization"],
});
await app.register(cookie, { secret: env.sessionSecret });
await app.register(websocket, { options: { maxPayload: 8 * 1024 } });

// Generic per-IP limiter for writes (route-specific limits sit on top).
const writeLimiter = new TokenBucket(5, 30);
app.addHook("onRequest", async (req, reply) => {
  if ((req.method === "POST" || req.method === "DELETE") && !writeLimiter.take(req.ip)) {
    return reply.code(429).send({ error: "rate-limited", message: "Too many requests." });
  }
});

app.setErrorHandler((err, req, reply) => {
  if (err instanceof DbUnavailableError) {
    return reply.code(503).send({ error: "db-unavailable", message: "This feature needs the database, which is not configured or unreachable." });
  }
  if (err instanceof ApiError) return reply.code(err.status).send({ error: err.code, message: err.message });
  const status = (err as { statusCode?: number }).statusCode;
  if (status && status >= 400 && status < 500) {
    return reply.code(status).send({ error: "bad-request", message: (err as Error).message });
  }
  req.log.error({ err: (err as Error).message }, "unhandled error");
  return reply.code(500).send({ error: "internal", message: "Something went wrong." });
});

// ───────── health ─────────
app.get("/healthz", async () => {
  const [db, block] = await Promise.all([dbPing(), getBlockNumber()]);
  return {
    ok: true, db, rpc: block !== null || rpcHealthy(), block, mode: "offchain-custodial",
    deposits: { lastScanAt: depositStatus.lastScanAt ? new Date(depositStatus.lastScanAt).toISOString() : null, cursor: depositStatus.cursor, error: depositStatus.lastError },
  };
});
app.get("/", async () => ({ name: "barrow-api", ok: true, mode: "offchain-custodial", docs: "/v1/markets, /v1/reserves, /v1/deposit-info, /healthz" }));

// ───────── markets ─────────
app.get("/v1/markets", async (_req, reply) => {
  reply.header("cache-control", "public, max-age=10");
  return listMarkets();
});
app.get<{ Params: { id: string } }>("/v1/markets/:id", async (req, reply) => {
  const m = await getMarket(req.params.id);
  if (!m) return reply.code(404).send({ error: "not-found", message: "Unknown market." });
  return m;
});
app.get<{ Params: { id: string }; Querystring: { tf?: string } }>("/v1/markets/:id/candles", async (req, reply) => {
  const tf = req.query.tf === "1h" ? "1h" : req.query.tf === undefined || req.query.tf === "5m" ? "5m" : null;
  if (!tf) return reply.code(400).send({ error: "bad-request", message: "tf must be 5m or 1h" });
  const c = await candles(req.params.id, tf);
  if (c === null) return reply.code(404).send({ error: "not-found", message: "Unknown market." });
  return { candles: c, source: "oracle rounds stored by this api" };
});

// ───────── proof ─────────
app.get("/v1/proof", async () => getProof());

// ───────── spot ─────────
app.get("/v1/spot/tokens", async () => ({ tokens: tokens.filter((t) => t.enabled) }));

// ───────── auth, gangs, ai ─────────
registerAuthRoutes(app);
registerGangRoutes(app);
registerAiRoutes(app);

// ───────── off-chain custodial engine ─────────
registerTradingRoutes(app);
registerApiKeyRoutes(app);
app.get("/v1/vault", async () => ({ contractsDeployed: false, mode: "offchain", reserves: "/v1/reserves" }));

// ───────── voice ─────────
const VoiceBody = z.object({ transcript: z.string().max(500) });
app.post("/v1/voice/parse", async (req, reply) => {
  const b = VoiceBody.safeParse(req.body);
  if (!b.success) return reply.code(400).send({ error: "bad-request", message: "transcript is required" });
  const r = parseUtterance(b.data.transcript);
  return r.ok ? { ok: true, ticket: r.ticket } : { ok: false, reason: r.reason, detail: r.detail, transcript: b.data.transcript };
});

// ───────── websocket ─────────
registerWs(app);

// ───────── boot ─────────
const dbOk = await initDb();
await app.listen({ port: env.port, host: env.host });
startPoller();
startWsTimers();
if (dbOk && env.enginesEnabled) {
  startDepositWatcher();
  startPayouts();
  startEngine(env.engineTickMs);
} else {
  logger.warn({ dbOk, enginesEnabled: env.enginesEnabled }, "deposit watcher and engine loop not started");
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  stopPoller();
  stopWsTimers();
  stopDepositWatcher();
  stopPayouts();
  stopEngine();
  try {
    await app.close();
  } catch {
    /* ignore */
  }
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
