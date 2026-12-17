import { describe, expect, it } from "vitest";
import {
  WAD, BPS, abs, mulDiv, divSigned, feedAnswerToPrice, usdToUsdg, vammPoint, markPrice, premiumBps, vammFill,
  checkSkew, feeOnNotional, discountedFeeBps, splitFee, pnlAt, capPnl, clampMinHold, equityAt, isLiquidatable,
  liquidationPrice, liquidationSplit, sizeForNotional, parseFixed, formatFixed, notional, PerpsMathError,
} from "../src/index";

// BTC/USD answer at research time (spec §2.3): 45,011.17 → 8-dec answer 4501117000000
const P = feedAnswerToPrice(4_501_117_000_000n);
const D = 40_000_000n * WAD;
const usd = (n: bigint) => n * WAD;
const limits = { maxSkewBps: 200n, maxPremiumBps: 300n };

describe("fixed point helpers", () => {
  it("mulDiv rounds as requested", () => {
    expect(mulDiv(10n, 1n, 3n, "down")).toBe(3n);
    expect(mulDiv(10n, 1n, 3n, "up")).toBe(4n);
    expect(mulDiv(9n, 1n, 3n, "up")).toBe(3n);
    expect(() => mulDiv(1n, 1n, 0n)).toThrow(PerpsMathError);
  });
  it("divSigned floors/ceils across signs", () => {
    expect(divSigned(-7n, 2n, "down")).toBe(-4n);
    expect(divSigned(-7n, 2n, "up")).toBe(-3n);
    expect(divSigned(7n, 2n, "down")).toBe(3n);
    expect(divSigned(7n, 2n, "up")).toBe(4n);
  });
  it("feed answer scaling and guards", () => {
    expect(P).toBe(45_011_170_000_000_000_000_000n);
    expect(() => feedAnswerToPrice(0n)).toThrow();
    expect(() => feedAnswerToPrice(-1n)).toThrow();
  });
  it("USDG boundary rounds against the trader", () => {
    const x = WAD + 1n; // 1 USD + 1 wei
    expect(usdToUsdg(x, "up")).toBe(1_000_001n);
    expect(usdToUsdg(x, "down")).toBe(1_000_000n);
  });
  it("parse/format round trip", () => {
    expect(parseFixed("45011.17", 8)).toBe(4_501_117_000_000n);
    expect(formatFixed(4_501_117_000_000n, 8)).toBe("45011.17");
    expect(formatFixed(-1_500_000n, 6)).toBe("-1.5");
    expect(formatFixed(10n ** 18n, 18)).toBe("1");
  });
});

