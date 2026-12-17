import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseFixed } from "@squawk/perps-math";
import { db } from "../src/db";
import { closePosition, engineTick, openOrder, releaseEscrow } from "../src/engine";
import { balanceOf, CHAIN, ESCROW, fmt, HOUSE, reconcile } from "../src/ledger";
import { queueWithdrawal } from "../src/withdrawals";
import { A, actor, B, C, fund, makeGang, prices, reset, setReserves, setup } from "./helpers";

beforeAll(setup);
beforeEach(reset);

async function systemSum() {
  const r = await db().query<{ s: string }>("SELECT COALESCE(sum(amount),0)::text AS s FROM balances");
  return BigInt(r.rows[0].s);
}
const backdate = (id: string, sec: number) => db().query("UPDATE positions SET opened_at = now() - make_interval(secs => $2) WHERE id = $1", [id, sec]);

describe("ledger", () => {
  it("conserves money across deposit, open, copy, close, withdrawal and escrow release", async () => {
    await fund(A, "1000");
    await fund(B, "500");
    const gang = await makeGang(C);
    const o = await openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 100, leverage: 5, postToGangId: gang });
    expect(o.call).toBeTruthy();
    const cp = await openOrder(actor(B), { marketId: "BTC-USD", side: "long", marginUsd: 50, leverage: 2, callId: o.call!.id, kind: "copy" });
    expect(cp.position.kind).toBe("copy");
    prices.set("BTC-USD", parseFixed("101000", 18));
    await backdate(o.position.id, 700);
    await db().query("UPDATE calls SET posted_at = now() - interval '700 seconds'");
    await closePosition(actor(A), o.position.id, 0.5);
    await closePosition(actor(A), o.position.id);
    await closePosition(actor(B), cp.position.id);
    await queueWithdrawal(A, "10");
    await db().query("UPDATE caller_payouts SET release_at = now() - interval '1 second'");
    expect(await releaseEscrow()).toBe(1);

    const rec = await reconcile();
    expect(rec.mismatches).toEqual([]);
    expect(rec.ok).toBe(true);
    expect(await systemSum()).toBe(0n);
    // Users + house + escrow = what came in from chain
    const chain = await balanceOf(CHAIN);
    expect(chain.available).toBe(-parseFixed("1500", 6));
    expect((await balanceOf(ESCROW)).available).toBe(0n);
    const caller = await balanceOf(A);
    expect(caller.held).toBe(parseFixed("10", 6)); // pending withdrawal
    // gang owner received 10 % of the copy fee: 100 notional × 10 bps = 0.1 → 0.01
    expect(fmt((await balanceOf(C)).available)).toBe("0.01");
  });

  it("never double-spends under concurrent orders", async () => {
    await fund(A, "100");
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => openOrder(actor(A), { marketId: "ETH-USD", side: "long", marginUsd: 30, leverage: 2 })),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBe(3);
    for (const r of results) if (r.status === "rejected") expect((r.reason as Error).message).toMatch(/Insufficient balance/);
    const b = await balanceOf(A);
    expect(b.available).toBe(parseFixed("10", 6));
    expect(b.available >= 0n).toBe(true);
    expect((await reconcile()).ok).toBe(true);
  });
});

describe("house solvency", () => {
  it("rejects opens when house reserves are too low", async () => {
    setReserves("0");
    await fund(A, "100");
    await expect(openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 2 })).rejects.toThrow(/House reserves too low/);
    // deposits alone don't create free reserves: liabilities rise with them
    setReserves("100");
    await expect(openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 2 })).rejects.toThrow(/House reserves too low/);
    expect((await balanceOf(A)).available).toBe(parseFixed("100", 6));
  });

  it("caps reserved profit at 80 % of free reserves", async () => {
    setReserves("1100"); // 1000 free after a 100 deposit
    await fund(A, "100");
    // margin after fee ≈ 99.x → reserved ≈ 9 × 99 = 893 > 800
    await expect(openOrder(actor(A), { marketId: "ETH-USD", side: "long", marginUsd: 100, leverage: 1 })).rejects.toThrow(/House reserves too low/);
    // per-account OI cap is 2 % of free reserves (20 USDG here)
    await expect(openOrder(actor(A), { marketId: "ETH-USD", side: "long", marginUsd: 50, leverage: 1 })).rejects.toThrow(/open interest cap/);
    await openOrder(actor(A), { marketId: "ETH-USD", side: "long", marginUsd: 15, leverage: 1 });
  });
});

