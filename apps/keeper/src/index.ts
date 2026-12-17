import Fastify, { type FastifyBaseLogger } from "fastify";
import { env } from "./env";
import { logger } from "./log";

const mode = "idle" as const;
const reason =
  "Squawk now runs an off-chain custodial engine. Funding accrual, liquidations (every 15 s at index), deposit crediting and escrow releases run inside the api. " +
  "This service holds no key and sends no transactions; it stays up only so existing deploys keep a healthy endpoint.";

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, disableRequestLogging: true });
app.get("/healthz", async () => ({ ok: true, mode, reason, engine: "api" }));
app.get("/", async () => ({ name: "squawk-keeper", ok: true }));

await app.listen({ port: env.port, host: env.host });
logger.info({ reason }, "keeper idle");

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close().catch(() => undefined);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