describe("vAMM", () => {
  it("mark equals index at zero skew (within 1 wei rounding per division)", () => {
    const m = markPrice({ index: P, depthUsd: D, skew: 0n });
    expect(abs(m - P) <= 2n * WAD / 10n ** 9n).toBe(true);
    expect(premiumBps(m, P) <= 1n).toBe(true);
  });
  it("long skew lifts mark above index, short skew lowers it", () => {
    const { B0 } = vammPoint({ index: P, depthUsd: D, skew: 0n });
    const s = B0 / 100n;
    expect(markPrice({ index: P, depthUsd: D, skew: s }) > P).toBe(true);
    expect(markPrice({ index: P, depthUsd: D, skew: -s }) < P).toBe(true);
  });
  it("buys fill above index, sells fill below", () => {
    const st = { index: P, depthUsd: D, skew: 0n };
    const size = sizeForNotional(usd(100_000n), P);
    const buy = vammFill(st, size);
    const sell = vammFill(st, -size);
    expect(buy.fill > P).toBe(true);
    expect(sell.fill < P).toBe(true);
    expect(buy.quote > 0n && sell.quote < 0n).toBe(true);
  });
  it("price impact grows with size", () => {
    const st = { index: P, depthUsd: D, skew: 0n };
    const small = vammFill(st, sizeForNotional(usd(1_000n), P));
    const big = vammFill(st, sizeForNotional(usd(100_000n), P));
    expect(big.fill > small.fill).toBe(true);
  });
  it("$100k long on $40M depth costs ≈ 0.25% (D/(B0) analytic: Δ/B0 ≈ 0.0025)", () => {
    const st = { index: P, depthUsd: D, skew: 0n };
    const r = vammFill(st, sizeForNotional(usd(100_000n), P));
    const impactBps = ((r.fill - P) * BPS) / P;
    expect(impactBps >= 24n && impactBps <= 26n).toBe(true);
  });
  it("round trip at unchanged index costs the trader ≥ 0 and only rounding dust", () => {
    const st = { index: P, depthUsd: D, skew: 0n };
    const size = sizeForNotional(usd(50_000n), P);
    const open = vammFill(st, size);
    const close = vammFill({ ...st, skew: open.skewAfter }, -size);
    const net = open.quote + close.quote; // paid − received
    expect(net >= 0n).toBe(true);
    expect(net < 10n).toBe(true); // wei-level dust towards the vault
    expect(close.skewAfter).toBe(0n);
  });
  it("round trip is path independent across skew starting points", () => {
    for (const s0 of [-(10n ** 18n), 0n, 10n ** 18n]) {
      const st = { index: P, depthUsd: D, skew: s0 };
      const size = sizeForNotional(usd(10_000n), P);
      const a = vammFill(st, size);
      const b = vammFill({ ...st, skew: a.skewAfter }, -size);
      const net = a.quote + b.quote;
      expect(net >= 0n && net < 10n).toBe(true);
    }
  });
  it("rejects zero delta and exhausted base", () => {
    const st = { index: P, depthUsd: D, skew: 0n };
    expect(() => vammFill(st, 0n)).toThrow();
    const { B0 } = vammPoint(st);
    expect(() => vammFill(st, B0)).toThrow();
  });
});

describe("skew bound", () => {
  const st = { index: P, depthUsd: D, skew: 0n };
  const { B0 } = vammPoint(st);
  it("accepts small trades", () => {
    expect(checkSkew(st, sizeForNotional(usd(10n), P), limits).ok).toBe(true);
  });
  it("at default params the 300 bps premium bound binds first (~1.47% of B0)", () => {
    expect(checkSkew(st, (B0 * 145n) / 10_000n, limits).ok).toBe(true);
    const r = checkSkew(st, (B0 * 150n) / 10_000n, limits);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("premium");
  });
  it("skew bound: accepts 1.99% of B0, rejects 2.01% (premium bound relaxed)", () => {
    const loose = { maxSkewBps: 200n, maxPremiumBps: 1_000n };
    expect(checkSkew(st, (B0 * 199n) / 10_000n, loose).ok).toBe(true);
    const r = checkSkew(st, (B0 * 201n) / 10_000n, loose);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("skew");
  });
  it("skew-reducing trades always pass, even from beyond the bound", () => {
    const heavy = { ...st, skew: (B0 * 300n) / 10_000n };
    expect(checkSkew(heavy, -(10n ** 16n), limits)).toEqual({ ok: true, reducing: true });
    expect(checkSkew(heavy, 10n ** 16n, limits).ok).toBe(false);
  });
  it("premium bound can bind when skew bound is loose", () => {
    const r = checkSkew(st, (B0 * 200n) / 10_000n, { maxSkewBps: 500n, maxPremiumBps: 100n });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("premium");
  });
});

