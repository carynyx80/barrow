/**
 * Automatic payouts from the payout wallet (PAYOUT_PRIVATE_KEY), inside fixed limits. Everything else stays in the
 * /admin queue for the company wallet owner.
 *
 * Safety:
 *  - One payout in flight at a time, under a Postgres advisory lock (one worker across replicas).
 *  - The transaction is signed and its hash + raw bytes are committed (status 'sending') BEFORE broadcast. After a crash
 *    the worker only ever re-broadcasts those same bytes (same nonce), so a withdrawal can never be paid twice.
 *  - A withdrawal is marked paid only from a receipt that carries the exact USDG transfer (matchWithdrawalTransfer).
 *  - A reverted payout goes back to the manual queue and is never retried automatically.
 */
import { createWalletClient, encodeFunctionData, erc20Abi, fallback, getAddress, http, keccak256, type Hex } from "viem";
import { isDenied } from "@squawk/config";
import { client, rhChain } from "./chain";
import { db, dbReady } from "./db";
import { env } from "./env";
import { USDG_ADDRESS } from "./house";
import { fmt, toMicro } from "./ledger";
import { logger } from "./log";
import { payoutAccount, payoutAddress } from "./payout-wallet";
import { matchWithdrawalTransfer, settleSent, type WithdrawalRow } from "./withdrawals";

const LOCK_ID = 4663_0001;
const t = { retryCount: 2, retryDelay: 400, timeout: 15_000 } as const;
const transport = env.rpcSecondary ? fallback([http(env.rpcPrimary, t), http(env.rpcSecondary, t)], { rank: false }) : http(env.rpcPrimary, t);

export const payoutStatus = { lastTickAt: 0, lastError: null as string | null, lastPaidAt: 0 };

export interface Limits { max: bigint; daily: bigint; minAgeMs: number; minGasWei: bigint }
export function limits(): Limits {
  return {
    max: toMicro(env.autoPayout.maxUsdg),
    daily: toMicro(env.autoPayout.dailyUsdg),
    minAgeMs: env.autoPayout.minAccountAgeH * 3_600_000,
    minGasWei: BigInt(Math.round(env.autoPayout.minGasEth * 1e9)) * 10n ** 9n,
  };
}

export type Verdict = { ok: true } | { ok: false; note: string; block?: boolean };
/** Pure: may this queued withdrawal be paid automatically right now? */
export function eligibility(
  w: { owner: string; amount: bigint },
  ctx: { firstDepositAt: number | null; paidLast24h: bigint; hotUsdg: bigint; hotEth: bigint; now: number },
  l: Limits,
): Verdict {
  if (isDenied(w.owner)) return { ok: false, note: "Address is on the deny list: review in /admin.", block: true };
  if (w.amount > l.max) return { ok: false, note: `Above the automatic limit of ${fmt(l.max)} USDG: pay or reject in /admin.` };
  if (ctx.firstDepositAt === null) return { ok: false, note: "No on-chain deposit from this address: pay or reject in /admin." };
  if (ctx.now - ctx.firstDepositAt < l.minAgeMs) return { ok: false, note: `First deposit is under ${env.autoPayout.minAccountAgeH} h old; paid automatically after that.` };
  if (ctx.paidLast24h + w.amount > l.daily) return { ok: false, note: `Daily automatic limit of ${fmt(l.daily)} USDG reached; pay in /admin or wait.` };
  if (ctx.hotUsdg < w.amount) return { ok: false, note: "Payout wallet is short of USDG: top it up or pay in /admin." };
  if (ctx.hotEth < l.minGasWei) return { ok: false, note: "Payout wallet is low on ETH for gas: top it up or pay in /admin." };
  return { ok: true };
}

/** Chain I/O, swappable in tests. */
type Req = { to: `0x${string}`; data: Hex; nonce: number };
const liveIo = {
  usdg: (a: string) => client.readContract({ address: getAddress(USDG_ADDRESS), abi: erc20Abi, functionName: "balanceOf", args: [getAddress(a)] }),
  eth: (a: string) => client.getBalance({ address: getAddress(a) }),
  nonce: (a: string) => client.getTransactionCount({ address: getAddress(a), blockTag: "pending" }),
  receipt: (hash: Hex) => client.getTransactionReceipt({ hash }),
  broadcast: (raw: Hex) => client.sendRawTransaction({ serializedTransaction: raw }),
  waitReceipt: (hash: Hex) => client.waitForTransactionReceipt({ hash, timeout: 60_000 }).then(() => undefined),
  sign: async (r: Req): Promise<Hex> => {
    const acct = payoutAccount()!;
    const wallet = createWalletClient({ account: acct, chain: rhChain, transport });
    const req = await wallet.prepareTransactionRequest({ ...r, chain: rhChain });
    return wallet.signTransaction(req);
  },
};
let io = liveIo;
export function setPayoutIoForTests(over: Partial<typeof liveIo> | null) {
  io = over ? { ...liveIo, ...over } : liveIo;
}
const usdgBal = (a: string) => io.usdg(a);

