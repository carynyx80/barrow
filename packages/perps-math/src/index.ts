/**
 * @squawk/perps-math — bigint-only TypeScript twin of the perps math in spec §7.2.
 *
 * Fixed point:
 *  - prices: USD × 1e18 per 1 unit of base (Chainlink 8-dec answer × 1e10)
 *  - sizes:  base units × 1e18 (signed: + long / buy base, − short / sell base)
 *  - USD:    × 1e18 internally; converted to USDG (6 dec) only at the token boundary
 *  - bps:    integer basis points (1 bps = 1/10_000)
 *
 * Rounding (documented per mulDiv): losses up, gains down, fees up — always against the trader,
 * i.e. in favour of the vault.
 */

export const WAD = 10n ** 18n;
export const BPS = 10_000n;
export const FEED_TO_WAD = 10n ** 10n; // 8-dec feed answer → 1e18
export const USDG_SCALE = 10n ** 12n; // 1e18 USD → 6-dec USDG

export type Rounding = "down" | "up";

export class PerpsMathError extends Error {}

export const abs = (x: bigint): bigint => (x < 0n ? -x : x);
export const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);

/** floor/ceil(a*b/d) for non-negative a, b and positive d. */
export function mulDiv(a: bigint, b: bigint, d: bigint, rounding: Rounding = "down"): bigint {
  if (d <= 0n) throw new PerpsMathError("mulDiv: denominator must be > 0");
  if (a < 0n || b < 0n) throw new PerpsMathError("mulDiv: operands must be >= 0");
  const p = a * b;
  const q = p / d;
  if (rounding === "up" && q * d !== p) return q + 1n;
  return q;
}

/** Signed division with explicit direction towards −∞ ("down") or +∞ ("up"). */
export function divSigned(n: bigint, d: bigint, rounding: Rounding): bigint {
  if (d === 0n) throw new PerpsMathError("divSigned: division by zero");
  const q = n / d; // truncates towards zero
  if (q * d === n) return q;
  const negative = n < 0n !== d < 0n;
  if (rounding === "down") return negative ? q - 1n : q;
  return negative ? q : q + 1n;
}

/** Chainlink answer (default 8 dec) → 1e18 price. Rejects non-positive answers (oracle guard). */
export function feedAnswerToPrice(answer: bigint, feedDecimals = 8): bigint {
  if (answer <= 0n) throw new PerpsMathError("feed answer must be > 0");
  if (feedDecimals > 18) throw new PerpsMathError("feed decimals > 18 unsupported");
  return answer * 10n ** BigInt(18 - feedDecimals);
}

/** 1e18 USD → USDG raw (6 dec). Against the trader: what the trader pays rounds up, receives rounds down. */
export function usdToUsdg(usdWad: bigint, rounding: Rounding): bigint {
  if (usdWad < 0n) throw new PerpsMathError("usdToUsdg: negative amount");
  return mulDiv(usdWad, 1n, USDG_SCALE, rounding);
}
export const usdgToUsd = (usdg: bigint): bigint => usdg * USDG_SCALE;

// ───────────────────────────── vAMM ─────────────────────────────

export interface VammState {
  /** index price P (1e18) */
  index: bigint;
  /** virtual depth D (USD 1e18) */
  depthUsd: bigint;
  /** net skew S = OI_long − OI_short (base 1e18, signed) */
  skew: bigint;
}

export interface VammPoint {
  B0: bigint; // D / P (base 1e18)
  k: bigint; // B0 × D / 1e18  (= D²/P)
  B: bigint; // B0 − S
}

export function vammPoint({ index, depthUsd, skew }: VammState): VammPoint {
  if (index <= 0n) throw new PerpsMathError("index must be > 0");
  if (depthUsd <= 0n) throw new PerpsMathError("depth must be > 0");
  const B0 = mulDiv(depthUsd, WAD, index, "down");
  const k = mulDiv(B0, depthUsd, WAD, "down");
  const B = B0 - skew;
  if (B <= 0n) throw new PerpsMathError("skew exhausts virtual base");
  return { B0, k, B };
}

/** Mark M = k / B² (1e18 price). Rounded down (display value). */
export function markPrice(state: VammState): bigint {
  const { k, B } = vammPoint(state);
  return mulDiv(mulDiv(k, WAD, B, "down"), WAD, B, "down");
}

/** |M − P| / P in bps, rounded up (conservative for the premium bound). */
export function premiumBps(mark: bigint, index: bigint): bigint {
  if (index <= 0n) throw new PerpsMathError("index must be > 0");
  return mulDiv(abs(mark - index), BPS, index, "up");
}

