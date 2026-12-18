/**
 * Withdrawals: users queue; small ones are paid automatically from the server's payout wallet (payouts.ts), the rest by
 * the company wallet owner from /admin. "Paid" is only accepted after reading the receipt and finding a USDG Transfer
 * from the company or payout wallet to the withdrawal's address for exactly the amount; each tx hash settles one withdrawal.
 */
import type { Hex, Log, TransactionReceipt } from "viem";
import { db } from "./db";
import { env } from "./env";
import { ApiError } from "./gangs";
import { USDG_ADDRESS } from "./house";
import { hub } from "./hub";
import { balanceOf, CHAIN, fmt, post, toMicro, withTx } from "./ledger";
import { receiptSource, usdgTransfers } from "./deposits";
import { payoutAddress } from "./payout-wallet";
import type { Tx } from "./ledger";

export const MIN_WITHDRAWAL = 1_000_000n;

export interface WithdrawalRow {
  id: string; owner: string; to_address: string; amount: string; status: "queued" | "sending" | "paid" | "rejected"; tx_hash: string | null;
  reason: string | null; created_at: Date; paid_at: Date | null; auto?: boolean; auto_note?: string | null; signed_tx?: string | null; sent_at?: Date | null;
}
export const viewWithdrawal = (w: WithdrawalRow) => ({
  id: String(w.id), amount: fmt(BigInt(w.amount)), to: w.to_address, status: w.status, txHash: w.tx_hash,
  createdAt: w.created_at.toISOString(), paidAt: w.paid_at?.toISOString() ?? null, ...(w.reason ? { reason: w.reason } : {}),
  auto: !!w.auto, ...(w.auto_note ? { autoNote: w.auto_note } : {}),
});

export type VerifyResult = { ok: true; logIndex: number } | { ok: false; reason: string };

/** Pure check: does this receipt carry a USDG Transfer companyWallet → to of exactly amount? */
export function matchWithdrawalTransfer(
  receipt: Pick<TransactionReceipt, "status" | "logs"> | null,
  want: { to: string; amount: bigint; companyWallet?: string; token?: string },
): VerifyResult {
  if (!receipt) return { ok: false, reason: "Transaction not found on Robinhood Chain." };
  if (receipt.status !== "success") return { ok: false, reason: "Transaction reverted." };
  const token = (want.token ?? USDG_ADDRESS).toLowerCase();
  const senders = new Set([(want.companyWallet ?? env.companyWallet).toLowerCase()]);
  const hot = payoutAddress();
  if (hot) senders.add(hot);
  const logs = receipt.logs.filter((l) => l.address.toLowerCase() === token) as Log[];
  const transfers = usdgTransfers(logs.map((l) => ({ ...l, address: USDG_ADDRESS })) as Log[]);
  const hit = transfers.find((t) => senders.has(t.from.toLowerCase()) && t.to.toLowerCase() === want.to.toLowerCase() && t.value === want.amount);
  if (hit) return { ok: true, logIndex: hit.logIndex };
  if (transfers.length === 0) return { ok: false, reason: "No USDG transfer in this transaction." };
  return { ok: false, reason: "No USDG transfer from the company or payout wallet to this address for exactly this amount." };
}

function pushBalance(owner: string, bal: { available: bigint; held: bigint }) {
  hub.toAddress(owner, { t: "balance", balance: fmt(bal.available), held: fmt(bal.held) });
}

export async function queueWithdrawal(owner: string, amountIn: string | number) {
  const amount = toMicro(amountIn);
  if (amount < MIN_WITHDRAWAL) throw new ApiError(400, "bad-amount", "Minimum withdrawal is 1 USDG.");
  const r = await withTx(async (c) => {
    const w = await c.query<WithdrawalRow>("INSERT INTO withdrawals (owner, to_address, amount) VALUES ($1, $1, $2) RETURNING *", [owner, amount.toString()]);
    await post(c, "withdrawal-queued", `withdrawal:${w.rows[0].id}`, [
      { account: owner, bucket: "available", delta: -amount },
      { account: owner, bucket: "held", delta: amount },
    ]);
    return { w: w.rows[0], bal: await balanceOf(owner, c) };
  });
  pushBalance(owner, r.bal);
  return viewWithdrawal(r.w);
}

async function releaseQueued(id: string, by: { owner?: string }, status: "cancelled" | "rejected", reason: string | null) {
  if (!/^\d{1,18}$/.test(id)) throw new ApiError(404, "not-found", "Unknown withdrawal.");
  const r = await withTx(async (c) => {
    const q = await c.query<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE", [id]);
    const w = q.rows[0];
    if (!w || (by.owner && w.owner !== by.owner)) throw new ApiError(404, "not-found", "Unknown withdrawal.");
    if (w.status !== "queued") throw new ApiError(409, "not-queued", `Withdrawal is already ${w.status}.`);
    const amount = BigInt(w.amount);
    await post(c, `withdrawal-${status}`, `withdrawal:${w.id}`, [
      { account: w.owner, bucket: "held", delta: -amount },
      { account: w.owner, bucket: "available", delta: amount },
    ]);
    const u = await c.query<WithdrawalRow>(
      "UPDATE withdrawals SET status = $2, reason = $3, updated_at = now() WHERE id = $1 RETURNING *",
      [w.id, "rejected", reason ?? (status === "cancelled" ? "Cancelled by owner" : null)],
    );
    return { w: u.rows[0], bal: await balanceOf(w.owner, c) };
  });
  pushBalance(r.w.owner, r.bal);
  return viewWithdrawal(r.w);
}

