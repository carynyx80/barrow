/**
 * Deposit watcher: polls USDG Transfer(from, to = company wallet) logs in chunks from a stored cursor and credits
 * `from` after DEPOSIT_CONFIRMATIONS. Idempotent on (txHash, logIndex). Only the USDG contract's logs are read,
 * so other tokens (or deny-listed look-alikes) are never credited.
 */
import { getAddress, parseAbiItem, parseEventLogs, type Hex, type Log } from "viem";
import { isDenied } from "@squawk/config";
import { client, getBlockNumber } from "./chain";
import { db } from "./db";
import { env } from "./env";
import { USDG_ADDRESS } from "./house";
import { hub } from "./hub";
import { balanceOf, CHAIN, fmt, HOUSE, post, withTx } from "./ledger";
import { logger } from "./log";
import { payoutAddress } from "./payout-wallet";

export const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const CURSOR = "usdg-deposits";
const CHUNK = 50_000n;

export interface DepositRow {
  id: string; tx_hash: string; log_index: number; block_number: string; from_address: string; amount: string;
  status: "pending" | "credited"; created_at: Date; credited_at: Date | null;
}

export const viewDeposit = (d: DepositRow, head: number | null) => ({
  id: String(d.id), txHash: d.tx_hash, amount: fmt(BigInt(d.amount)), status: d.status,
  confirmations: head === null ? null : Math.max(0, head - Number(d.block_number) + 1),
  createdAt: d.created_at.toISOString(),
});

interface TransferLog { txHash: string; logIndex: number; blockNumber: bigint; from: string; to: string; value: bigint }

