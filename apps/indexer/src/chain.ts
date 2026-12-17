import { createPublicClient, defineChain, fallback, http, parseAbi, type Address } from "viem";
import { robinhoodChain } from "@squawk/config";
import { env } from "./env";
import { logger } from "./log";

const chain = defineChain({
  id: robinhoodChain.id,
  name: robinhoodChain.name,
  nativeCurrency: robinhoodChain.nativeCurrency,
  rpcUrls: { default: { http: [env.rpcPrimary] } },
  contracts: { multicall3: { address: robinhoodChain.multicall3 as Address } },
});
const t = { retryCount: 3, retryDelay: 500, timeout: 15_000 } as const;
const transports = [http(env.rpcPrimary, t)];
if (env.rpcSecondary) transports.push(http(env.rpcSecondary, t));

/** Primary RPC with automatic failover to RPC_URL_SECONDARY. */
export const client = createPublicClient({
  chain,
  transport: transports.length > 1 ? fallback(transports, { rank: false, retryCount: 2 }) : transports[0],
  batch: { multicall: { wait: 16 } },
});

export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const delay = Math.min(15_000, 500 * 2 ** i) + Math.floor(Math.random() * 300);
      logger.warn({ label, attempt: i + 1, err: (err as Error)?.message?.slice(0, 200) }, "rpc call failed, backing off");
      await sleep(delay);
    }
  }
  throw last;
}