/** Before the company wallet pays a withdrawal by hand: take it out of the automatic queue so both cannot pay it. */
export async function holdForManual(id: string) {
  if (!/^\d{1,18}$/.test(id)) throw new ApiError(404, "not-found", "Unknown withdrawal.");
  const u = await db().query<WithdrawalRow>(
    "UPDATE withdrawals SET auto_blocked = true, auto_note = COALESCE(auto_note, 'Held for manual payment.'), updated_at = now() WHERE id = $1 AND status = 'queued' RETURNING *",
    [id],
  );
  if (!u.rows[0]) {
    const q = await db().query<WithdrawalRow>("SELECT status FROM withdrawals WHERE id = $1", [id]);
    if (!q.rows[0]) throw new ApiError(404, "not-found", "Unknown withdrawal.");
    throw new ApiError(409, "not-queued", `Withdrawal is already ${q.rows[0].status}${q.rows[0].status === "sending" ? " (automatic payout in flight)" : ""}.`);
  }
  return viewWithdrawal(u.rows[0]);
}

/** Owner cancels while queued: the row is kept as rejected with reason "Cancelled by owner". */
export const cancelWithdrawal = (owner: string, id: string) => releaseQueued(id, { owner }, "cancelled", null);
export const rejectWithdrawal = (id: string, reason: string) => releaseQueued(id, {}, "rejected", reason.slice(0, 200));

export async function markPaid(id: string, txHash: string) {
  if (!/^\d{1,18}$/.test(id)) throw new ApiError(404, "not-found", "Unknown withdrawal.");
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new ApiError(400, "bad-tx", "txHash must be a 0x-prefixed 32-byte hash.");
  const hash = txHash.toLowerCase();
  const pre = await db().query<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = $1", [id]);
  const w0 = pre.rows[0];
  if (!w0) throw new ApiError(404, "not-found", "Unknown withdrawal.");
  if (w0.status !== "queued") throw new ApiError(409, "not-queued", `Withdrawal is already ${w0.status}.`);
  const used = await db().query("SELECT 1 FROM withdrawals WHERE tx_hash = $1", [hash]);
  if (used.rowCount) throw new ApiError(409, "tx-used", "That transaction already settled another withdrawal.");
  const receipt = await receiptSource(hash as Hex).catch(() => null);
  const v = matchWithdrawalTransfer(receipt, { to: w0.to_address, amount: BigInt(w0.amount) });
  if (!v.ok) throw new ApiError(400, "not-verified", v.reason);
  const r = await withTx(async (c) => {
    const q = await c.query<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE", [id]);
    const w = q.rows[0];
    if (w.status !== "queued") throw new ApiError(409, "not-queued", `Withdrawal is already ${w.status}.`);
    return settle(c, w, hash);
  });
  pushBalance(r.w.owner, r.bal);
  return viewWithdrawal(r.w);
}

/** Mark a locked withdrawal paid by `hash` and release its held balance to the chain mirror. */
async function settle(c: Tx, w: WithdrawalRow, hash: string) {
  const amount = BigInt(w.amount);
  let u;
  try {
    u = await c.query<WithdrawalRow>(
      "UPDATE withdrawals SET status = 'paid', tx_hash = $2, paid_at = now(), updated_at = now(), signed_tx = NULL WHERE id = $1 RETURNING *",
      [w.id, hash],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new ApiError(409, "tx-used", "That transaction already settled another withdrawal.");
    throw err;
  }
  await post(c, "withdrawal-paid", `withdrawal:${w.id}:${hash}`, [
    { account: w.owner, bucket: "held", delta: -amount },
    { account: CHAIN, delta: amount },
  ]);
  return { w: u.rows[0], bal: await balanceOf(w.owner, c) };
}

/** Settle an automatic payout whose receipt has been verified. No-op if the row is no longer 'sending' with this hash. */
export async function settleSent(id: string, hash: string) {
  const r = await withTx(async (c) => {
    const q = await c.query<WithdrawalRow>("SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE", [id]);
    const w = q.rows[0];
    if (!w || w.status !== "sending" || w.tx_hash !== hash) return null;
    return settle(c, w, hash);
  });
  if (r) pushBalance(r.w.owner, r.bal);
  return r ? viewWithdrawal(r.w) : null;
}

export async function listWithdrawals(filter: { owner?: string; status?: string }) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filter.owner) where.push(`owner = $${args.push(filter.owner)}`);
  if (filter.status) where.push(`status = $${args.push(filter.status)}`);
  const r = await db().query<WithdrawalRow>(`SELECT * FROM withdrawals ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT 200`, args);
  return r.rows;
}