describe("fees", () => {
  it("fee rounds up", () => {
    expect(feeOnNotional(usd(1000n), 6n)).toBe(usd(1000n) * 6n / BPS);
    expect(feeOnNotional(1n, 6n)).toBe(1n);
  });
  it("tier discount bounded at 40%", () => {
    expect(discountedFeeBps(10n, 2_500n)).toBe(8n); // 7.5 → up
    expect(discountedFeeBps(10n, 9_000n)).toBe(6n);
    expect(discountedFeeBps(10n, -5n)).toBe(10n);
  });
  it("bucket split sums exactly", () => {
    const amt = 1_000_003n;
    const parts = splitFee(amt, [4_500n, 1_000n, 500n, 1_500n, 1_000n, 1_500n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(amt);
    expect(() => splitFee(amt, [5_000n, 4_000n])).toThrow();
  });
});

describe("pnl, profit cap, liquidation", () => {
  const margin = usd(1_000n);
  const lev = 10n;
  const size = sizeForNotional(margin * lev, P);
  it("pnl sign and rounding", () => {
    expect(pnlAt(size, P, P)).toBe(0n);
    expect(pnlAt(size, P, P + WAD) > 0n).toBe(true);
    expect(pnlAt(-size, P, P + WAD) < 0n).toBe(true);
    expect(pnlAt(-1n, 1n, 2n)).toBe(-1n); // tiny loss rounds up in magnitude
  });
  it("profit cap pays exactly 9× margin beyond the cap", () => {
    expect(capPnl(usd(50_000n), margin, 9n)).toBe(usd(9_000n));
    expect(capPnl(usd(500n), margin, 9n)).toBe(usd(500n));
    expect(capPnl(-usd(500n), margin, 9n)).toBe(-usd(500n));
  });
  it("min-hold clamp", () => {
    expect(clampMinHold(usd(5n), 0n, 30n, 60n)).toBe(0n);
    expect(clampMinHold(-usd(5n), 0n, 30n, 60n)).toBe(-usd(5n));
    expect(clampMinHold(usd(5n), 0n, 60n, 60n)).toBe(usd(5n));
  });
  for (const [kind, mmr, levX] of [["CRYPTO", 250n, 10n], ["EQUITY", 1_000n, 3n]] as const) {
    it(`${kind} long: liquidation flips at the computed price (within integer rounding of equity)`, () => {
      const sz = sizeForNotional(margin * levX, P);
      const pos = { size: sz, entry: P, margin };
      const lp = liquidationPrice(pos, mmr)!;
      const tol = (2n * WAD) / sz + 2n; // 2 wei of equity expressed in price wei
      expect(lp < P).toBe(true);
      expect(isLiquidatable(pos, lp + tol, mmr)).toBe(false);
      expect(isLiquidatable(pos, lp - tol, mmr)).toBe(true);
    });
    it(`${kind} short: liquidation flips at the computed price (within integer rounding of equity)`, () => {
      const sz = sizeForNotional(margin * levX, P);
      const pos = { size: -sz, entry: P, margin };
      const lp = liquidationPrice(pos, mmr)!;
      const tol = (2n * WAD) / sz + 2n;
      expect(lp > P).toBe(true);
      expect(isLiquidatable(pos, lp - tol, mmr)).toBe(false);
      expect(isLiquidatable(pos, lp + tol, mmr)).toBe(true);
    });
  }
  it("1× long with no owed can never be price-liquidated at mmr 0", () => {
    const pos = { size: sizeForNotional(margin, P), entry: P, margin };
    expect(liquidationPrice(pos, 0n)).toBeNull();
  });
  it("owed fees move the liquidation price towards entry", () => {
    const pos = { size, entry: P, margin };
    const a = liquidationPrice(pos, 250n)!;
    const b = liquidationPrice({ ...pos, owed: usd(100n) }, 250n)!;
    expect(b > a).toBe(true);
  });
  it("liquidation split: liquidator capped by equity, bad debt when negative", () => {
    const pos = { size, entry: P, margin };
    const lp = liquidationPrice(pos, 250n)!;
    const s1 = liquidationSplit(pos, lp, 50n);
    expect(s1.toLiquidator + s1.toVault).toBe(s1.equity > 0n ? s1.equity : 0n);
    const crash = liquidationSplit(pos, P / 2n, 50n);
    expect(crash.badDebt > 0n).toBe(true);
    expect(crash.toLiquidator).toBe(0n);
    expect(equityAt(pos, P)).toBe(margin);
    expect(notional(size, P, "down") <= margin * lev).toBe(true);
  });
});
