// Ticket preview built on @squawk/perps-math (bigint, the same fixed-point rules as SquawkPerps.open):
//   size = sizeUsd × 1e18 / P; fill from the vAMM; open fee = ceil(q × feeBps / 1e4) in USDG (rounded up);
//   margin after fees backs the position; reserved profit = marginNet × profitCapMultiple;
//   liquidation when equity < notional × mmr at the index.
import { params } from "@squawk/config";
import {
  WAD, BPS, abs, checkSkew, feeOnNotional, feedAnswerToPrice, formatFixed, liquidationPrice, parseFixed,
  sizeForNotional, usdToUsdg, usdgToUsd, vammFill, PerpsMathError,
} from "@squawk/perps-math";

export type Kind = "CRYPTO" | "EQUITY" | "ETF";
export type Side = "long" | "short";

export interface TicketInput {
  kind: Kind;
  /** live index: raw feed answer + decimals (preferred) or a decimal string */
  indexRaw?: string | null;
  decimals?: number | null;
  index?: string | null;
  depthUsd: number;
  side: Side;
  /** margin in USDG as typed ("100.5") */
  margin: string;
  leverage: number;
  /** current net skew, base 1e18 (0 until the contracts are live) */
  skew?: bigint;
}

/** Exact bigint values plus display numbers derived from them. */
export interface TicketQuote {
  raw: {
    index: bigint; sizeUsd: bigint; size: bigint; quote: bigint; fill: bigint; markAfter: bigint;
    openFeeUsdg: bigint; marginUsdg: bigint; marginNetUsdg: bigint; reservedUsd: bigint;
    liqPrice: bigint | null; capPrice: bigint;
  };
  notional: number; size: number; fill: number; mark: number; premiumBps: number;
  openFee: number; feeBps: number; marginNet: number;
  liqPrice: number | null; liqDistancePct: number | null;
  maxGain: number; maxPayout: number; capPrice: number; mmr: number;
  rejected: string | null;
}

const toNum = (v: bigint, dec = 18) => Number(formatFixed(v, dec, Math.min(dec, 10)));
const USDG_DEC = 6;

export const feeBpsFor = (kind: Kind) => (kind === "CRYPTO" ? params.openFeeBpsCrypto.value : params.openFeeBpsEquity.value);

export function indexToWad(t: Pick<TicketInput, "indexRaw" | "decimals" | "index">): bigint | null {
  try {
    if (t.indexRaw && t.decimals != null) return feedAnswerToPrice(BigInt(t.indexRaw), t.decimals);
    if (t.index) return parseFixed(t.index, 18);
  } catch { /* fall through */ }
  return null;
}

export function quote(t: TicketInput): TicketQuote | null {
  const index = indexToWad(t);
  if (!index || index <= 0n) return null;
  if (!/^\d+(\.\d+)?$/.test(t.margin.trim())) return null;
  const marginUsdg = parseFixed(t.margin.trim(), USDG_DEC);
  if (marginUsdg <= 0n || !(t.leverage >= 1)) return null;
  const lev = BigInt(Math.floor(t.leverage));
  const depthUsd = parseFixed(String(t.depthUsd), 18);
  const skew = t.skew ?? 0n;
  const state = { index, depthUsd, skew };
  const feeBps = feeBpsFor(t.kind);
  const mmrBps = BigInt(Math.round(params.leverage[t.kind].mmr * 10_000));
  const maxLev = BigInt(params.leverage[t.kind].base);
  const capMult = BigInt(params.profitCapMultiple.value);

  // Leverage is notional over margin AFTER the open fee, as the contract checks it
  // (q ≤ marginNet × maxLeverage). Start at margin × L and shrink until the fill fits.
  const marginUsd = usdgToUsd(marginUsdg);
  let sizeUsd = marginUsd * lev;
  let size = 0n, delta = 0n, q = 0n, openFeeUsdg = 0n, marginNetUsdg = 0n, marginNetUsd = 0n;
  let fr: ReturnType<typeof vammFill> | null = null;
  for (let i = 0; i < 6; i++) {
    size = sizeForNotional(sizeUsd, index);
    if (size === 0n) return null;
    delta = t.side === "long" ? size : -size;
    try { fr = vammFill(state, delta); } catch (e) {
      if (e instanceof PerpsMathError) return null;
      throw e;
    }
    q = abs(fr.quote);
    openFeeUsdg = usdToUsdg(feeOnNotional(q, BigInt(feeBps)), "up");
    marginNetUsdg = marginUsdg > openFeeUsdg ? marginUsdg - openFeeUsdg : 0n;
    marginNetUsd = usdgToUsd(marginNetUsdg);
    const limit = marginNetUsd * lev;
    if (q <= limit || limit === 0n) break;
    sizeUsd = (sizeUsd * limit) / q; // rounds down, converges in 1–3 steps
  }
  if (!fr) return null;

  let rejected: string | null = null;
  const bounds = checkSkew(state, delta, {
    maxSkewBps: BigInt(Math.round(params.maxSkewFrac.value * 10_000)),
    maxPremiumBps: BigInt(params.maxPremiumBps.value),
  });
  if (!bounds.ok) rejected = bounds.reason === "skew" ? "Size exceeds the market's skew bound" : "Price impact above the premium bound";
  if (marginUsdg <= openFeeUsdg) rejected ??= "Margin does not cover the open fee";
  if (lev > maxLev || q > marginNetUsd * maxLev) rejected ??= `Above the ${maxLev}× leverage cap`;
  const reservedUsd = marginNetUsd * capMult;

  const liq = marginNetUsdg > 0n ? liquidationPrice({ size: delta, entry: fr.fill, margin: marginNetUsd }, mmrBps) : null;
  const capMove = (reservedUsd * WAD + size - 1n) / size; // price move that reaches the cap, rounded up
  const capPrice = t.side === "long" ? fr.fill + capMove : fr.fill > capMove ? fr.fill - capMove : 0n;

  const indexN = toNum(index);
  const liqN = liq === null ? null : toNum(liq);
  return {
    raw: {
      index, sizeUsd, size, quote: fr.quote, fill: fr.fill, markAfter: fr.markAfter,
      openFeeUsdg, marginUsdg, marginNetUsdg, reservedUsd, liqPrice: liq, capPrice,
    },
    notional: toNum(sizeUsd),
    size: toNum(size),
    fill: toNum(fr.fill),
    mark: toNum(fr.markAfter),
    // signed premium in bps with 2 decimals (premiumBpsSigned × 100, truncated toward zero)
    premiumBps: Number(((fr.markAfter - index) * BPS * 100n) / index) / 100,
    openFee: toNum(openFeeUsdg, USDG_DEC),
    feeBps,
    marginNet: toNum(marginNetUsdg, USDG_DEC),
    liqPrice: liqN,
    liqDistancePct: liqN === null ? null : (Math.abs(liqN - indexN) / indexN) * 100,
    maxGain: toNum(reservedUsd),
    maxPayout: toNum(marginNetUsd + reservedUsd),
    capPrice: toNum(capPrice),
    mmr: Number(mmrBps) / 10_000,
    rejected,
  };
}

export const maxSizeUsdAtZeroSkew = (depthUsd: number) => params.maxSkewFrac.value * depthUsd;