/** Record a transfer seen on chain (pending). Returns true if new. */
async function record(t: TransferLog): Promise<boolean> {
  const from = t.from.toLowerCase();
  if (t.to.toLowerCase() !== env.companyWallet || from === env.companyWallet || from === payoutAddress() || t.value <= 0n) return false;
  if (isDenied(from)) {
    logger.warn({ from, tx: t.txHash }, "deposit from deny-listed address ignored");
    return false;
  }
  const r = await db().query(
    `INSERT INTO deposits (tx_hash, log_index, block_number, from_address, amount) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tx_hash, log_index) DO NOTHING`,
    [t.txHash.toLowerCase(), t.logIndex, t.blockNumber.toString(), from, t.value.toString()],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Credit every pending deposit with enough confirmations. Each in its own tx; status flip guards double credit. */
export async function creditConfirmed(head: number): Promise<number> {
  const maxBlock = head - env.depositConfirmations + 1;
  const pending = await db().query<DepositRow>("SELECT * FROM deposits WHERE status = 'pending' AND block_number <= $1 ORDER BY id LIMIT 500", [maxBlock]);
  let n = 0;
  for (const d of pending.rows) {
    // Re-verify against the receipt at credit time (guards against a reorged-out log recorded while unconfirmed).
    if (!(await stillOnChain(d))) {
      await db().query("UPDATE deposits SET status = 'orphaned' WHERE id = $1 AND status = 'pending'", [d.id]);
      logger.warn({ tx: d.tx_hash, logIndex: d.log_index }, "pending deposit no longer on chain; not credited");
      continue;
    }
    const credited = await withTx(async (c) => {
      const u = await c.query<DepositRow>("UPDATE deposits SET status = 'credited', credited_at = now() WHERE id = $1 AND status = 'pending' RETURNING *", [d.id]);
      if (!u.rows[0]) return null;
      const amt = BigInt(d.amount);
      if (env.houseFunders.has(d.from_address)) {
        await post(c, "house-funding", `deposit:${d.tx_hash}:${d.log_index}`, [
          { account: CHAIN, delta: -amt },
          { account: HOUSE, bucket: "available", delta: amt },
        ]);
        return { row: u.rows[0], bal: null };
      }
      await c.query("INSERT INTO users (address) VALUES ($1) ON CONFLICT DO NOTHING", [d.from_address]);
      await post(c, "deposit", `deposit:${d.tx_hash}:${d.log_index}`, [
        { account: CHAIN, delta: -amt },
        { account: d.from_address, bucket: "available", delta: amt },
      ]);
      return { row: u.rows[0], bal: await balanceOf(d.from_address, c) };
    });
    if (credited && !credited.bal) {
      n++;
      logger.info({ from: d.from_address, amount: fmt(BigInt(d.amount)), tx: d.tx_hash }, "house funding credited");
    } else if (credited && credited.bal) {
      n++;
      hub.toAddress(d.from_address, { t: "deposit", deposit: viewDeposit(credited.row, head) });
      hub.toAddress(d.from_address, { t: "balance", balance: fmt(credited.bal.available), held: fmt(credited.bal.held) });
      logger.info({ from: d.from_address, amount: fmt(BigInt(d.amount)), tx: d.tx_hash }, "deposit credited");
    }
  }
  return n;
}

export let receiptSource = (hash: Hex) => client.getTransactionReceipt({ hash });
export const setReceiptSource = (fn: typeof receiptSource) => {
  receiptSource = fn;
};

async function stillOnChain(d: DepositRow): Promise<boolean> {
  try {
    const rc = await receiptSource(d.tx_hash as Hex);
    if (rc.status !== "success") return false;
    return usdgTransfers(rc.logs).some(
      (t) => t.logIndex === d.log_index && t.from.toLowerCase() === d.from_address && t.to.toLowerCase() === env.companyWallet && t.value === BigInt(d.amount),
    );
  } catch (err) {
    const msg = (err as Error).message ?? "";
    if (/could not be found|not found/i.test(msg)) return false;
    throw err; // RPC trouble: try again next pass
  }
}

async function getCursor(): Promise<bigint | null> {
  const r = await db().query<{ block: string }>("SELECT block FROM chain_cursors WHERE name = $1", [CURSOR]);
  return r.rows[0] ? BigInt(r.rows[0].block) : null;
}
async function setCursor(b: bigint) {
  await db().query(
    "INSERT INTO chain_cursors (name, block) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET block = EXCLUDED.block, updated_at = now()",
    [CURSOR, b.toString()],
  );
}

export const depositStatus = { lastScanAt: 0, cursor: null as string | null, lastError: null as string | null };

/** One scan pass: logs from cursor+1 to head, then credit confirmed. */
export async function scanDeposits(): Promise<void> {
  const head = await getBlockNumber();
  if (head === null) throw new Error("no block number");
  const headB = BigInt(Math.max(0, head - env.depositConfirmations + 1)); // only confirmed blocks; notify covers the rest
  const stored = await getCursor();
  let cursor: bigint = stored ?? (env.depositStartBlock !== null ? BigInt(env.depositStartBlock) - 1n : headB - BigInt(env.depositBackfillBlocks));
  if (cursor < 0n) cursor = 0n;
  while (cursor < headB) {
    const from: bigint = cursor + 1n;
    const to: bigint = from + CHUNK - 1n < headB ? from + CHUNK - 1n : headB;
    const logs = await client.getLogs({ address: getAddress(USDG_ADDRESS), event: transferEvent, args: { to: getAddress(env.companyWallet) }, fromBlock: from, toBlock: to });
    for (const l of logs) {
      if (l.removed) continue;
      await record({ txHash: l.transactionHash!, logIndex: l.logIndex!, blockNumber: l.blockNumber!, from: l.args.from!, to: l.args.to!, value: l.args.value! });
    }
    cursor = to;
    await setCursor(cursor);
  }
  depositStatus.cursor = cursor.toString();
  depositStatus.lastScanAt = Date.now();
  await creditConfirmed(head);
  await sweepHouseFunders();
}

/** Balances held by company-owned addresses belong to the house: move their available balance to @house. */
export async function sweepHouseFunders(): Promise<number> {
  let n = 0;
  for (const addr of env.houseFunders) {
    const moved = await withTx(async (c) => {
      const r = await c.query<{ amount: string }>("SELECT amount::text FROM balances WHERE account = $1 AND bucket = 'available' FOR UPDATE", [addr]);
      const amt = BigInt(r.rows[0]?.amount ?? "0");
      if (amt <= 0n) return 0n;
      await post(c, "house-funding", `funder-balance:${addr}`, [
        { account: addr, bucket: "available", delta: -amt },
        { account: HOUSE, bucket: "available", delta: amt },
      ]);
      return amt;
    });
    if (moved > 0n) {
      n++;
      logger.info({ from: addr, amount: fmt(moved) }, "house-funding address balance moved to the house");
    }
  }
  return n;
}

/** Parse USDG Transfer logs out of a receipt's logs (only those emitted by the USDG contract). */
export function usdgTransfers(logs: readonly Log[]): TransferLog[] {
  const own = logs.filter((l) => l.address.toLowerCase() === USDG_ADDRESS);
  return parseEventLogs({ abi: [transferEvent], logs: own as Log[], strict: true }).map((l) => ({
    txHash: l.transactionHash!, logIndex: l.logIndex!, blockNumber: l.blockNumber!, from: l.args.from, to: l.args.to, value: l.args.value,
  }));
}

/** Scan one transaction now (POST /v1/deposits/notify). Returns the deposits it holds for that address. */
export async function notifyTx(txHash: Hex, address: string) {
  const receipt = await receiptSource(txHash).catch(() => null);
  if (!receipt) return { found: false as const, deposits: [] };
  if (receipt.status === "success") for (const t of usdgTransfers(receipt.logs)) await record(t);
  const head = await getBlockNumber();
  if (head !== null) await creditConfirmed(head);
  const r = await db().query<DepositRow>("SELECT * FROM deposits WHERE tx_hash = $1 AND from_address = $2 ORDER BY log_index", [txHash.toLowerCase(), address]);
  return { found: true as const, deposits: r.rows.map((d) => viewDeposit(d, head)) };
}

let timer: NodeJS.Timeout | null = null;
let running = false;
export function startDepositWatcher() {
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await scanDeposits();
      depositStatus.lastError = null;
    } catch (err) {
      depositStatus.lastError = (err as Error).message?.slice(0, 200) ?? "error";
      logger.warn({ err: depositStatus.lastError }, "deposit scan failed");
    } finally {
      running = false;
    }
  };
  void run();
  timer = setInterval(() => void run(), env.depositPollMs);
  timer.unref();
}
export function stopDepositWatcher() {
  if (timer) clearInterval(timer);
}
