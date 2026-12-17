import Fastify, { type FastifyBaseLogger } from "fastify";
import { closeDb, dbPing, initDb } from "./db";
import { loadDeployments, type Deployments } from "./deployments";
import { env } from "./env";
import { EventIndexer, indexerStatus } from "./events";
import { logger } from "./log";
import { oracleStatus, pollOracleRounds } from "./oracle";

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, disableRequestLogging: true });
let deployments: Deployments | null = null;
let indexer: EventIndexer | null = null;

app.get("/healthz", async () => ({
  ok: true,
  db: await dbPing(),
  mode: deployments ? "events+oracle" : "oracle-only",
  ...(deployments ? {} : { reason: "no deployments; indexing oracle rounds only" }),
  oracle: { lastPollAt: oracleStatus.lastPollAt ? new Date(oracleStatus.lastPollAt).toISOString() : null, lastOk: oracleStatus.lastOk, storedThisProcess: oracleStatus.stored },
  events: deployments ? indexerStatus : null,
  confirmations: env.confirmations,
}));
app.get("/", async () => ({ name: "squawk-indexer", ok: true }));

function maybeStartEvents() {
  if (indexer) return;
  deployments = loadDeployments();
  if (!deployments) return;
  if (!deployments.SquawkCalls && !deployments.SquawkPerps && !deployments.SquawkFeeRouter) {
    logger.warn({ path: deployments.path }, "deployments file has no SquawkCalls/SquawkPerps/SquawkFeeRouter addresses");
    deployments = null;
    return;
  }
  logger.info({ path: deployments.path }, "deployments found");
  indexer = new EventIndexer(deployments);
  void indexer.run();
}

await initDb();
await app.listen({ port: env.port, host: env.host });
maybeStartEvents();
if (!deployments) logger.info("no deployments; indexing oracle rounds only");

void pollOracleRounds();
const oracleTimer = setInterval(() => void pollOracleRounds(), env.oraclePollMs);
const deployTimer = setInterval(maybeStartEvents, env.deploymentsRecheckMs);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  clearInterval(oracleTimer);
  clearInterval(deployTimer);
  indexer?.stop();
  await app.close().catch(() => undefined);
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