/** Signed premium in bps ((M − P)/P), truncated towards zero. Positive = longs pay funding. */
export function premiumBpsSigned(mark: bigint, index: bigint): bigint {
  if (index <= 0n) throw new PerpsMathError("index must be > 0");
  return ((mark - index) * BPS) / index;
}

export interface FillResult {
  /** USD the trader pays (Δ>0, positive) or receives (Δ<0, negative), 1e18 */
  quote: bigint;
  /** average fill price, 1e18 */
  fill: bigint;
  /** post-trade mark, 1e18 */
  markAfter: bigint;
  /** post-trade |premium| in bps */
  premiumBpsAfter: bigint;
  /** post-trade skew */
  skewAfter: bigint;
}

/**
 * Fill for size Δ: quote = k/(B − Δ) − k/B, fill = quote/Δ.
 * Rounding against the trader: buys (Δ>0) pay rounded up; sells (Δ<0) receive rounded down.
 */
export function vammFill(state: VammState, delta: bigint): FillResult {
  if (delta === 0n) throw new PerpsMathError("delta must be non-zero");
  const { k, B } = vammPoint(state);
  const Bafter = B - delta;
  if (Bafter <= 0n) throw new PerpsMathError("trade exhausts virtual base");
  let quote: bigint;
  let fill: bigint;
  if (delta > 0n) {
    quote = mulDiv(k, WAD, Bafter, "up") - mulDiv(k, WAD, B, "down");
    fill = mulDiv(quote, WAD, delta, "up");
  } else {
    const received = mulDiv(k, WAD, B, "down") - mulDiv(k, WAD, Bafter, "up");
    quote = -received;
    fill = mulDiv(received, WAD, -delta, "down");
  }
  const after: VammState = { ...state, skew: state.skew + delta };
  const markAfter = markPrice(after);
  return { quote, fill, markAfter, premiumBpsAfter: premiumBps(markAfter, state.index), skewAfter: after.skew };
}

export interface SkewLimits {
  /** maxSkewFrac in bps of B0 (0.02 → 200) */
  maxSkewBps: bigint;
  /** max |premium| bps (300) */
  maxPremiumBps: bigint;
}

export type SkewCheck = { ok: true; reducing: boolean } | { ok: false; reason: "skew" | "premium"; reducing: false };

/**
 * Skew bound: reject if |S + Δ| > maxSkewFrac × B0 or post-trade premium > maxPremiumBps.
 * Trades that reduce |skew| always pass.
 */
export function checkSkew(state: VammState, delta: bigint, limits: SkewLimits): SkewCheck {
  const { B0 } = vammPoint(state);
  const after = state.skew + delta;
  const reducing = abs(after) < abs(state.skew);
  if (reducing) return { ok: true, reducing: true };
  const bound = mulDiv(limits.maxSkewBps, B0, BPS, "down");
  if (abs(after) > bound) return { ok: false, reason: "skew", reducing: false };
  const prem = premiumBps(markPrice({ ...state, skew: after }), state.index);
  if (prem > limits.maxPremiumBps) return { ok: false, reason: "premium", reducing: false };
  return { ok: true, reducing: false };
}

// ───────────────────────────── fees ─────────────────────────────

/** fee = notional × bps / 1e4, rounded up (fees up). */
export function feeOnNotional(notionalUsd: bigint, feeBps: bigint): bigint {
  if (notionalUsd < 0n || feeBps < 0n) throw new PerpsMathError("fee inputs must be >= 0");
  return mulDiv(notionalUsd, feeBps, BPS, "up");
}

/** Tier discount on a fee rate, bounded at 40% (4000 bps). Discounted rate rounded up. */
export const MAX_TIER_DISCOUNT_BPS = 4_000n;
export function discountedFeeBps(feeBps: bigint, discountBps: bigint): bigint {
  const d = min(max(discountBps, 0n), MAX_TIER_DISCOUNT_BPS);
  return mulDiv(feeBps, BPS - d, BPS, "up");
}

/** notional at price (USD 1e18) = |size| × price / 1e18. */
export function notional(size: bigint, price: bigint, rounding: Rounding = "up"): bigint {
  return mulDiv(abs(size), price, WAD, rounding);
}

/** Split an amount into buckets (bps summing to 10_000). Rounding dust goes to the last bucket, so Σ out = in exactly. */
export function splitFee(amount: bigint, bucketsBps: readonly bigint[]): bigint[] {
  const total = bucketsBps.reduce((a, b) => a + b, 0n);
  if (total !== BPS) throw new PerpsMathError("fee buckets must sum to 10000 bps");
  const out = bucketsBps.map((b) => mulDiv(amount, b, BPS, "down"));
  const dust = amount - out.reduce((a, b) => a + b, 0n);
  out[out.length - 1] += dust;
  return out;
}

