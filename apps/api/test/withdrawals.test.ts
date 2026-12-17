import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, type Hex, type Log, type TransactionReceipt } from "viem";
import { parseFixed } from "@squawk/perps-math";
import { openOrder } from "../src/engine";
import { hashKey } from "../src/apikeys";
import { db } from "../src/db";
import { setReceiptSource, transferEvent } from "../src/deposits";
import { env } from "../src/env";
import { USDG_ADDRESS } from "../src/house";
import { balanceOf, CHAIN, reconcile } from "../src/ledger";
import { cancelWithdrawal, markPaid, matchWithdrawalTransfer, queueWithdrawal, rejectWithdrawal } from "../src/withdrawals";
import { A, B, fund, prices, reset, setup } from "./helpers";

beforeAll(setup);
beforeEach(reset);

const OTHER_TOKEN = "0x9999999999999999999999999999999999999999";
function transferLog(opts: { token?: string; from: string; to: string; value: bigint; logIndex?: number }): Log {
  return {
    address: (opts.token ?? USDG_ADDRESS) as Hex,
    topics: encodeEventTopics({ abi: [transferEvent], eventName: "Transfer", args: { from: opts.from as Hex, to: opts.to as Hex } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint256" }], [opts.value]),
    blockHash: `0x${"ab".repeat(32)}`, blockNumber: 100n, logIndex: opts.logIndex ?? 0, transactionHash: `0x${"cd".repeat(32)}`,
    transactionIndex: 0, removed: false,
  } as Log;
}
const receipt = (logs: Log[], status: "success" | "reverted" = "success") => ({ status, logs }) as Pick<TransactionReceipt, "status" | "logs">;

describe("withdrawal verification (fake receipts)", () => {
  const company = env.companyWallet;
  const amount = parseFixed("25", 6);
  it("accepts an exact USDG transfer from the company wallet to the user", () => {
    const r = matchWithdrawalTransfer(receipt([transferLog({ from: company, to: A, value: amount, logIndex: 3 })]), { to: A, amount });
    expect(r).toEqual({ ok: true, logIndex: 3 });
  });
  it("rejects wrong amount, wrong recipient, wrong sender, other tokens, reverted and missing tx", () => {
    expect(matchWithdrawalTransfer(receipt([transferLog({ from: company, to: A, value: amount - 1n })]), { to: A, amount }).ok).toBe(false);
    expect(matchWithdrawalTransfer(receipt([transferLog({ from: company, to: B, value: amount })]), { to: A, amount }).ok).toBe(false);
    expect(matchWithdrawalTransfer(receipt([transferLog({ from: B, to: A, value: amount })]), { to: A, amount }).ok).toBe(false);
    expect(matchWithdrawalTransfer(receipt([transferLog({ token: OTHER_TOKEN, from: company, to: A, value: amount })]), { to: A, amount }).ok).toBe(false);
    expect(matchWithdrawalTransfer(receipt([transferLog({ from: company, to: A, value: amount })], "reverted"), { to: A, amount }).ok).toBe(false);
    expect(matchWithdrawalTransfer(null, { to: A, amount }).ok).toBe(false);
  });
});

describe("withdrawal flow", () => {
  it("queues, cancels, rejects, pays once per tx hash and keeps the ledger balanced", async () => {
    await fund(A, "100");
    const w1 = await queueWithdrawal(A, "30");
    expect((await balanceOf(A)).held).toBe(parseFixed("30", 6));
    await expect(queueWithdrawal(A, "80")).rejects.toThrow(/Insufficient/);
    await cancelWithdrawal(A, w1.id);
    expect((await balanceOf(A)).available).toBe(parseFixed("100", 6));
    await expect(cancelWithdrawal(A, w1.id)).rejects.toThrow(/already/);

    const w2 = await queueWithdrawal(A, "25");
    const goodHash = `0x${"11".repeat(32)}`;
    const bogusHash = `0x${"22".repeat(32)}`;
    setReceiptSource(async (h) => {
      if (h === goodHash) return receipt([transferLog({ from: env.companyWallet, to: A, value: parseFixed("25", 6) })]) as TransactionReceipt;
      throw new Error("Transaction receipt could not be found");
    });
    await expect(markPaid(w2.id, bogusHash)).rejects.toThrow(/not found/);
    const paid = await markPaid(w2.id, goodHash);
    expect(paid.status).toBe("paid");
    expect((await balanceOf(A)).held).toBe(0n);
    expect((await balanceOf(CHAIN)).available).toBe(-parseFixed("75", 6));

    const w3 = await queueWithdrawal(A, "25");
    await expect(markPaid(w3.id, goodHash)).rejects.toThrow(/already settled/);
    await rejectWithdrawal(w3.id, "test");
    expect((await balanceOf(A)).available).toBe(parseFixed("75", 6));
    expect((await reconcile()).ok).toBe(true);
  });
});

describe("api key scope", () => {
  async function key(maxOrder: string, maxLoss: string, markets: string[] | null = null) {
    const r = await db().query(
      `INSERT INTO api_keys (owner, label, key_hash, key_prefix, max_order_usd, max_leverage, max_daily_loss_usd, markets, expires_at)
       VALUES ($1, 't', $2, 'sqk_test', $3, 5, $4, $5, now() + interval '1 day') RETURNING *`,
      [A, hashKey(`sqk_${Math.random()}`), parseFixed(maxOrder, 6).toString(), parseFixed(maxLoss, 6).toString(), markets],
    );
    const k = r.rows[0];
    return { address: A, key: { id: k.id, owner: A, label: "t", prefix: "sqk_test", maxOrderUsd: BigInt(k.max_order_usd), maxLeverage: 5,
      maxDailyLossUsd: BigInt(k.max_daily_loss_usd), markets, expiresAt: k.expires_at, revokedAt: null, lastUsedAt: null, createdAt: k.created_at } };
  }
  it("enforces max order, leverage, markets and the daily loss cap", async () => {
    await fund(A, "1000");
    const k = await key("100", "5", ["BTC-USD"]);
    await expect(openOrder(k, { marketId: "BTC-USD", side: "long", marginUsd: 30, leverage: 4 })).rejects.toThrow(/orders up to/);
    await expect(openOrder(k, { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 6 })).rejects.toThrow(/at most 5/);
    await expect(openOrder(k, { marketId: "ETH-USD", side: "long", marginUsd: 10, leverage: 2 })).rejects.toThrow(/not allowed/);
    await openOrder(k, { marketId: "BTC-USD", side: "long", marginUsd: 20, leverage: 5 });
    prices.set("BTC-USD", parseFixed("94000", 18)); // −6 % × 100 notional = −6 > 5 cap
    await expect(openOrder(k, { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 2 })).rejects.toThrow(/daily loss cap/);
  });
});
