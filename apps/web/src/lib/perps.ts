// Local, display-only twin of the §7.2 math (floats, for the ticket preview).
// The on-chain contract and the bigint perps-math package are the source of truth.
import { params } from "@squawk/config";

export type Kind = "CRYPTO" | "EQUITY" | "ETF";
export type Side = "long" | "short";

export interface TicketInput {
  kind: Kind; index: number; depthUsd: number; side: Side; marginUsd: number; leverage: number; skewBase?: number;
}
export interface TicketQuote {
  notional: number; size: number; fill: number; premiumBps: number; mark: number;
  openFee: number; feeBps: number; liqPrice: number; liqDistancePct: number;
  maxPayout: number; capPrice: number; mmr: number; rejected: string | null;
}

export function quote(t: TicketInput): TicketQuote | null {
  const { index: P, depthUsd: D, marginUsd, leverage } = t;
  if (!(P > 0) || !(D > 0) || !(marginUsd > 0) || !(leverage > 0)) return null;
  const S = t.skewBase ?? 0;
  const B0 = D / P;
  const k = (D * D) / P;
  const B = B0 - S;
  const notional = marginUsd * leverage;
  const sizeAbs = notional / P;
  const delta = t.side === "long" ? sizeAbs : -sizeAbs;
  const q = k / (B - delta) - k / B; // quote paid (long) / received (short, negative delta → negative quote)
  const fill = q / delta;
  const Bpost = B - delta;
  const mark = k / (Bpost * Bpost);
  const premiumBps = ((mark - P) / P) * 10_000;
  const feeBps = t.kind === "CRYPTO" ? params.openFeeBpsCrypto.value : params.openFeeBpsEquity.value;
  const openFee = (Math.abs(q) * feeBps) / 10_000;
  const mmr = params.leverage[t.kind].mmr;
  const eq0 = marginUsd - openFee;
  // equity(P') = eq0 + dir*size*(P' - fill); liquidatable when equity < mmr * size * P'
  let liqPrice: number;
  if (t.side === "long") liqPrice = (sizeAbs * fill - eq0) / (sizeAbs * (1 - mmr));
  else liqPrice = (eq0 + sizeAbs * fill) / (sizeAbs * (1 + mmr));
  liqPrice = Math.max(0, liqPrice);
  const liqDistancePct = (Math.abs(liqPrice - P) / P) * 100;
  const cap = params.profitCapMultiple.value * marginUsd;
  const capPrice = t.side === "long" ? fill + cap / sizeAbs : Math.max(0, fill - cap / sizeAbs);
  let rejected: string | null = null;
  if (Math.abs(S + delta) > params.maxSkewFrac.value * B0) rejected = "Size exceeds the market's skew bound";
  else if (Math.abs(premiumBps) > params.maxPremiumBps.value) rejected = "Price impact above the premium bound";
  return {
    notional, size: sizeAbs, fill, premiumBps, mark, openFee, feeBps, liqPrice, liqDistancePct,
    maxPayout: marginUsd + cap, capPrice, mmr, rejected,
  };
}

export const maxSizeUsdAtZeroSkew = (depthUsd: number) => params.maxSkewFrac.value * depthUsd;
