import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, keccak256, type Hex, type Log, type TransactionReceipt } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { parseFixed } from "@squawk/perps-math";
import { db } from "../src/db";
import { setReceiptSource, transferEvent } from "../src/deposits";
import { USDG_ADDRESS } from "../src/house";
import { balanceOf, CHAIN, reconcile } from "../src/ledger";
import { setPayoutAccountForTests } from "../src/payout-wallet";
import { eligibility, limits, payoutTick, setPayoutIoForTests } from "../src/payouts";
import { cancelWithdrawal, holdForManual, markPaid, queueWithdrawal } from "../src/withdrawals";
import { A, B, fund, reset, setup } from "./helpers";

// A throwaway key used only in tests; it holds nothing on any chain.
const acct = privateKeyToAccount(`0x${"7".repeat(64)}`);
const HOT = acct.address.toLowerCase();
const u = (v: string) => parseFixed(v, 6);

let mined = new Map<string, Pick<TransactionReceipt, "status" | "logs">>();
let broadcasts: Hex[] = [];
let nonce = 0;
let hotUsdg = u("10000");
let hotEth = 10n ** 17n;
let mineOnBroadcast: "success" | "reverted" | "drop" = "success";
const sent = new Map<string, { to: string; amount: bigint }>();

function transferLog(from: string, to: string, value: bigint): Log {
  return {
    address: USDG_ADDRESS as Hex,
    topics: encodeEventTopics({ abi: [transferEvent], eventName: "Transfer", args: { from: from as Hex, to: to as Hex } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
    blockHash: `0x${"ab".repeat(32)}`, blockNumber: 1n, logIndex: 0, transactionHash: `0x${"cd".repeat(32)}`, transactionIndex: 0, removed: false,
  } as Log;
}

async function depositedAgo(addr: string, hours: number) {
  await db().query(
    `INSERT INTO deposits (tx_hash, log_index, block_number, from_address, amount, status, credited_at)
     VALUES ($1, 0, 1, $2, 1000000, 'credited', now() - make_interval(hours => $3))`,
    [`0x${Math.random().toString(16).slice(2).padEnd(64, "0")}`, addr, hours],
  );
}

beforeAll(async () => {
  await setup();
  setPayoutAccountForTests(acct);
});
afterAll(() => { setPayoutAccountForTests(null); setPayoutIoForTests(null); });
beforeEach(async () => {
  await reset();
  mined = new Map(); broadcasts = []; nonce = 0; hotUsdg = u("10000"); hotEth = 10n ** 17n; mineOnBroadcast = "success"; sent.clear();
  setPayoutIoForTests({
    usdg: async () => hotUsdg,
    eth: async () => hotEth,
    nonce: async () => nonce,
    receipt: async (h) => { const r = mined.get(h); if (!r) throw new Error("not found"); return r as TransactionReceipt; },
    sign: async (r) => {
      const raw = await acct.signTransaction({ chainId: 4663, type: "eip1559", to: r.to, data: r.data, nonce: r.nonce, gas: 100_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
      // decode recipient + amount from calldata for the fake chain
      const to = `0x${r.data.slice(34, 74)}`;
      const amount = BigInt(`0x${r.data.slice(74, 138)}`);
      sent.set(keccak256(raw), { to, amount });
      return raw;
    },
    broadcast: async (raw) => {
      broadcasts.push(raw);
      const h = keccak256(raw);
      if (mineOnBroadcast === "drop") return h;
      const t = sent.get(h)!;
      mined.set(h, { status: mineOnBroadcast, logs: mineOnBroadcast === "success" ? [transferLog(HOT, t.to, t.amount)] : [] });
      nonce++;
      if (mineOnBroadcast === "success") hotUsdg -= t.amount;
      return h;
    },
    waitReceipt: async () => undefined,
  });
});

describe("eligibility (pure)", () => {
  const l = limits();
  const ctx = { firstDepositAt: Date.now() - 48 * 3_600_000, paidLast24h: 0n, hotUsdg: u("1000"), hotEth: 10n ** 17n, now: Date.now() };
  it("pays small withdrawals from aged accounts when the wallet is funded", () => {
    expect(eligibility({ owner: A, amount: u("10") }, ctx, l)).toEqual({ ok: true });
  });
  it("refuses above the cap, new accounts, over the daily limit, and an unfunded wallet", () => {
    expect(eligibility({ owner: A, amount: l.max + 1n }, ctx, l).ok).toBe(false);
    expect(eligibility({ owner: A, amount: u("10") }, { ...ctx, firstDepositAt: null }, l).ok).toBe(false);
    expect(eligibility({ owner: A, amount: u("10") }, { ...ctx, firstDepositAt: Date.now() - 3_600_000 }, l).ok).toBe(false);
    expect(eligibility({ owner: A, amount: u("10") }, { ...ctx, paidLast24h: l.daily }, l).ok).toBe(false);
    expect(eligibility({ owner: A, amount: u("10") }, { ...ctx, hotUsdg: u("5") }, l).ok).toBe(false);
    expect(eligibility({ owner: A, amount: u("10") }, { ...ctx, hotEth: 0n }, l).ok).toBe(false);
  });
});

describe("payout worker (fake chain)", () => {
  it("pays an eligible withdrawal once, settles it, and keeps the ledger balanced", async () => {
    await fund(A, "100");
    await depositedAgo(A, 48);
    const w = await queueWithdrawal(A, "40");
    await payoutTick();
    const row = (await db().query("SELECT * FROM withdrawals WHERE id = $1", [w.id])).rows[0];
    expect(row.status).toBe("paid");
    expect(row.auto).toBe(true);
    expect(row.signed_tx).toBeNull();
    expect(broadcasts.length).toBe(1);
    expect((await balanceOf(A)).held).toBe(0n);
    expect((await balanceOf(CHAIN)).available).toBe(-u("60"));
    await payoutTick();
    expect(broadcasts.length).toBe(1);
    expect((await reconcile()).ok).toBe(true);
  });

  it("leaves large, new-account and unfunded withdrawals for manual review with a note", async () => {
    await fund(A, "1000");
    await depositedAgo(A, 48);
    await fund(B, "100");
    await depositedAgo(B, 1);
    const big = await queueWithdrawal(A, "500");
    const fresh = await queueWithdrawal(B, "10");
    await payoutTick();
    const rows = (await db().query("SELECT id, status, auto_note FROM withdrawals ORDER BY id")).rows;
    expect(rows.map((r) => r.status)).toEqual(["queued", "queued"]);
    expect(rows[0].auto_note).toMatch(/automatic limit/);
    expect(rows[1].auto_note).toMatch(/under 24 h/);
    expect(broadcasts.length).toBe(0);
    void big; void fresh;
    hotUsdg = 0n;
    const small = await queueWithdrawal(A, "5");
    await payoutTick();
    expect((await db().query("SELECT auto_note FROM withdrawals WHERE id = $1", [small.id])).rows[0].auto_note).toMatch(/short of USDG/);
  });

  it("after a crash before broadcast, re-broadcasts the same signed bytes (never a second transfer)", async () => {
    await fund(A, "100");
    await depositedAgo(A, 48);
    const w = await queueWithdrawal(A, "20");
    mineOnBroadcast = "drop"; // signed and stored, but the tx never lands
    await payoutTick();
    const r1 = (await db().query("SELECT status, tx_hash, signed_tx FROM withdrawals WHERE id = $1", [w.id])).rows[0];
    expect(r1.status).toBe("sending");
    await expect(cancelWithdrawal(A, w.id)).rejects.toThrow(/sending/);
    await expect(holdForManual(w.id)).rejects.toThrow(/sending/);
    const before = broadcasts.length;
    await payoutTick(); // still not mined: re-broadcast identical bytes, sign nothing new
    expect(broadcasts.length).toBeGreaterThan(before);
    expect(new Set(broadcasts).size).toBe(1);
    expect(sent.size).toBe(1);
    mineOnBroadcast = "success";
    await payoutTick(); // re-broadcast lands
    await payoutTick(); // receipt found → settled
    const r2 = (await db().query("SELECT status, tx_hash FROM withdrawals WHERE id = $1", [w.id])).rows[0];
    expect(r2.status).toBe("paid");
    expect(r2.tx_hash).toBe(r1.tx_hash);
    expect(sent.size).toBe(1);
    expect((await reconcile()).ok).toBe(true);
  });

  it("returns a reverted payout to the manual queue and never retries it automatically", async () => {
    await fund(A, "100");
    await depositedAgo(A, 48);
    const w = await queueWithdrawal(A, "20");
    mineOnBroadcast = "reverted";
    await payoutTick();
    const r = (await db().query("SELECT status, auto_blocked, auto_note, tx_hash FROM withdrawals WHERE id = $1", [w.id])).rows[0];
    expect(r).toMatchObject({ status: "queued", auto_blocked: true, tx_hash: null });
    expect(r.auto_note).toMatch(/reverted/);
    mineOnBroadcast = "success";
    await payoutTick();
    expect(sent.size).toBe(1);
    expect((await balanceOf(A)).held).toBe(u("20"));
  });

  it("a withdrawal held for manual payment is never paid automatically, and the daily cap holds", async () => {
    await fund(A, "5000");
    await depositedAgo(A, 48);
    const held = await queueWithdrawal(A, "10");
    await holdForManual(held.id);
    await payoutTick();
    expect(sent.size).toBe(0);
    // markPaid still works for the held row (company wallet paid it)
    const hash = `0x${"55".repeat(32)}` as Hex;
    mined.set(hash, { status: "success", logs: [transferLog(HOT, A, u("10"))] });
    setReceiptSource(async (h) => mined.get(h) as TransactionReceipt);
    expect((await markPaid(held.id, hash)).status).toBe("paid");

    for (let i = 0; i < 9; i++) await queueWithdrawal(A, "250");
    for (let i = 0; i < 12; i++) await payoutTick();
    const paid = (await db().query("SELECT count(*)::int AS n FROM withdrawals WHERE auto AND status = 'paid'")).rows[0].n;
    expect(paid).toBe(8); // 8 × 250 = 2,000 daily limit
    expect((await db().query("SELECT auto_note FROM withdrawals WHERE status = 'queued'")).rows[0].auto_note).toMatch(/Daily/);
  });
});
