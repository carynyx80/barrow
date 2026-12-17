import { createPublicClient, defineChain, fallback, http, parseAbi, type Address, type PublicClient } from "viem";
import { robinhoodChain } from "@squawk/config";

export interface ChainOptions {
  rpcPrimary?: string;
  rpcSecondary?: string;
}

export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
]);
export const stockTokenAbi = parseAbi(["function oraclePaused() view returns (bool)"]);

export function makeClient(opts: ChainOptions = {}): PublicClient {
  const primary = opts.rpcPrimary || robinhoodChain.rpcPrimary;
  const chain = defineChain({
    id: robinhoodChain.id,
    name: robinhoodChain.name,
    nativeCurrency: robinhoodChain.nativeCurrency,
    rpcUrls: { default: { http: [primary] } },
    blockExplorers: { default: { name: "Blockscout", url: robinhoodChain.explorer } },
    contracts: { multicall3: { address: robinhoodChain.multicall3 as Address } },
  });
  const t = { retryCount: 3, retryDelay: 400, timeout: 12_000 } as const;
  const transports = [http(primary, t)];
  if (opts.rpcSecondary) transports.push(http(opts.rpcSecondary, t));
  return createPublicClient({
    chain,
    transport: transports.length > 1 ? fallback(transports, { rank: false, retryCount: 2 }) : transports[0],
    batch: { multicall: { wait: 16 } },
  }) as PublicClient;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      await sleep(Math.min(4_000, 300 * 2 ** i) + Math.floor(Math.random() * 150));
    }
  }
  throw last;
}