describe("profit cap and latency guard", () => {
  it("caps payout at 10× margin and clamps fast profits to zero", async () => {
    await fund(A, "100");
    const o = await openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 10 });
    const margin = parseFixed(o.position.margin, 6);
    prices.set("BTC-USD", parseFixed("300000", 18)); // +200 % at 10× → 20× margin uncapped
    const fast = await openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 10 });
    const fastClose = await closePosition(actor(A), fast.position.id);
    expect(parseFixed(fastClose.pnl, 6) <= 0n).toBe(true); // within minHoldSec: losses only

    await backdate(o.position.id, 120);
    const c = await closePosition(actor(A), o.position.id);
    expect(parseFixed(c.pnl, 6)).toBe(margin * 9n);
    expect((await reconcile()).ok).toBe(true);
  });
});

describe("liquidation", () => {
  it("liquidates at index when equity falls below maintenance", async () => {
    await fund(A, "100");
    const o = await openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 20, leverage: 10 });
    const safe = await openOrder(actor(A), { marketId: "BTC-USD", side: "short", marginUsd: 20, leverage: 2 });
    prices.set("BTC-USD", parseFixed("95000", 18)); // −5 % at 10×: equity ≈ 9.9 > maintenance 4.75
    let r = await engineTick();
    expect(r.liquidated).toBe(0);
    prices.set("BTC-USD", parseFixed("90500", 18)); // −9.5 %: equity ≈ 0.9 < maintenance 4.5
    r = await engineTick();
    expect(r.liquidated).toBe(1);
    const p = await db().query("SELECT status, margin FROM positions WHERE id = $1", [o.position.id]);
    expect(p.rows[0].status).toBe("liquidated");
    const s = await db().query("SELECT status FROM positions WHERE id = $1", [safe.position.id]);
    expect(s.rows[0].status).toBe("open");
    const b = await balanceOf(A);
    expect(b.held).toBe(parseFixed(safe.position.margin, 6));
    expect((await reconcile()).ok).toBe(true);
    expect((await balanceOf(HOUSE)).available > 0n).toBe(true);
  });
});

describe("calls, copy and fade", () => {
  it("enforces the copy window, self-copy, side and minimum size", async () => {
    await fund(A, "100");
    await fund(B, "100");
    const gang = await makeGang(null);
    const o = await openOrder(actor(A), { marketId: "ETH-USD", side: "short", marginUsd: 20, leverage: 3, postToGangId: gang });
    const id = o.call!.id;
    await expect(openOrder(actor(A), { marketId: "ETH-USD", side: "short", marginUsd: 20, leverage: 3, callId: id, kind: "copy" })).rejects.toThrow(/own call/);
    await expect(openOrder(actor(B), { marketId: "ETH-USD", side: "long", marginUsd: 20, leverage: 3, callId: id, kind: "copy" })).rejects.toThrow(/must be short/);
    await expect(openOrder(actor(B), { marketId: "ETH-USD", side: "short", marginUsd: 4, leverage: 2, callId: id, kind: "copy" })).rejects.toThrow(/at least \$10/);
    const f = await openOrder(actor(B), { marketId: "ETH-USD", side: "long", marginUsd: 10, leverage: 2, callId: id, kind: "fade" });
    expect(f.position.kind).toBe("fade");
    await db().query("UPDATE calls SET window_ends = now() - interval '1 second' WHERE id = $1", [id]);
    await expect(openOrder(actor(B), { marketId: "ETH-USD", side: "short", marginUsd: 20, leverage: 2, callId: id, kind: "copy" })).rejects.toThrow(/window/);
    const call = await db().query("SELECT copies, fades FROM calls WHERE id = $1", [id]);
    expect(call.rows[0]).toEqual({ copies: 0, fades: 1 });
  });

  it("forfeits caller payouts when the caller exits within 600 s", async () => {
    await fund(A, "100");
    await fund(B, "100");
    const gang = await makeGang(null);
    const o = await openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 20, leverage: 5, postToGangId: gang });
    await openOrder(actor(B), { marketId: "BTC-USD", side: "long", marginUsd: 50, leverage: 4, callId: o.call!.id, kind: "copy" });
    expect((await balanceOf(ESCROW)).available).toBe(parseFixed("0.09", 6)); // 200 × 10 bps × 45 %
    await closePosition(actor(A), o.position.id);
    const c = await db().query("SELECT caller_exited_early FROM calls WHERE id = $1", [o.call!.id]);
    expect(c.rows[0].caller_exited_early).toBe(true);
    expect((await balanceOf(ESCROW)).available).toBe(0n);
    await db().query("UPDATE caller_payouts SET release_at = now() - interval '1 second'");
    expect(await releaseEscrow()).toBe(0);
    expect((await reconcile()).ok).toBe(true);
  });

  it("limits leverage per market kind and blocks gated markets", async () => {
    await fund(A, "100");
    await expect(openOrder(actor(A), { marketId: "BTC-USD", side: "long", marginUsd: 10, leverage: 11 })).rejects.toThrow(/Max leverage/);
    await expect(openOrder(actor(A), { marketId: "GOLD-USD", side: "long", marginUsd: 10, leverage: 1 })).rejects.toThrow(/not tradable/);
  });
});
