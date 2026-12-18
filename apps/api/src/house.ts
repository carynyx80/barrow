/** House reserves: the live USDG balance of the company wallet plus the payout wallet (cached ~15 s) and the solvency figures built on it. */
import { getAddress, parseAbi, type Address } from "viem";
import { tokens } from "@squawk/config";
import { client, getBlockNumber } from "./chain";
import { db } from "./db";
import { env } from "./env";
import { toMicro, userLiabilities, type Tx } from "./ledger";
import { logger } from "./log";
import { payoutAddress } from "./payout-wallet";

export const USDG = tokens.find((t) => t.symbol === "USDG")!;
export const USDG_ADDRESS = USDG.address.toLowerCase() as Address;
const balanceAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** Max share of free reserves that open positions' reserved profit may use (spec maxUtilisation). */
export const MAX_UTILISATION_BPS = 8_000n;

interface Cached { value: bigint; block: number | null; at: number; source: "chain" | "override" }
let cache: Cached | null = null;
let inflight: Promise<Cached> | null = null;

/** Test hook: replace the reserves source. */
let reservesOverride: (() => Promise<bigint>) | null = null;
export function setReservesSource(fn: (() => Promise<bigint>) | null) {
  reservesOverride = fn;
  cache = null;
}

async function readReserves(): Promise<Cached> {
  if (reservesOverride) return { value: await reservesOverride(), block: null, at: Date.now(), source: "override" };
  if (env.houseReservesOverrideUsdg !== undefined) {
    return { value: toMicro(env.houseReservesOverrideUsdg), block: null, at: Date.now(), source: "override" };
  }
  const payout = payoutAddress();
  const [value, hot, block] = await Promise.all([
    client.readContract({ address: getAddress(USDG_ADDRESS), abi: balanceAbi, functionName: "balanceOf", args: [getAddress(env.companyWallet)] }),
    payout ? client.readContract({ address: getAddress(USDG_ADDRESS), abi: balanceAbi, functionName: "balanceOf", args: [getAddress(payout)] }) : Promise.resolve(0n),
    getBlockNumber(),
  ]);
  return { value: value + hot, block, at: Date.now(), source: "chain" };
}

/** Live company-wallet USDG balance (micro), cached 15 s. Throws if never read successfully. */
export async function companyReserves(force = false): Promise<Cached> {
  if (!force && cache && Date.now() - cache.at < 15_000) return cache;
  if (!inflight) {
    inflight = readReserves()
      .then((c) => (cache = c))
      .finally(() => {
        inflight = null;
      });
  }
  try {
    return await inflight;
  } catch (err) {
    logger.warn({ err: (err as Error).message?.slice(0, 200) }, "company reserves read failed");
    if (cache && Date.now() - cache.at < 120_000) return cache;
    throw err;
  }
}

/** Σ positive unrealised PnL (capped at reserved profit), refreshed by the engine tick. */
let positivePnlCache = 0n;
export const setPositivePnl = (v: bigint) => {
  positivePnlCache = v;
};
export const positivePnl = () => positivePnlCache;

export async function reservedProfitTotal(c?: Tx): Promise<bigint> {
  const r = await (c ?? db()).query<{ s: string }>("SELECT COALESCE(sum(reserved_profit), 0)::text AS s FROM positions WHERE status = 'open'");
  return BigInt(r.rows[0].s);
}

export interface HouseFigures {
  reserves: bigint;
  liabilities: bigint;
  freeReserves: bigint;
  reservedProfit: bigint;
  block: number | null;
  checkedAt: number;
  source: "chain" | "override";
}

export async function houseFigures(c?: Tx): Promise<HouseFigures> {
  const [res, users, reserved] = await Promise.all([companyReserves(), userLiabilities(c), reservedProfitTotal(c)]);
  const liabilities = users + positivePnl();
  return {
    reserves: res.value,
    liabilities,
    freeReserves: res.value - liabilities,
    reservedProfit: reserved,
    block: res.block,
    checkedAt: Math.floor(res.at / 1000),
    source: res.source,
  };
}
