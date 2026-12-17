import { marketById } from "@squawk/config";
import { parseFixed, WAD } from "@squawk/perps-math";
import { db, initDb } from "../src/db";
import { setReservesSource } from "../src/house";
import { CHAIN, post, withTx } from "../src/ledger";
import { setPriceSource, type EngineQuote } from "../src/prices";

export const prices = new Map<string, bigint>();
export const states = new Map<string, EngineQuote["state"]>();
export let reserves = 0n;
export const setReserves = (usdg: string) => {
  reserves = parseFixed(usdg, 6);
  setReservesSource(async () => reserves);
};

export async function setup() {
  const ok = await initDb();
  if (!ok) throw new Error("test database unavailable (TEST_DATABASE_URL)");
  setPriceSource(async (id) => {
    const cfg = marketById(id);
    if (!cfg) return null;
    const p = prices.get(cfg.id) ?? null;
    return {
      id: cfg.id, kind: cfg.kind, launch: cfg.launch, state: cfg.feedId ? (states.get(cfg.id) ?? "OPEN") : "GATED",
      stateReason: null, price: p, depthUsd: BigInt(cfg.depthUsd) * WAD,
    };
  });
}

export async function reset() {
  await db().query(
    "TRUNCATE ledger, balances, deposits, withdrawals, positions, calls, caller_payouts, api_keys, market_state, chain_cursors RESTART IDENTITY",
  );
  await db().query("DELETE FROM gang_members; DELETE FROM gangs WHERE system = false; DELETE FROM users");
  prices.clear();
  states.clear();
  prices.set("BTC-USD", parseFixed("100000", 18));
  prices.set("ETH-USD", parseFixed("4000", 18));
  setReserves("1000000");
}

/** Test-only deposit straight into the ledger (mirrors the watcher's posting). */
export async function fund(address: string, usdg: string) {
  const amt = parseFixed(usdg, 6);
  await withTx(async (c) => {
    await c.query("INSERT INTO users (address) VALUES ($1) ON CONFLICT DO NOTHING", [address]);
    await post(c, "deposit", `test:${address}`, [{ account: CHAIN, delta: -amt }, { account: address, bucket: "available", delta: amt }]);
  });
}

export async function makeGang(owner: string | null, visibility: "PUBLIC" | "INVITE" = "PUBLIC"): Promise<string> {
  const r = await db().query<{ id: string }>(
    "INSERT INTO gangs (name, slug, owner, visibility) VALUES ($1, $1, $2, $3) RETURNING id",
    [`g${Math.random().toString(36).slice(2, 10)}`, owner, visibility],
  );
  return r.rows[0].id;
}

export const A = "0x1111111111111111111111111111111111111111";
export const B = "0x2222222222222222222222222222222222222222";
export const C = "0x3333333333333333333333333333333333333333";
export const actor = (address: string) => ({ address, key: null });
