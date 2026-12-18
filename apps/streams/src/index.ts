import { randomUUID } from "node:crypto";
import Fastify, { type FastifyBaseLogger, type FastifyReply, type FastifyRequest } from "fastify";
import { AccessToken, WebhookReceiver } from "livekit-server-sdk";
import { z } from "zod";
import { closeDb, db, dbReady, initDb } from "./db";
import { env, livekitConfigured } from "./env";
import { logger } from "./log";
import { verifySession } from "./session";

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, trustProxy: true, bodyLimit: 64 * 1024 });

// Webhook signatures are computed over the raw body, so keep it as a string.
app.addContentTypeParser(["application/webhook+json", "application/json"], { parseAs: "string" }, (_req, body, done) => done(null, body));

// CORS for the web app (token fetch from the browser).
app.addHook("onRequest", async (req, reply) => {
  const origin = req.headers.origin?.replace(/\/$/, "");
  const allowed = (env.webOrigin ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    reply.header("access-control-allow-origin", origin);
    reply.header("access-control-allow-credentials", "true");
    reply.header("access-control-allow-headers", "content-type, x-squawk-session");
    reply.header("vary", "origin");
  }
  if (req.method === "OPTIONS") return reply.code(204).send();
});

const notConfigured = (reply: FastifyReply) => reply.code(503).send({ error: "not-configured", message: "Streams not configured" });
const session = (req: FastifyRequest) => verifySession(req.headers.cookie, req.headers["x-squawk-session"] as string | undefined);

app.get("/healthz", async () => ({ ok: true, livekit: livekitConfigured(), enabled: env.streamsEnabled, db: dbReady() }));
app.get("/", async () => ({ name: "barrow-streams", ok: true }));

// Public list of rooms that are on air right now. 503 until video credentials exist.
app.get("/v1/streams", async (_req, reply) => {
  if (!livekitConfigured()) return notConfigured(reply);
  if (!dbReady()) return reply.code(503).send({ error: "db-unavailable", message: "Stream list unavailable" });
  const r = await db().query("SELECT id, streamer, gang_id, livekit_room, status, started_at FROM streams WHERE status = 'LIVE' ORDER BY started_at DESC LIMIT 50");
  return { streams: r.rows };
});

const TokenQuery = z.object({
  room: z.string().regex(/^[A-Za-z0-9_-]{3,64}$/, "room must be 3–64 chars of A–Z, 0–9, _ or -"),
  identity: z.string().regex(/^[A-Za-z0-9_.:@-]{1,64}$/, "identity must be 1–64 safe characters").optional(),
});

/**
 * GET /streams/token?room&identity
 * Everyone gets subscribe-only. Publishing is granted only when the caller's signed api session wallet
 * is the stream's streamer in the streams table, and only while STREAMS_ENABLED=true.
 */
app.get("/streams/token", async (req, reply) => {
  if (!livekitConfigured()) return notConfigured(reply);
  const q = TokenQuery.safeParse(req.query);
  if (!q.success) return reply.code(400).send({ error: "bad-request", message: q.error.issues[0]?.message ?? "invalid query" });
  const s = session(req);
  let isStreamer = false;
  let streamStatus: string | null = null;
  if (dbReady()) {
    const r = await db().query<{ streamer: string; status: string }>("SELECT streamer, status FROM streams WHERE livekit_room = $1", [q.data.room]);
    if (r.rows[0]) {
      streamStatus = r.rows[0].status;
      isStreamer = !!s && r.rows[0].streamer.toLowerCase() === s.address && streamStatus !== "ENDED";
    } else return reply.code(404).send({ error: "not-found", message: "No such stream." });
  }
  const canPublish = isStreamer && env.streamsEnabled;
  // A verified wallet is its own identity; anonymous viewers get a random one (client hint only used as a prefix).
  const identity = s ? s.address : `viewer-${(q.data.identity ?? "anon").slice(0, 24)}-${randomUUID().slice(0, 8)}`;
  const at = new AccessToken(env.livekitKey, env.livekitSecret, { identity, ttl: env.tokenTtlSec });
  at.addGrant({ room: q.data.room, roomJoin: true, canSubscribe: true, canPublish: canPublish, canPublishData: false });
  return {
    token: await at.toJwt(),
    url: env.livekitUrl,
    room: q.data.room,
    identity,
    canPublish,
    ...(isStreamer && !env.streamsEnabled ? { note: "Going live is disabled until legal sign-off (STREAMS_ENABLED)." } : {}),
  };
});

const CreateBody = z.object({ gangId: z.string().max(64).optional() });
/** POST /streams — a signed-in wallet creates its own stream room (status CREATED; webhooks flip it LIVE/ENDED). */
app.post("/streams", async (req, reply) => {
  if (!livekitConfigured()) return notConfigured(reply);
  if (!env.streamsEnabled) return reply.code(503).send({ error: "disabled", message: "Going live is disabled until legal sign-off." });
  const s = session(req);
  if (!s) return reply.code(401).send({ error: "unauthorized", message: "Sign in with your wallet first." });
  if (!dbReady()) return reply.code(503).send({ error: "db-unavailable", message: "Streams need the database." });
  let body: unknown = {};
  try {
    body = typeof req.body === "string" && req.body ? JSON.parse(req.body) : {};
  } catch {
    return reply.code(400).send({ error: "bad-request", message: "invalid JSON" });
  }
  const b = CreateBody.safeParse(body);
  if (!b.success) return reply.code(400).send({ error: "bad-request", message: "invalid body" });
  const room = `sq-${randomUUID()}`;
  const r = await db().query("INSERT INTO streams (streamer, gang_id, livekit_room) VALUES ($1,$2,$3) RETURNING id, livekit_room, status", [s.address, b.data.gangId ?? null, room]);
  return r.rows[0];
});

/** LiveKit webhooks: signature-verified (Authorization JWT over the body hash), then room lifecycle → streams.status. */
app.post("/streams/webhook", async (req, reply) => {
  if (!livekitConfigured()) return notConfigured(reply);
  const receiver = new WebhookReceiver(env.livekitKey!, env.livekitSecret!);
  let ev;
  try {
    ev = await receiver.receive(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}), req.headers.authorization);
  } catch (err) {
    req.log.warn({ err: (err as Error).message }, "webhook signature rejected");
    return reply.code(401).send({ error: "bad-signature", message: "Webhook signature invalid." });
  }
  const room = ev.room?.name;
  if (room && dbReady()) {
    if (ev.event === "room_started") await db().query("UPDATE streams SET status = 'LIVE', started_at = COALESCE(started_at, now()) WHERE livekit_room = $1", [room]);
    if (ev.event === "room_finished") await db().query("UPDATE streams SET status = 'ENDED', ended_at = now() WHERE livekit_room = $1", [room]);
  }
  req.log.info({ event: ev.event, room }, "livekit webhook");
  return { ok: true };
});

await initDb();
await app.listen({ port: env.port, host: env.host });
logger.info({ livekit: livekitConfigured(), enabled: env.streamsEnabled }, livekitConfigured() ? "streams ready" : "Streams not configured: LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET missing");

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close().catch(() => undefined);
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
