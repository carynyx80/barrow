import Fastify, { type FastifyBaseLogger } from "fastify";
import { makeWallet } from "./chain";
import { loadDeployments } from "./deployments";
import { env, keeperKeyPresentButInvalid } from "./env";
import { Keeper, status } from "./keeper";
import { logger } from "./log";

let mode: "idle" | "active" = "idle";
let reason: string | null = null;
let keeper: Keeper | null = null;

function tryStart() {
  if (keeper) return;
  const d = loadDeployments();
  const reasons: string[] = [];
  if (!d) reasons.push("no deployments (packages/config/deployments/4663.json not found): Squawk contracts are not deployed");
  else if (!d.SequencerHeartbeat && !d.SquawkPerps) reasons.push("deployments file has no SequencerHeartbeat or SquawkPerps address");
  if (keeperKeyPresentButInvalid()) reasons.push("KEEPER_PRIVATE_KEY is set but is not a 32-byte hex key");
  else if (!makeWallet()) reasons.push("KEEPER_PRIVATE_KEY not set");
  if (reasons.length) {
    if (reason !== reasons.join("; ")) logger.info({ reason: reasons.join("; ") }, "keeper idle");
    reason = reasons.join("; ");
    mode = "idle";
    return;
  }
  keeper = new Keeper(d!, makeWallet()!);
  keeper.start();
  mode = "active";
  reason = null;
  logger.info({ keeper: status.keeper, deployments: d!.path }, "keeper active");
}

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, disableRequestLogging: true });
app.get("/healthz", async () =>
  mode === "idle"
    ? { ok: true, mode, reason }
    : { ok: true, mode, keeper: status.keeper, balanceEth: status.balanceEth, lowBalance: status.lowBalance, jobs: status.jobs, liquidationsSent: status.liquidationsSent, marketStateHints: status.hints },
);
app.get("/", async () => ({ name: "squawk-keeper", ok: true }));

await app.listen({ port: env.port, host: env.host });
tryStart();
const recheck = setInterval(tryStart, 300_000);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  clearInterval(recheck);
  await keeper?.stop();
  await app.close().catch(() => undefined);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
