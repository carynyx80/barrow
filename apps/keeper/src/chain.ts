import { createPublicClient, createWalletClient, defineChain, fallback, http, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { robinhoodChain } from "@squawk/config";
import { env, keeperKey } from "./env";

export const chain = defineChain({
  id: robinhoodChain.id,
  name: robinhoodChain.name,
  nativeCurrency: robinhoodChain.nativeCurrency,
  rpcUrls: { default: { http: [env.rpcPrimary] } },
  contracts: { multicall3: { address: robinhoodChain.multicall3 as Address } },
});
const t = { retryCount: 3, retryDelay: 500, timeout: 15_000 } as const;
const transports = [http(env.rpcPrimary, t)];
if (env.rpcSecondary) transports.push(http(env.rpcSecondary, t));
const transport = transports.length > 1 ? fallback(transports, { rank: false, retryCount: 2 }) : transports[0];

export const publicClient = createPublicClient({ chain, transport, batch: { multicall: { wait: 16 } } });

/** Wallet client for the keeper key. The key itself never leaves this closure. */
export function makeWallet() {
  const key = keeperKey();
  if (!key) return null;
  const account = privateKeyToAccount(key);
  return createWalletClient({ chain, transport, account });
}
export type Wallet = NonNullable<ReturnType<typeof makeWallet>>;
