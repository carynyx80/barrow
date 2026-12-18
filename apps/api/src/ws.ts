import type { FastifyInstance } from "fastify";
import { readSession, sessionFromTicket } from "./auth";
import { dbReady } from "./db";
import { ApiError, findGang, postMessage } from "./gangs";
import { hub, send } from "./hub";
import { logger } from "./log";
import { listMarkets } from "./markets";
import { TokenBucket } from "./ratelimit";

const frameLimiter = new TokenBucket(10, 30);
const MAX_ROOMS_PER_SOCKET = 20;

export function registerWs(app: FastifyInstance) {
  app.get("/ws", { websocket: true }, (socket, req) => {
    const ticket = (req.query as { ticket?: string } | undefined)?.ticket;
    const session = readSession(req) ?? sessionFromTicket(app, ticket);
    const c = hub.add(socket, session?.address ?? null);
    send(c, { t: "hello", address: c.address });
    if (lastPrices) send(c, lastPrices);

    socket.on("pong", () => {
      c.alive = true;
    });

    // Frames from one socket are handled strictly in order.
    let chain: Promise<unknown> = Promise.resolve();
    socket.on("message", (raw: Buffer, isBinary: boolean) => {
      chain = chain.then(() => handle(raw, isBinary)).catch(() => undefined);
    });

    const handle = async (raw: Buffer, isBinary: boolean) => {
      if (isBinary || raw.length > 4096) return send(c, { t: "error", code: "bad-frame", message: "Frames must be JSON text under 4 KB." });
      if (!frameLimiter.take(`ws:${c.id}`)) return send(c, { t: "error", code: "rate-limited", message: "Too many frames." });
      let m: { t?: unknown; gangId?: unknown; body?: unknown };
      try {
        m = JSON.parse(raw.toString("utf8"));
      } catch {
        return send(c, { t: "error", code: "bad-json", message: "Invalid JSON." });
      }
      const gangId = typeof m.gangId === "string" ? m.gangId.slice(0, 64) : null;
      try {
        switch (m.t) {
          case "ping":
            return send(c, { t: "pong", at: Date.now() });
          case "join": {
            if (!gangId) return send(c, { t: "error", code: "bad-request", message: "gangId required." });
            if (c.gangs.size >= MAX_ROOMS_PER_SOCKET) return send(c, { t: "error", code: "too-many-rooms", message: "Leave a room first." });
            let id = gangId;
            if (gangId === "floor") {
              hub.join(c, "floor"); // public call feed across all PUBLIC gangs
              return;
            }
            if (dbReady()) {
              const g = await findGang(gangId);
              if (!g) return send(c, { t: "error", code: "not-found", message: "Gang not found." });
              id = g.id;
            }
            hub.join(c, id);
            return;
          }
          case "leave":
            if (gangId) hub.leave(c, gangId);
            return;
          case "msg": {
            if (!c.address) return send(c, { t: "error", code: "unauthorized", message: "Sign in with your wallet to post." });
            if (!gangId) return send(c, { t: "error", code: "bad-request", message: "gangId required." });
            await postMessage(gangId, c.address, m.body);
            return;
          }
          default:
            return send(c, { t: "error", code: "unknown-type", message: "Unknown message type." });
        }
      } catch (err) {
        if (err instanceof ApiError) return send(c, { t: "error", code: err.code, message: err.message });
        if ((err as Error).name === "DbUnavailableError" || (err as Error).message?.includes("Database not configured")) {
          return send(c, { t: "error", code: "db-unavailable", message: "Chat storage is offline." });
        }
        logger.error({ err: (err as Error).message }, "ws handler error");
        return send(c, { t: "error", code: "internal", message: "Something went wrong." });
      }
    };

    socket.on("close", () => hub.remove(c));
    socket.on("error", () => hub.remove(c));
  });
}

let lastPrices: { t: "prices"; markets: { id: string; index: string | null; updatedAt: number | null; state: string }[] } | null = null;
let priceTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

export async function broadcastPrices() {
  try {
    const { markets } = await listMarkets();
    lastPrices = { t: "prices", markets: markets.map((m) => ({ id: m.id, index: m.index, updatedAt: m.updatedAt, state: m.state })) };
    hub.toAll(lastPrices);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "price broadcast failed");
  }
}

export function startWsTimers() {
  void broadcastPrices();
  priceTimer = setInterval(() => void broadcastPrices(), 15_000);
  heartbeatTimer = setInterval(() => {
    for (const c of hub.all()) {
      if (!c.alive) {
        try {
          c.socket.terminate();
        } catch {
          /* ignore */
        }
        hub.remove(c);
        continue;
      }
      c.alive = false;
      try {
        c.socket.ping();
      } catch {
        /* ignore */
      }
    }
  }, 30_000);
}

export function stopWsTimers() {
  if (priceTimer) clearInterval(priceTimer);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  for (const c of hub.all()) {
    try {
      c.socket.close(1001, "server shutting down");
    } catch {
      /* ignore */
    }
  }
}
