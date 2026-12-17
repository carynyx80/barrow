import Fastify, { type FastifyBaseLogger } from "fastify";
import { closeDb, dbPing, initDb } from "./db";
import { env } from "./env";
import { logger } from "./log";
import { oracleStatus, pollOracleRounds } from "./oracle";

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, disableRequestLogging: true });

app.get("/healthz", async () => ({
  ok: true,
  db: await dbPing(),
  mode: "oracle-only",
  reason: "Squawk runs an off-chain custodial engine; calls, fills, deposits and the leaderboard are computed by the api from its ledger. This service only stores Chainlink oracle rounds.",
  oracle: { lastPollAt: oracleStatus.lastPollAt ? new Date(oracleStatus.lastPollAt).toISOString() : null, lastOk: oracleStatus.lastOk, storedThisProcess: oracleStatus.stored },
  events: null,
}));
app.get("/", async () => ({ name: "squawk-indexer", ok: true }));

await initDb();
await app.listen({ port: env.port, host: env.host });
logger.info("off-chain engine: indexing oracle rounds only");

void pollOracleRounds();
const oracleTimer = setInterval(() => void pollOracleRounds(), env.oraclePollMs);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  clearInterval(oracleTimer);
  await app.close().catch(() => undefined);
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