// ───────────────────────────── PnL / liquidation ─────────────────────────────

/** PnL at index P for a signed size: size × (P − entry) / 1e18, rounded towards −∞ (gains down, losses up). */
export function pnlAt(size: bigint, entry: bigint, price: bigint): bigint {
  return divSigned(size * (price - entry), WAD, "down");
}

/** Profit cap: payout ≤ profitCapMultiple × margin. Losses are not capped. */
export function capPnl(pnl: bigint, marginUsd: bigint, profitCapMultiple: bigint): bigint {
  const cap = marginUsd * profitCapMultiple;
  return pnl > cap ? cap : pnl;
}
export const reservedProfit = (marginUsd: bigint, profitCapMultiple: bigint): bigint => marginUsd * profitCapMultiple;

/** Latency guard: closed within minHoldSec of opening → pnl = min(pnl, 0). */
export function clampMinHold(pnl: bigint, openedAt: bigint, closedAt: bigint, minHoldSec: bigint): bigint {
  return closedAt - openedAt < minHoldSec && pnl > 0n ? 0n : pnl;
}

export interface PositionLike {
  /** signed size, base 1e18 */
  size: bigint;
  /** entry price 1e18 */
  entry: bigint;
  /** margin USD 1e18 */
  margin: bigint;
  /** fees + funding + borrow owed by the trader, USD 1e18 */
  owed?: bigint;
}

/** equity = margin + pnl(P) − owed */
export function equityAt(pos: PositionLike, price: bigint): bigint {
  return pos.margin + pnlAt(pos.size, pos.entry, price) - (pos.owed ?? 0n);
}

/** Liquidatable iff equity < notional(P) × mmr. mmr in bps (2.5% → 250). Maintenance rounds up. */
export function isLiquidatable(pos: PositionLike, price: bigint, mmrBps: bigint): boolean {
  const maint = mulDiv(notional(pos.size, price, "up"), mmrBps, BPS, "up");
  return equityAt(pos, price) < maint;
}

/**
 * Liquidation price (equity = notional × mmr):
 *  long:  P = (size·E − (margin − owed)) / (size·(1 − mmr))
 *  short: P = ((margin − owed) + size·E) / (size·(1 + mmr))
 * Conservative: long rounds up, short rounds down (towards the entry).
 * Returns null for a long that price can never liquidate.
 */
export function liquidationPrice(pos: PositionLike, mmrBps: bigint): bigint | null {
  if (pos.size === 0n) return null;
  if (mmrBps < 0n || mmrBps >= BPS) throw new PerpsMathError("mmr out of range");
  const s = abs(pos.size);
  const m = pos.margin - (pos.owed ?? 0n);
  if (pos.size > 0n) {
    const num = s * pos.entry - m * WAD;
    if (num <= 0n) return null;
    return mulDiv(num, BPS, s * (BPS - mmrBps), "up");
  }
  const num = m * WAD + s * pos.entry;
  if (num <= 0n) return 0n;
  return mulDiv(num, BPS, s * (BPS + mmrBps), "down");
}

/** Liquidation split: liquidator gets min(liqFeeBps × notional, equity⁺); rest to vault; negative equity → bad debt. */
export function liquidationSplit(pos: PositionLike, price: bigint, liqFeeBps: bigint) {
  const eq = equityAt(pos, price);
  const fee = feeOnNotional(notional(pos.size, price, "down"), liqFeeBps);
  const positive = eq > 0n ? eq : 0n;
  const toLiquidator = min(fee, positive);
  return { equity: eq, toLiquidator, toVault: positive - toLiquidator, badDebt: eq < 0n ? -eq : 0n };
}

/** Size (base 1e18) for a USD notional at price, rounded down. */
export function sizeForNotional(notionalUsd: bigint, price: bigint): bigint {
  return mulDiv(notionalUsd, WAD, price, "down");
}

/** Parse a decimal string ("45011.17") into fixed point with `decimals` places (truncating extra digits). */
export function parseFixed(value: string, decimals = 18): bigint {
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) throw new PerpsMathError(`not a decimal: ${value}`);
  const frac = (m[3] ?? "").slice(0, decimals).padEnd(decimals, "0");
  const v = BigInt(m[2]) * 10n ** BigInt(decimals) + BigInt(frac || "0");
  return m[1] ? -v : v;
}

/** Format fixed point as a decimal string, trimming trailing zeros (truncates past maxFrac). */
export function formatFixed(value: bigint, decimals = 18, maxFrac = decimals): string {
  const neg = value < 0n;
  const v = neg ? -value : value;
  const base = 10n ** BigInt(decimals);
  const int = v / base;
  const frac = (v % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? "." + frac : ""}`;
}
