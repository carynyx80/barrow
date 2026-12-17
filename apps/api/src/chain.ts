import { createPublicClient, defineChain, fallback, http, parseAbi, type Address } from "viem";
import { robinhoodChain } from "@squawk/config";
import { env } from "./env";
import { logger } from "./log";

export const rhChain = defineChain({
  id: robinhoodChain.id,
  name: robinhoodChain.name,
  nativeCurrency: robinhoodChain.nativeCurrency,
  rpcUrls: { default: { http: [env.rpcPrimary] } },
  blockExplorers: { default: { name: "Blockscout", url: robinhoodChain.explorer } },
  contracts: { multicall3: { address: robinhoodChain.multicall3 as Address } },
});

const transportOpts = { retryCount: 3, retryDelay: 400, timeout: 12_000 } as const;
const transports = [http(env.rpcPrimary, transportOpts)];
if (env.rpcSecondary) transports.push(http(env.rpcSecondary, transportOpts));

export const client = createPublicClient({
  chain: rhChain,
  transport: transports.length > 1 ? fallback(transports, { rank: false, retryCount: 2 }) : transports[0],
  batch: { multicall: { wait: 16, batchSize: 4096 } },
});

export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 _roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
]);

export const erc20Abi = parseAbi([
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function symbol() view returns (string)",
]);

export const stockTokenAbi = parseAbi(["function oraclePaused() view returns (bool)"]);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry with exponential backoff + jitter (the public RPC occasionally drops TLS). */
export async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const delay = Math.min(8_000, 300 * 2 ** i) + Math.floor(Math.random() * 200);
      logger.warn({ label, attempt: i + 1, err: (err as Error)?.message?.slice(0, 200) }, "rpc call failed, retrying");
      await sleep(delay);
    }
  }
  throw lastErr;
}

let lastBlock: { number: number; at: number } | null = null;

export async function getBlockNumber(): Promise<number | null> {
  if (lastBlock && Date.now() - lastBlock.at < 5_000) return lastBlock.number;
  try {
    const n = await withRetry("blockNumber", () => client.getBlockNumber({ cacheTime: 4_000 }), 3);
    lastBlock = { number: Number(n), at: Date.now() };
    return lastBlock.number;
  } catch {
    return null;
  }
}

export async function getChainId(): Promise<number | null> {
  try {
    return await withRetry("chainId", () => client.getChainId(), 3);
  } catch {
    return null;
  }
}

/** Code size in bytes, null on failure. */
export async function codeSize(address: Address): Promise<number | null> {
  try {
    const code = await withRetry(`code:${address}`, () => client.getCode({ address }), 3);
    if (!code || code === "0x") return 0;
    return (code.length - 2) / 2;
  } catch {
    return null;
  }
}

/** Run async tasks with bounded concurrency. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
