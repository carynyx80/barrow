/** Perp quotes from live index + @squawk/perps-math (exact spec §7.2 math). */
import { params } from "@squawk/config";
import { marketById } from "@squawk/config";
import {
  checkSkew, feeOnNotional, feedAnswerToPrice, formatFixed, liquidationPrice, mulDiv, notional, parseFixed,
  premiumBpsSigned, reservedProfit, sizeForNotional, vammFill, WAD,
} from "@squawk/perps-math";
import type { MarketView } from "./markets";

export interface PerpQuoteInput { side: "long" | "short"; sizeUsd: number; leverage: number }

const usd = (v: bigint) => formatFixed(v, 18, 2);
const px = (v: bigint) => formatFixed(v, 18, 6);

export function perpQuote(m: MarketView, q: PerpQuoteInput) {
  const cfg = marketById(m.id);
  if (!cfg) throw new Error("Unknown market");
  if (m.state === "GATED" || !m.indexRaw || m.decimals === null) {
    return { ok: false as const, market: m.id, state: m.state, reason: m.stateReason ?? "No live index price" };
  }
  const lev = params.leverage[cfg.kind];
  const warnings: string[] = [];
  if (q.leverage > lev.tier) {
    return { ok: false as const, market: m.id, state: m.state, reason: `Leverage ${q.leverage}× exceeds the ${cfg.kind} maximum of ${lev.tier}× (base ${lev.base}×, hard bound ${lev.hard}×)` };
  }
  if (q.leverage > lev.base) warnings.push(`Leverage above ${lev.base}× needs a $SQUAWK staking tier (max ${lev.tier}×).`);
  if (m.state !== "OPEN") warnings.push(`Market is ${m.state}${m.stateReason ? ` (${m.stateReason})` : ""}: new positions would be rejected.`);
  if (cfg.launch !== "stage2") warnings.push("Equity/ETF markets trade only while the feed is fresh and the stock oracle is not paused.");

  const P = feedAnswerToPrice(BigInt(m.indexRaw), m.decimals);
  const D = BigInt(cfg.depthUsd) * WAD;
  const sizeUsd = parseFixed(q.sizeUsd.toString());
  const size = sizeForNotional(sizeUsd, P);
  if (size === 0n) return { ok: false as const, market: m.id, state: m.state, reason: "Size too small" };
  const delta = q.side === "long" ? size : -size;
  // Estimate at S = 0; the server fills against the live net skew of open positions, so the real fill can differ slightly.
  const state = { index: P, depthUsd: D, skew: 0n };
  const fill = vammFill(state, delta);
  const bounds = checkSkew(state, delta, {
    maxSkewBps: BigInt(Math.round(params.maxSkewFrac.value * 10_000)),
    maxPremiumBps: BigInt(params.maxPremiumBps.value),
  });
  const feeBps = BigInt(cfg.kind === "CRYPTO" ? params.openFeeBpsCrypto.value : params.openFeeBpsEquity.value);
  const notionalAtFill = notional(size, fill.fill, "up");
  const fee = feeOnNotional(notionalAtFill, feeBps);
  const levX1e4 = BigInt(Math.round(q.leverage * 10_000));
  const margin = mulDiv(sizeUsd, 10_000n, levX1e4, "up");
  const mmrBps = BigInt(Math.round(lev.mmr * 10_000));
  const liq = liquidationPrice({ size: delta, entry: fill.fill, margin, owed: fee }, mmrBps);
  const cap = reservedProfit(margin, BigInt(params.profitCapMultiple.value));
  // Funding preview (spec §7.2): rate = clamp(fundingK × premium), fundingK = 1/8h, cap 0.1 %/h.
  const premSigned = premiumBpsSigned(fill.markAfter, P); // bps
  const perHourBps = Math.max(-10, Math.min(10, Number(premSigned) / 8));

  return {
    ok: true as const,
    venue: "perp" as const,
    market: m.id,
    state: m.state,
    side: q.side,
    index: px(P),
    indexAgeSec: m.ageSec,
    sizeUsd: usd(sizeUsd),
    sizeBase: formatFixed(size, 18, 8),
    leverage: q.leverage,
    marginUsd: usd(margin),
    estFill: px(fill.fill),
    markAfter: px(fill.markAfter),
    premiumBpsAfter: fill.premiumBpsAfter.toString(),
    withinSkewBounds: bounds.ok,
    ...(bounds.ok ? {} : { rejectReason: bounds.reason === "skew" ? "Exceeds max skew (2% of virtual depth)" : "Post-trade premium above 300 bps" }),
    openFeeBps: Number(feeBps),
    openFeeUsd: usd(fee),
    estFundingRatePerHourPct: (perHourBps / 100).toFixed(4),
    liquidationPrice: liq === null ? null : px(liq),
    maintenanceMarginPct: lev.mmr * 100,
    maxProfitUsd: usd(cap),
    maxPayoutUsd: usd(cap + margin),
    profitCap: `Max payout: ${params.profitCapMultiple.value + 1}× margin back (profit capped at ${params.profitCapMultiple.value}× margin)`,
    assumptions: [
      "Estimated at zero net skew; the Squawk engine fills against live skew. No borrow fee in the off-chain engine.",
      "PnL, equity and liquidation use the Chainlink index, never the vAMM mark.",
      "Open fee is counted against margin in the liquidation price (conservative).",
    ],
    warnings,
    notAdvice: "Not advice. Quotes are estimates from the live index; the Squawk engine fill is the source of truth.",
  };
}