async function recoverSending(): Promise<boolean> {
  const rows = await db().query<WithdrawalRow>("SELECT * FROM withdrawals WHERE status = 'sending' ORDER BY id");
  let pending = false;
  for (const w of rows.rows) {
    const hash = w.tx_hash as Hex;
    const rc = await io.receipt(hash).catch(() => null);
    if (rc) {
      const v = matchWithdrawalTransfer(rc, { to: w.to_address, amount: BigInt(w.amount) });
      if (v.ok) {
        await settleSent(String(w.id), hash);
        payoutStatus.lastPaidAt = Date.now();
        logger.info({ id: String(w.id), to: w.to_address, amount: fmt(BigInt(w.amount)), tx: hash }, "automatic payout paid");
      } else if (rc.status === "reverted") {
        // Nothing moved; the nonce is spent. Back to the manual queue, never retried automatically.
        await db().query(
          `UPDATE withdrawals SET status = 'queued', tx_hash = NULL, signed_tx = NULL, sent_at = NULL, auto_blocked = true,
             auto_note = $2, updated_at = now() WHERE id = $1 AND status = 'sending' AND tx_hash = $3`,
          [w.id, `Automatic payout reverted (${hash}): pay or reject in /admin.`, hash],
        );
        logger.error({ id: String(w.id), tx: hash }, "automatic payout reverted; returned to the manual queue");
      } else {
        await db().query("UPDATE withdrawals SET auto_note = $2 WHERE id = $1", [w.id, `Mined without the expected transfer (${hash}): investigate before paying.`]);
        logger.error({ id: String(w.id), tx: hash, reason: v.reason }, "automatic payout receipt did not match");
        pending = true; // hold the queue until a person looks
      }
    } else {
      pending = true;
      if (w.signed_tx) {
        await io.broadcast(w.signed_tx as Hex).catch((e: Error) => {
          if (!/already known|nonce too low|known transaction/i.test(e.message)) logger.warn({ id: String(w.id), err: e.message.slice(0, 160) }, "payout re-broadcast failed");
        });
      }
    }
  }
  return pending;
}

async function payNext(): Promise<void> {
  const acct = payoutAccount()!;
  const hot = acct.address;
  const l = limits();
  const queued = await db().query<WithdrawalRow>("SELECT * FROM withdrawals WHERE status = 'queued' AND NOT auto_blocked ORDER BY id LIMIT 20");
  if (queued.rows.length === 0) return;
  const [hotUsdg, hotEth, daily] = await Promise.all([
    usdgBal(hot),
    io.eth(hot),
    db().query<{ s: string }>("SELECT COALESCE(sum(amount), 0)::text AS s FROM withdrawals WHERE auto AND status IN ('sending', 'paid') AND sent_at > now() - interval '24 hours'"),
  ]);
  for (const w of queued.rows) {
    const first = await db().query<{ at: Date | null }>("SELECT min(credited_at) AS at FROM deposits WHERE from_address = $1 AND status = 'credited'", [w.owner]);
    const v = eligibility(
      { owner: w.owner, amount: BigInt(w.amount) },
      { firstDepositAt: first.rows[0].at?.getTime() ?? null, paidLast24h: BigInt(daily.rows[0].s), hotUsdg, hotEth, now: Date.now() },
      l,
    );
    if (!v.ok) {
      if (w.auto_note !== v.note || v.block) {
        await db().query("UPDATE withdrawals SET auto_note = $2, auto_blocked = auto_blocked OR $3 WHERE id = $1 AND status = 'queued'", [w.id, v.note, !!v.block]);
      }
      continue;
    }
    await send(w);
    return; // one payout per tick; the next waits for this one's receipt
  }
}

