/**
 * Double-entry ledger in Postgres. Every balance change is a `ledger` row and a matching `balances` update,
 * written inside one DB transaction. Balance rows are locked by the UPDATE itself, in sorted key order, so
 * concurrent postings serialise per account without deadlocks. User and escrow buckets can never go negative.
 */
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { formatFixed, parseFixed } from "@squawk/perps-math";
import { db } from "./db";
import { ApiError } from "./gangs";

export const HOUSE = "@house";
export const CHAIN = "@chain";
export const ESCROW = "@escrow";
export type Bucket = "available" | "held";

export interface Entry {
  account: string;
  bucket?: Bucket;
  delta: bigint;
}

/** micro-USDG → "12.345678" (trailing zeros trimmed). */
export const fmt = (micro: bigint | string | null | undefined): string => formatFixed(BigInt(micro ?? 0), 6);
/** "12.5" or 12.5 → micro-USDG. Rejects more than 6 decimals silently by truncation; rejects junk. */
export function toMicro(v: string | number): bigint {
  const s = typeof v === "number" ? (Number.isFinite(v) ? v.toFixed(6) : "x") : v;
  try {
    return parseFixed(s, 6);
  } catch {
    throw new ApiError(400, "bad-amount", "Amount must be a decimal number.");
  }
}

const mayGoNegative = (account: string) => account === HOUSE || account === CHAIN;

export class InsufficientFunds extends ApiError {
  constructor(message = "Insufficient balance.") {
    super(400, "insufficient-balance", message);
  }
}

export type Tx = pg.PoolClient;

/** Run fn in a transaction (READ COMMITTED + explicit row locks). */
export async function withTx<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (err) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }
}

/** Serialise house-risk changes (opens, closes, liquidations, payouts). Take this lock FIRST in the transaction. */
export async function lockHouse(c: Tx) {
  await c.query("SELECT id FROM house_lock WHERE id = 1 FOR UPDATE");
}

/**
 * Post a balanced set of entries (Σ delta must be 0). Returns the tx id.
 * Entries for the same (account, bucket) are merged; zero deltas are skipped.
 */
export async function post(c: Tx, kind: string, ref: string | null, entries: Entry[]): Promise<string> {
  const merged = new Map<string, bigint>();
  let sum = 0n;
  for (const e of entries) {
    const k = `${e.account}\u0000${e.bucket ?? "available"}`;
    merged.set(k, (merged.get(k) ?? 0n) + e.delta);
    sum += e.delta;
  }
  if (sum !== 0n) throw new Error(`ledger: unbalanced posting ${kind} (Σ=${sum})`);
  const txId = randomUUID();
  const keys = [...merged.keys()].sort();
  for (const k of keys) {
    const delta = merged.get(k)!;
    if (delta === 0n) continue;
    const [account, bucket] = k.split("\u0000");
    const r = await c.query<{ amount: string }>(
      `INSERT INTO balances (account, bucket, amount) VALUES ($1, $2, $3)
       ON CONFLICT (account, bucket) DO UPDATE SET amount = balances.amount + EXCLUDED.amount
       RETURNING amount`,
      [account, bucket, delta.toString()],
    );
    if (!mayGoNegative(account) && BigInt(r.rows[0].amount) < 0n) {
      throw new InsufficientFunds(bucket === "held" ? "Held balance would go negative." : "Insufficient balance.");
    }
    await c.query("INSERT INTO ledger (tx_id, account, bucket, delta, kind, ref) VALUES ($1, $2, $3, $4, $5, $6)", [
      txId, account, bucket, delta.toString(), kind, ref,
    ]);
  }
  return txId;
}

export async function balanceOf(account: string, c?: Tx): Promise<{ available: bigint; held: bigint }> {
  const r = await (c ?? db()).query<{ bucket: string; amount: string }>("SELECT bucket, amount FROM balances WHERE account = $1", [account]);
  let available = 0n;
  let held = 0n;
  for (const row of r.rows) {
    if (row.bucket === "available") available = BigInt(row.amount);
    else if (row.bucket === "held") held = BigInt(row.amount);
  }
  return { available, held };
}

/** Reconciliation: Σ ledger per (account,bucket) must equal balances, and the whole ledger must sum to 0. */
export async function reconcile(): Promise<{ ok: boolean; ledgerTotal: string; mismatches: { account: string; bucket: string; ledger: string; balance: string }[] }> {
  const total = await db().query<{ s: string | null }>("SELECT COALESCE(sum(delta), 0)::text AS s FROM ledger");
  const mm = await db().query<{ account: string; bucket: string; l: string; b: string }>(
    `SELECT COALESCE(l.account, b.account) AS account, COALESCE(l.bucket, b.bucket) AS bucket,
            COALESCE(l.s, 0)::text AS l, COALESCE(b.amount, 0)::text AS b
       FROM (SELECT account, bucket, sum(delta) AS s FROM ledger GROUP BY account, bucket) l
       FULL OUTER JOIN balances b ON b.account = l.account AND b.bucket = l.bucket
      WHERE COALESCE(l.s, 0) <> COALESCE(b.amount, 0)
      LIMIT 50`,
  );
  const ledgerTotal = total.rows[0].s ?? "0";
  return {
    ok: ledgerTotal === "0" && mm.rows.length === 0,
    ledgerTotal,
    mismatches: mm.rows.map((r) => ({ account: r.account, bucket: r.bucket, ledger: r.l, balance: r.b })),
  };
}

/** Σ of user (non-system) balances + escrow: what the house owes depositors before unrealised PnL. */
export async function userLiabilities(c?: Tx): Promise<bigint> {
  const r = await (c ?? db()).query<{ s: string }>(
    "SELECT COALESCE(sum(amount), 0)::text AS s FROM balances WHERE account NOT IN ('@house', '@chain')",
  );
  return BigInt(r.rows[0].s);
}