async function send(w: WithdrawalRow) {
  const acct = payoutAccount()!;
  const amount = BigInt(w.amount);
  const nonce = await io.nonce(acct.address);
  const raw = await io.sign({
    to: getAddress(USDG_ADDRESS),
    data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [getAddress(w.to_address), amount] }),
    nonce,
  });
  const hash = keccak256(raw);
  // Commit the exact bytes before they leave the server.
  const claimed = await db().query(
    `UPDATE withdrawals SET status = 'sending', tx_hash = $2, signed_tx = $3, auto = true, sent_at = now(), auto_note = NULL, updated_at = now()
      WHERE id = $1 AND status = 'queued' AND NOT auto_blocked`,
    [w.id, hash, raw],
  );
  if (!claimed.rowCount) return; // cancelled or paid by hand in the meantime; nothing was sent
  logger.info({ id: String(w.id), to: w.to_address, amount: fmt(amount), tx: hash, nonce }, "automatic payout sent");
  await io.broadcast(raw).catch((e: Error) => logger.warn({ id: String(w.id), err: e.message.slice(0, 160) }, "payout broadcast failed; will re-broadcast"));
  await io.waitReceipt(hash).catch(() => null);
  await recoverSending(); // settles it if mined
}

export async function payoutTick(): Promise<void> {
  if (!env.autoPayout.enabled || !payoutAccount() || !dbReady()) return;
  const c = await db().connect();
  try {
    const got = await c.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_ID]);
    if (!got.rows[0].ok) return;
    try {
      const pending = await recoverSending();
      if (!pending) await payNext();
      payoutStatus.lastError = null;
    } finally {
      await c.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]);
    }
  } catch (err) {
    payoutStatus.lastError = (err as Error).message?.slice(0, 200) ?? "error";
    logger.warn({ err: payoutStatus.lastError }, "payout tick failed");
  } finally {
    c.release();
    payoutStatus.lastTickAt = Date.now();
  }
}

let timer: NodeJS.Timeout | null = null;
let running = false;
export function startPayouts() {
  if (!env.autoPayout.enabled) { logger.info("automatic payouts off (AUTO_PAYOUT=0)"); return; }
  const addr = payoutAddress();
  if (!addr) { logger.info("automatic payouts off: no valid PAYOUT_PRIVATE_KEY"); return; }
  logger.info({ payoutWallet: addr, maxUsdg: env.autoPayout.maxUsdg, dailyUsdg: env.autoPayout.dailyUsdg, minAccountAgeH: env.autoPayout.minAccountAgeH }, "automatic payouts on");
  const run = async () => {
    if (running) return;
    running = true;
    try { await payoutTick(); } finally { running = false; }
  };
  void db().query(
    "INSERT INTO app_meta (key, value) VALUES ('payout_wallet', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
    [addr],
  ).catch((e: Error) => logger.warn({ err: e.message }, "could not publish payout wallet address"));
  void run();
  timer = setInterval(() => void run(), env.autoPayout.tickMs);
  timer.unref();
}
export function stopPayouts() {
  if (timer) clearInterval(timer);
}

/** Admin view of the payout wallet. Never includes key material. */
export async function payoutOverview() {
  const addr = payoutAddress();
  const l = limits();
  const base = {
    enabled: env.autoPayout.enabled && !!addr,
    reason: !env.autoPayout.enabled ? "AUTO_PAYOUT=0" : !addr ? "PAYOUT_PRIVATE_KEY not set" : null,
    address: addr,
    maxPerWithdrawal: fmt(l.max), dailyLimit: fmt(l.daily), minAccountAgeH: env.autoPayout.minAccountAgeH, minGasEth: String(env.autoPayout.minGasEth),
    lastTickAt: payoutStatus.lastTickAt || null, lastError: payoutStatus.lastError,
  };
  const [daily, sending] = await Promise.all([
    db().query<{ s: string }>("SELECT COALESCE(sum(amount), 0)::text AS s FROM withdrawals WHERE auto AND status IN ('sending', 'paid') AND sent_at > now() - interval '24 hours'"),
    db().query<{ n: number }>("SELECT count(*)::int AS n FROM withdrawals WHERE status = 'sending'"),
  ]);
  let usdg: string | null = null, eth: string | null = null;
  if (addr) {
    const [u, e] = await Promise.all([usdgBal(addr).catch(() => null), io.eth(addr).catch(() => null)]);
    usdg = u === null ? null : fmt(u);
    eth = e === null ? null : (Number(e) / 1e18).toFixed(6);
  }
  return { ...base, usdg, eth, paidLast24h: fmt(BigInt(daily.rows[0].s)), sending: sending.rows[0].n };
}
