/**
 * Off-chain perps engine (spec §7.2 math via @squawk/perps-math, contract docs/api-contract-offchain.md).
 * Every money move goes through ledger.post inside a transaction that first takes the house lock,
 * so reserve checks, skew, OI caps and balances are evaluated and applied atomically.
 */
import { marketById, params, type MarketKind } from "@squawk/config";
import {
  abs, BPS, checkSkew, divSigned, feeOnNotional, formatFixed, liquidationPrice, mulDiv, notional, pnlAt,
  premiumBpsSigned, markPrice, sizeForNotional, splitFee, USDG_SCALE, vammFill, WAD,
} from "@squawk/perps-math";
import type { Actor } from "./apikeys";
import { keyOrderLimit } from "./apikeys";
import { db } from "./db";
import { ApiError } from "./gangs";
import { houseFigures, MAX_UTILISATION_BPS, setPositivePnl } from "./house";
import { hub } from "./hub";
import { balanceOf, ESCROW, fmt, HOUSE, lockHouse, post, toMicro, withTx, type Tx } from "./ledger";
import { logger } from "./log";
import { quoteOf, type EngineQuote } from "./prices";

// ───────────────────────── parameters ─────────────────────────
export const MIN_MARGIN = 1_000_000n; // 1 USDG
export const MIN_COPY_NOTIONAL = BigInt(params.minCopyUsd.value) * 1_000_000n;
export const COPY_WINDOW_SEC = params.copyWindowSec.value;
export const CALLER_MIN_HOLD_SEC = params.callerMinHoldSec.value;
export const CALLER_PAYOUT_DELAY_SEC = 24 * 3600;
export const MIN_HOLD_SEC = params.minHoldSec.value;
export const PROFIT_CAP = BigInt(params.profitCapMultiple.value);
const MAX_SKEW_BPS = BigInt(Math.round(params.maxSkewFrac.value * 10_000));
const MAX_PREMIUM_BPS = BigInt(params.maxPremiumBps.value);
const COPY_FEE_BPS = BigInt(params.copyFeeBps.value);
const LIQ_FEE_BPS = BigInt(params.liqFeeBps.value);
const DEFAULT_SLIPPAGE_BPS = 100;
/** Funding: rate per hour = premium / 8 (i.e. the premium is paid over 8 h), capped at ±10 bps/h (≈0.1 %/h). */
const FUNDING_PREMIUM_HOURS = 8n;
const MAX_FUNDING_BPS_H = 10n;
/** COPY bucket §10.2: caller 45 %, gang owner 10 %, house the rest (insurance, buyback, stakers, treasury are all house off-chain). */
const COPY_SPLIT = [4_500n, 1_000n, 4_500n] as const;
/** OI caps per market per side, bps of free reserves; per account per market 2 %. */
const COMMODITY = new Set(["SILVER-USD", "OIL-USD"]);
const oiCapBps = (id: string, kind: MarketKind) => (kind === "CRYPTO" ? 2_500n : COMMODITY.has(id) ? 500n : 800n);
const ACCOUNT_OI_CAP_BPS = 200n;

export const openFeeBps = (kind: MarketKind) => BigInt(kind === "CRYPTO" ? params.openFeeBpsCrypto.value : params.openFeeBpsEquity.value);
export const mmrBps = (kind: MarketKind) => BigInt(Math.round(params.leverage[kind].mmr * 10_000));
export const baseMaxLeverage = (kind: MarketKind) => params.leverage[kind].base;

// ───────────────────────── units ─────────────────────────
/** USD 1e18 → micro, signed, rounded towards −∞ (gains down, losses up). */
export const wadToMicroDown = (v: bigint) => divSigned(v, USDG_SCALE, "down");
/** USD 1e18 → micro, signed, rounded towards +∞ (what the trader owes rounds up). */
export const wadToMicroUp = (v: bigint) => divSigned(v, USDG_SCALE, "up");
export const microToWad = (v: bigint) => v * USDG_SCALE;
const price = (p: bigint | null) => (p === null ? null : formatFixed(p, 18, 8));
const LEV_SCALE = 10_000n;
const levToScaled = (lev: number) => BigInt(Math.round(lev * 10_000));

// ───────────────────────── rows ─────────────────────────
export interface PositionRow {
  id: string; owner: string; market_id: string; side: "long" | "short"; spot: boolean; kind: "own" | "copy" | "fade";
  size: string; entry: string; margin: string; leverage: string; notional_open: string; reserved_profit: string; funding_entry: string;
  open_fee: string; fees_paid: string; copy_fee: string; realized_pnl: string | null; close_price: string | null; call_id: string | null; api_key_id: string | null;
  status: "open" | "closed" | "liquidated"; opened_at: Date; closed_at: Date | null;
}

export interface CallRow {
  id: string; gang_id: string; caller: string; market_id: string; side: "long" | "short"; leverage: string; size_usd: string;
  caller_fill: string; index_at_post: string; caller_position_id: string | null; posted_at: Date; window_ends: Date;
  copies: number; fades: number; caller_exited_early: boolean;
}

async function fundingIndex(marketId: string, c?: Tx): Promise<bigint> {
  const r = await (c ?? db()).query<{ funding_index: string }>("SELECT funding_index FROM market_state WHERE market_id = $1", [marketId]);
  return r.rows[0] ? BigInt(r.rows[0].funding_index) : 0n;
}
async function fundingRateBpsH(marketId: string): Promise<string> {
  const r = await db().query<{ funding_rate_bps_h: string }>("SELECT funding_rate_bps_h FROM market_state WHERE market_id = $1", [marketId]);
  return r.rows[0]?.funding_rate_bps_h ?? "0";
}

/** Net skew S = Σ signed size of open positions in the market (base 1e18). */
export async function netSkew(marketId: string, c?: Tx): Promise<bigint> {
  const r = await (c ?? db()).query<{ s: string }>("SELECT COALESCE(sum(size), 0)::text AS s FROM positions WHERE market_id = $1 AND status = 'open'", [marketId]);
  return BigInt(r.rows[0].s);
}

/** Funding owed by the trader for a signed size since fEntry (USD 1e18, positive = trader pays). */
export const fundingOwedWad = (size: bigint, fEntry: bigint, fNow: bigint) => divSigned(size * (fNow - fEntry), WAD, "up");

export interface PositionView {
  id: string; marketId: string; side: "long" | "short"; spot: boolean; size: string; entry: string; margin: string; leverage: number;
  notional: string; liqPrice: string | null; pnl: string | null; fundingOwed: string; reservedProfit: string; openedAt: string;
  closedAt: string | null; status: PositionRow["status"]; callId: string | null; kind: PositionRow["kind"]; realizedPnl: string | null;
  closePrice: string | null; viaApiKey: boolean; owner: string;
}

/** Unrealised PnL at index, capped at reserved profit, micro (null without a price). */
export function unrealised(row: PositionRow, p: bigint | null): bigint | null {
  if (p === null) return null;
  const v = wadToMicroDown(pnlAt(BigInt(row.size), BigInt(row.entry), p));
  const cap = BigInt(row.reserved_profit);
  return v > cap ? cap : v;
}

export function viewPosition(row: PositionRow, q: EngineQuote | null, fNow: bigint): PositionView {
  const size = BigInt(row.size);
  const entry = BigInt(row.entry);
  const margin = BigInt(row.margin);
  const open = row.status === "open";
  const owedWad = open ? fundingOwedWad(size, BigInt(row.funding_entry), fNow) : 0n;
  const p = q?.price ?? null;
  const kind = marketById(row.market_id)?.kind ?? "CRYPTO";
  let liq: bigint | null = null;
  if (open && !row.spot) {
    try {
      liq = liquidationPrice({ size, entry, margin: microToWad(margin), owed: owedWad }, mmrBps(kind));
    } catch {
      liq = null;
    }
  }
  return {
    id: String(row.id), owner: row.owner, marketId: row.market_id, side: row.side, spot: row.spot, kind: row.kind,
    size: formatFixed(abs(size), 18, 10), entry: price(entry)!, margin: fmt(margin), leverage: Number(row.leverage),
    notional: open && p !== null ? fmt(wadToMicroDown(notional(size, p, "down"))) : fmt(BigInt(row.notional_open)),
    liqPrice: price(liq), pnl: open ? (() => { const u = unrealised(row, p); return u === null ? null : fmt(u); })() : null,
    fundingOwed: fmt(wadToMicroUp(owedWad)), reservedProfit: fmt(BigInt(row.reserved_profit)),
    openedAt: row.opened_at.toISOString(), closedAt: row.closed_at?.toISOString() ?? null, status: row.status,
    callId: row.call_id, realizedPnl: row.realized_pnl === null ? null : fmt(BigInt(row.realized_pnl)),
    closePrice: row.close_price ? price(BigInt(row.close_price)) : null, viaApiKey: row.api_key_id !== null,
  };
}

async function viewRows(rows: PositionRow[]): Promise<PositionView[]> {
  const ids = [...new Set(rows.map((r) => r.market_id))];
  const quotes = new Map<string, EngineQuote | null>();
  const fidx = new Map<string, bigint>();
  await Promise.all(ids.map(async (id) => {
    quotes.set(id, await quoteOf(id).catch(() => null));
    fidx.set(id, await fundingIndex(id));
  }));
  return rows.map((r) => viewPosition(r, quotes.get(r.market_id) ?? null, fidx.get(r.market_id) ?? 0n));
}

export async function listPositions(owner: string, status: "open" | "closed" | "all"): Promise<PositionView[]> {
  const where = status === "open" ? "AND status = 'open'" : status === "closed" ? "AND status <> 'open'" : "";
  const r = await db().query<PositionRow>(`SELECT * FROM positions WHERE owner = $1 ${where} ORDER BY id DESC LIMIT 200`, [owner]);
  return viewRows(r.rows);
}

export async function getPositionView(id: string): Promise<PositionView | null> {
  const r = await db().query<PositionRow>("SELECT * FROM positions WHERE id = $1", [id]);
  return r.rows[0] ? (await viewRows([r.rows[0]]))[0] : null;
}

// ───────────────────────── calls view ─────────────────────────
export const sizeBucket = (micro: bigint) =>
  micro < 100_000_000n ? "<$100" : micro < 1_000_000_000n ? "$100 to $1k" : micro < 10_000_000_000n ? "$1k to $10k" : ">$10k";

export async function viewCall(row: CallRow, handles?: Map<string, string | null>, q?: EngineQuote | null) {
  let handle = handles?.get(row.caller);
  if (handle === undefined) {
    const h = await db().query<{ handle: string | null }>("SELECT handle FROM users WHERE address = $1", [row.caller]);
    handle = h.rows[0]?.handle ?? null;
  }
  const quote = q === undefined ? await quoteOf(row.market_id).catch(() => null) : q;
  return {
    id: row.id, gangId: row.gang_id, caller: { address: row.caller, handle }, marketId: row.market_id, side: row.side,
    leverage: Number(row.leverage), sizeBucket: sizeBucket(BigInt(row.size_usd)), sizeUsd: fmt(BigInt(row.size_usd)),
    callerFill: price(BigInt(row.caller_fill)), indexAtPost: price(BigInt(row.index_at_post)), indexNow: price(quote?.price ?? null),
    postedAt: row.posted_at.toISOString(), windowEnds: row.window_ends.toISOString(), copies: row.copies, fades: row.fades,
    callerExitedEarly: row.caller_exited_early, status: row.window_ends.getTime() > Date.now() ? ("open" as const) : ("closed" as const),
  };
}

// ───────────────────────── open ─────────────────────────
export interface OrderInput {
  marketId: string;
  side: "long" | "short";
  marginUsd: string | number;
  leverage: number;
  maxSlippageBps?: number;
  callId?: string;
  kind?: "copy" | "fade";
  postToGangId?: string;
  spot?: boolean;
}

const bad = (code: string, message: string, status = 400) => new ApiError(status, code, message);

/** Daily loss used by an API key today (UTC): realised losses + fees of its positions + unrealised losses of its open ones. */
export async function keyDailyLoss(keyId: string, c?: Tx): Promise<bigint> {
  const r = await (c ?? db()).query<PositionRow>(
    "SELECT * FROM positions WHERE api_key_id = $1 AND (status = 'open' OR closed_at >= date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc')",
    [keyId],
  );
  let loss = 0n;
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  for (const p of r.rows) {
    const openedToday = p.opened_at.getTime() >= dayStart.getTime();
    if (openedToday) loss += BigInt(p.open_fee);
    if (p.status === "open") {
      const q = await quoteOf(p.market_id).catch(() => null);
      const u = unrealised(p, q?.price ?? null);
      if (u !== null && u < 0n) loss += -u;
    } else if (p.realized_pnl !== null && BigInt(p.realized_pnl) < 0n) {
      loss += -BigInt(p.realized_pnl);
    }
  }
  return loss;
}

export async function openOrder(actor: Actor, input: OrderInput) {
  const cfg = marketById(input.marketId);
  if (!cfg) throw bad("bad-market", "Unknown market.");
  const marketId = cfg.id;
  const spot = input.spot === true;
  const kind: "own" | "copy" | "fade" = input.callId ? (input.kind ?? "copy") : "own";
  if (!input.callId && input.kind) throw bad("bad-request", "kind copy/fade needs a callId.");
  if (input.callId && input.postToGangId) throw bad("bad-request", "A copy or fade can't post a new call.");
  if (spot && (input.side !== "long" || input.leverage !== 1)) throw bad("bad-request", "Spot is a 1× long (synthetic).");
  if (spot && input.callId) throw bad("bad-request", "Spot orders can't copy or fade calls.");
  if (!Number.isFinite(input.leverage) || input.leverage < 1) throw bad("bad-leverage", "Leverage must be ≥ 1.");
  const maxLev = spot ? 1 : baseMaxLeverage(cfg.kind);
  if (input.leverage > maxLev) throw bad("bad-leverage", `Max leverage for ${cfg.kind} is ${maxLev}×.`);
  const margin = toMicro(input.marginUsd);
  if (margin < MIN_MARGIN) throw bad("bad-amount", "Minimum margin is 1 USDG.");
  const levScaled = levToScaled(input.leverage);
  const notionalMicro = (margin * levScaled) / LEV_SCALE;

  // API key scope
  if (actor.key) {
    const k = actor.key;
    if (k.markets && !k.markets.includes(marketId)) throw bad("key-scope", `This API key is not allowed to trade ${marketId}.`, 403);
    if (input.leverage > k.maxLeverage) throw bad("key-scope", `This API key allows at most ${k.maxLeverage}× leverage.`, 403);
    if (notionalMicro > k.maxOrderUsd) throw bad("key-scope", `This API key allows orders up to $${fmt(k.maxOrderUsd)} notional.`, 403);
    const lim = keyOrderLimit.take(k.id);
    if (!lim.ok) throw bad("rate-limited", `API key order limit: 30 orders/hour. Retry in ${lim.retryAfterSec}s.`, 429);
  }

  const q = await quoteOf(marketId);
  if (!q || q.launch === "gated" || q.state === "GATED") throw bad("market-gated", "This market is not tradable (no verified price feed).");
  if (q.state !== "OPEN") throw bad("market-not-open", `Market is ${q.state}${q.stateReason ? `: ${q.stateReason}` : ""}. Only closes are allowed.`);
  if (q.price === null) throw bad("no-price", "No fresh index price.");
  const P = q.price;

  const result = await withTx(async (c) => {
    await lockHouse(c);

    if (actor.key) {
      const used = await keyDailyLoss(actor.key.id, c);
      if (used >= actor.key.maxDailyLossUsd) throw bad("key-daily-loss", `This API key hit its daily loss cap ($${fmt(actor.key.maxDailyLossUsd)}). Closes still work.`, 403);
    }

    // Copy / fade
    let call: CallRow | null = null;
    let gangOwner: string | null = null;
    if (input.callId) {
      if (!/^[0-9a-f-]{36}$/i.test(input.callId)) throw bad("not-found", "Unknown call.", 404);
      const cr = await c.query<CallRow & { now: Date }>("SELECT calls.*, now() AS now FROM calls WHERE id = $1 FOR UPDATE", [input.callId]);
      call = cr.rows[0] ?? null;
      if (!call) throw bad("not-found", "Unknown call.", 404);
      if ((cr.rows[0].now as Date).getTime() > call.window_ends.getTime()) throw bad("window-closed", "The copy window for this call has closed.");
      if (call.caller === actor.address) throw bad("self-copy", "You can't copy or fade your own call.");
      if (call.market_id !== marketId) throw bad("bad-request", "Market does not match the call.");
      const want = kind === "copy" ? call.side : call.side === "long" ? "short" : "long";
      if (input.side !== want) throw bad("bad-request", `A ${kind} of this call must be ${want}.`);
      if (notionalMicro < MIN_COPY_NOTIONAL) throw bad("too-small", `Copies and fades need at least $${fmt(MIN_COPY_NOTIONAL)} notional.`);
      const g = await c.query<{ owner: string | null }>("SELECT owner FROM gangs WHERE id = $1", [call.gang_id]);
      gangOwner = g.rows[0]?.owner ?? null;
    }

    // Fees (on notional, rounded up)
    const notionalWad = microToWad(notionalMicro);
    const openFee = wadToMicroUp(feeOnNotional(notionalWad, openFeeBps(cfg.kind)));
    const copyFee = call ? wadToMicroUp(feeOnNotional(notionalWad, COPY_FEE_BPS)) : 0n;
    const posMargin = margin - openFee - copyFee;
    if (posMargin <= 0n) throw bad("bad-amount", "Margin does not cover fees.");
    const reserved = posMargin * PROFIT_CAP;

    // vAMM fill with skew from open positions
    const skew = await netSkew(marketId, c);
    const base = sizeForNotional(notionalWad, P);
    if (base <= 0n) throw bad("bad-amount", "Order too small.");
    const delta = input.side === "long" ? base : -base;
    const state = { index: P, depthUsd: q.depthUsd, skew };
    const sk = checkSkew(state, delta, { maxSkewBps: MAX_SKEW_BPS, maxPremiumBps: MAX_PREMIUM_BPS });
    if (!sk.ok) throw bad("skew", sk.reason === "skew" ? "Market skew limit reached on this side. Try a smaller size or the other side." : "Premium limit reached on this side.");
    const fill = vammFill(state, delta);
    const slip = mulDiv(abs(fill.fill - P), BPS, P, "up");
    const maxSlip = BigInt(Math.max(0, Math.min(1_000, Math.floor(input.maxSlippageBps ?? DEFAULT_SLIPPAGE_BPS))));
    if (slip > maxSlip) throw bad("slippage", `Fill would be ${slip} bps from index (max ${maxSlip}).`);

    // House solvency + OI caps
    const h = await houseFigures(c);
    const usable = h.freeReserves > 0n ? (h.freeReserves * MAX_UTILISATION_BPS) / BPS : 0n;
    if (h.freeReserves <= 0n || h.reservedProfit + reserved > usable) {
      throw bad("house-reserves", "House reserves too low to back this position's max payout right now. Try a smaller size later.");
    }
    const free = h.freeReserves;
    const sideOi = await c.query<{ s: string }>(
      "SELECT COALESCE(sum(abs(size)), 0)::text AS s FROM positions WHERE market_id = $1 AND status = 'open' AND side = $2",
      [marketId, input.side],
    );
    const sideOiMicro = wadToMicroUp(notional(BigInt(sideOi.rows[0].s), P, "up")) + notionalMicro;
    if (sideOiMicro > (free * oiCapBps(marketId, cfg.kind)) / BPS) throw bad("oi-cap", `Open interest cap reached for ${marketId} ${input.side}s.`);
    const acctOi = await c.query<{ s: string }>(
      "SELECT COALESCE(sum(abs(size)), 0)::text AS s FROM positions WHERE market_id = $1 AND status = 'open' AND owner = $2",
      [marketId, actor.address],
    );
    const acctOiMicro = wadToMicroUp(notional(BigInt(acctOi.rows[0].s), P, "up")) + notionalMicro;
    if (acctOiMicro > (free * ACCOUNT_OI_CAP_BPS) / BPS) throw bad("oi-cap", `Per-account open interest cap reached for ${marketId}.`);

    // Market funding index (row lock serialises with the funding tick)
    await c.query("INSERT INTO market_state (market_id) VALUES ($1) ON CONFLICT DO NOTHING", [marketId]);
    const fr = await c.query<{ funding_index: string }>("SELECT funding_index FROM market_state WHERE market_id = $1 FOR UPDATE", [marketId]);
    const fEntry = BigInt(fr.rows[0].funding_index);

    await c.query("INSERT INTO users (address) VALUES ($1) ON CONFLICT DO NOTHING", [actor.address]);
    const pr = await c.query<PositionRow>(
      `INSERT INTO positions (owner, market_id, side, spot, kind, size, entry, margin, leverage, notional_open, reserved_profit, funding_entry,
                              open_fee, fees_paid, call_id, api_key_id, copy_fee)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14,$15,$16) RETURNING *`,
      [actor.address, marketId, input.side, spot, kind, delta.toString(), fill.fill.toString(), posMargin.toString(), input.leverage,
        notionalMicro.toString(), reserved.toString(), fEntry.toString(), (openFee + copyFee).toString(), call?.id ?? null, actor.key?.id ?? null, copyFee.toString()],
    );
    const pos = pr.rows[0];

    // Ledger: margin to held, fees out
    const entries = [
      { account: actor.address, bucket: "available" as const, delta: -margin },
      { account: actor.address, bucket: "held" as const, delta: posMargin },
      { account: HOUSE, delta: openFee },
    ];
    let callerPayout = 0n;
    if (call) {
      const [toCaller, toGang, toHouse] = splitFee(copyFee, COPY_SPLIT);
      callerPayout = toCaller;
      entries.push({ account: gangOwner ?? HOUSE, bucket: "available", delta: toGang });
      entries.push({ account: HOUSE, bucket: "available", delta: toHouse });
      if (call.caller_exited_early) entries.push({ account: HOUSE, bucket: "available", delta: toCaller });
      else entries.push({ account: ESCROW, bucket: "available", delta: toCaller });
    }
    await post(c, call ? kind : "open", `position:${pos.id}`, entries);
    if (call && callerPayout > 0n) {
      await c.query(
        `INSERT INTO caller_payouts (call_id, caller, position_id, amount, release_at, status, settled_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5), $6, $7)`,
        [call.id, call.caller, pos.id, callerPayout.toString(), CALLER_PAYOUT_DELAY_SEC, call.caller_exited_early ? "forfeited" : "escrowed",
          call.caller_exited_early ? new Date() : null],
      );
    }
    let updatedCall: CallRow | null = null;
    if (call) {
      const u = await c.query<CallRow>(`UPDATE calls SET ${kind === "copy" ? "copies = copies + 1" : "fades = fades + 1"} WHERE id = $1 RETURNING *`, [call.id]);
      updatedCall = u.rows[0];
    }

    // Post a new call
    let newCall: CallRow | null = null;
    let gangPublic = false;
    if (input.postToGangId) {
      if (spot) throw bad("bad-request", "Calls are perp trades; spot orders can't post a call.");
      if (!/^[0-9a-f-]{36}$/i.test(input.postToGangId)) throw bad("not-found", "Gang not found.", 404);
      const g = await c.query<{ id: string; visibility: string }>("SELECT id, visibility FROM gangs WHERE id = $1", [input.postToGangId]);
      if (!g.rows[0]) throw bad("not-found", "Gang not found.", 404);
      gangPublic = g.rows[0].visibility === "PUBLIC";
      if (!gangPublic) {
        const m = await c.query("SELECT 1 FROM gang_members WHERE gang_id = $1 AND address = $2", [g.rows[0].id, actor.address]);
        if (!m.rowCount) throw bad("forbidden", "Join this Gang before posting calls.", 403);
      }
      const n = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM calls WHERE caller = $1 AND posted_at > now() - interval '1 hour'", [actor.address]);
      if (n.rows[0].n >= params.maxCallsPerHour.value) throw bad("call-limit", `At most ${params.maxCallsPerHour.value} calls per hour.`, 429);
      const cr = await c.query<CallRow>(
        `INSERT INTO calls (gang_id, caller, market_id, side, leverage, size_usd, caller_fill, index_at_post, caller_position_id, window_ends)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() + make_interval(secs => $10)) RETURNING *`,
        [g.rows[0].id, actor.address, marketId, input.side, input.leverage, notionalMicro.toString(), fill.fill.toString(), P.toString(), pos.id, COPY_WINDOW_SEC],
      );
      newCall = cr.rows[0];
      await c.query("UPDATE positions SET call_id = $1 WHERE id = $2", [newCall.id, pos.id]);
      pos.call_id = newCall.id;
    }
    const bal = await balanceOf(actor.address, c);
    return { pos, fill, openFee, copyFee, updatedCall, newCall, gangPublic, bal, P, fEntry, q };
  });

  const position = viewPosition(result.pos, result.q, result.fEntry);
  hub.toAddress(actor.address, { t: "position", position });
  hub.toAddress(actor.address, { t: "balance", balance: fmt(result.bal.available), held: fmt(result.bal.held) });
  let callView = null;
  if (result.newCall) {
    callView = await viewCall(result.newCall, undefined, result.q);
    hub.toRoom(result.newCall.gang_id, { t: "call", call: callView });
    if (result.gangPublic) hub.toRoom("floor", { t: "call", call: callView });
  }
  if (result.updatedCall) {
    const v = await viewCall(result.updatedCall, undefined, result.q);
    hub.toRoom(result.updatedCall.gang_id, { t: "call-update", call: v });
    hub.toRoom("floor", { t: "call-update", call: v });
  }
  return {
    position,
    fill: {
      price: price(result.fill.fill), index: price(result.P), markAfter: price(result.fill.markAfter),
      premiumBpsAfter: Number(result.fill.premiumBpsAfter),
    },
    fee: { open: fmt(result.openFee), copy: fmt(result.copyFee), total: fmt(result.openFee + result.copyFee) },
    ...(callView ? { call: callView } : {}),
  };
}

// ───────────────────────── close ─────────────────────────
export async function closePosition(actor: Actor, id: string, fraction = 1) {
  if (!/^\d{1,18}$/.test(id)) throw bad("not-found", "Unknown position.", 404);
  if (!(fraction > 0 && fraction <= 1)) throw bad("bad-request", "fraction must be in (0, 1].");
  const ppm = BigInt(Math.max(1, Math.round(fraction * 1_000_000)));
  const pre = await db().query<PositionRow>("SELECT * FROM positions WHERE id = $1", [id]);
  if (!pre.rows[0] || pre.rows[0].owner !== actor.address) throw bad("not-found", "Unknown position.", 404);
  const q = await quoteOf(pre.rows[0].market_id);
  if (!q || q.price === null || q.state === "HALTED" || q.state === "GATED") {
    throw bad("market-halted", `Can't close right now: ${q?.stateReason ?? "no fresh index price"}.`);
  }
  const P = q.price;
  const kind = marketById(pre.rows[0].market_id)!.kind;

  const r = await withTx(async (c) => {
    await lockHouse(c);
    const pr = await c.query<PositionRow>("SELECT * FROM positions WHERE id = $1 FOR UPDATE", [id]);
    const p = pr.rows[0];
    if (!p || p.owner !== actor.address) throw bad("not-found", "Unknown position.", 404);
    if (p.status !== "open") throw bad("not-open", "Position is already closed.");
    const full = ppm >= 1_000_000n;
    const size = BigInt(p.size);
    const margin = BigInt(p.margin);
    const reserved = BigInt(p.reserved_profit);
    const closeSize = full ? size : (size * ppm) / 1_000_000n;
    if (closeSize === 0n) throw bad("bad-request", "Fraction too small.");
    const marginPart = full ? margin : (margin * ppm) / 1_000_000n;
    const reservedPart = full ? reserved : (reserved * ppm) / 1_000_000n;
    const fNow = await fundingIndex(p.market_id, c);
    const fundingWad = fundingOwedWad(closeSize, BigInt(p.funding_entry), fNow);

    // Exit fill from the vAMM (re-pegged to index), reducing skew
    const skew = await netSkew(p.market_id, c);
    let exit = P;
    try {
      exit = vammFill({ index: P, depthUsd: q.depthUsd, skew }, -closeSize).fill;
    } catch {
      exit = P;
    }
    let pnl = wadToMicroDown(pnlAt(closeSize, BigInt(p.entry), exit));
    const heldSec = (Date.now() - p.opened_at.getTime()) / 1000;
    if (heldSec < MIN_HOLD_SEC && pnl > 0n) pnl = 0n; // latency guard: losses only
    if (pnl > reservedPart) pnl = reservedPart; // profit cap
    const closeFee = wadToMicroUp(feeOnNotional(notional(closeSize, exit, "up"), openFeeBps(kind)));
    const funding = wadToMicroUp(fundingWad);
    const equity = marginPart + pnl - funding - closeFee;
    const payout = equity > 0n ? equity : 0n;
    await post(c, "close", `position:${p.id}`, [
      { account: p.owner, bucket: "held", delta: -marginPart },
      { account: p.owner, bucket: "available", delta: payout },
      { account: HOUSE, delta: marginPart - payout },
    ]);
    const realizedDelta = payout - marginPart;
    const u = await c.query<PositionRow>(
      // A full close keeps size and margin as opened (history); open-only queries filter on status.
      `UPDATE positions SET size = CASE WHEN $8 THEN size ELSE size - $2 END, margin = CASE WHEN $8 THEN margin ELSE margin - $3 END,
              reserved_profit = reserved_profit - $4,
              fees_paid = fees_paid + $5, realized_pnl = COALESCE(realized_pnl, 0) + $6, close_price = $7,
              status = CASE WHEN $8 THEN 'closed' ELSE status END, closed_at = CASE WHEN $8 THEN now() ELSE closed_at END
        WHERE id = $1 RETURNING *`,
      [p.id, closeSize.toString(), marginPart.toString(), reservedPart.toString(), closeFee.toString(), realizedDelta.toString(), exit.toString(), full],
    );

    // Caller exiting early forfeits caller payouts for that call
    let exitedCall: CallRow | null = null;
    const cc = await c.query<CallRow>("SELECT * FROM calls WHERE caller_position_id = $1 FOR UPDATE", [p.id]);
    const call = cc.rows[0];
    if (call && !call.caller_exited_early && (Date.now() - call.posted_at.getTime()) / 1000 < CALLER_MIN_HOLD_SEC) {
      const ex = await c.query<CallRow>("UPDATE calls SET caller_exited_early = true WHERE id = $1 RETURNING *", [call.id]);
      exitedCall = ex.rows[0];
      const fr = await c.query<{ id: string; amount: string }>(
        "UPDATE caller_payouts SET status = 'forfeited', settled_at = now() WHERE call_id = $1 AND status = 'escrowed' RETURNING id, amount",
        [call.id],
      );
      const total = fr.rows.reduce((a, x) => a + BigInt(x.amount), 0n);
      if (total > 0n) await post(c, "caller-forfeit", `call:${call.id}`, [{ account: ESCROW, delta: -total }, { account: HOUSE, delta: total }]);
    }
    const bal = await balanceOf(p.owner, c);
    return { row: u.rows[0], pnl, closeFee, funding, payout, exit, fNow, bal, exitedCall };
  });

  const position = viewPosition(r.row, q, r.fNow);
  hub.toAddress(actor.address, { t: "position", position });
  hub.toAddress(actor.address, { t: "balance", balance: fmt(r.bal.available), held: fmt(r.bal.held) });
  if (r.exitedCall) {
    const v = await viewCall(r.exitedCall, undefined, q);
    hub.toRoom(r.exitedCall.gang_id, { t: "call-update", call: v });
    hub.toRoom("floor", { t: "call-update", call: v });
  }
  return { position, pnl: fmt(r.pnl), fee: fmt(r.closeFee), funding: fmt(r.funding), payout: fmt(r.payout), exitPrice: price(r.exit) };
}

export async function addMargin(actor: Actor, id: string, amountIn: string | number) {
  if (!/^\d{1,18}$/.test(id)) throw bad("not-found", "Unknown position.", 404);
  const amount = toMicro(amountIn);
  if (amount <= 0n) throw bad("bad-amount", "Amount must be > 0.");
  const r = await withTx(async (c) => {
    await lockHouse(c);
    const pr = await c.query<PositionRow>("SELECT * FROM positions WHERE id = $1 FOR UPDATE", [id]);
    const p = pr.rows[0];
    if (!p || p.owner !== actor.address) throw bad("not-found", "Unknown position.", 404);
    if (p.status !== "open") throw bad("not-open", "Position is closed.");
    if (p.spot) throw bad("bad-request", "Spot positions have no margin to add.");
    // Reserved profit stays as set at open: adding margin lowers liquidation risk, not the payout cap.
    await post(c, "add-margin", `position:${p.id}`, [
      { account: p.owner, bucket: "available", delta: -amount },
      { account: p.owner, bucket: "held", delta: amount },
    ]);
    const u = await c.query<PositionRow>("UPDATE positions SET margin = margin + $2 WHERE id = $1 RETURNING *", [p.id, amount.toString()]);
    return { row: u.rows[0], bal: await balanceOf(p.owner, c) };
  });
  const [position] = await viewRows([r.row]);
  hub.toAddress(actor.address, { t: "position", position });
  hub.toAddress(actor.address, { t: "balance", balance: fmt(r.bal.available), held: fmt(r.bal.held) });
  return { position };
}

// ───────────────────────── engine tick ─────────────────────────
/** Liquidate one position at index if still liquidatable. Returns true if liquidated. */
export async function liquidateIfNeeded(id: string, q: EngineQuote): Promise<boolean> {
  if (q.price === null) return false;
  const P = q.price;
  const kind = marketById(q.id)!.kind;
  const res = await withTx(async (c) => {
    await lockHouse(c);
    const pr = await c.query<PositionRow>("SELECT * FROM positions WHERE id = $1 FOR UPDATE", [id]);
    const p = pr.rows[0];
    if (!p || p.status !== "open" || p.spot) return null;
    const size = BigInt(p.size);
    const fNow = await fundingIndex(p.market_id, c);
    const owed = fundingOwedWad(size, BigInt(p.funding_entry), fNow);
    const marginWad = microToWad(BigInt(p.margin));
    const equityWad = marginWad + pnlAt(size, BigInt(p.entry), P) - owed;
    const maint = mulDiv(notional(size, P, "up"), mmrBps(kind), BPS, "up");
    if (equityWad >= maint) return null;
    const margin = BigInt(p.margin);
    const liqFee = wadToMicroUp(feeOnNotional(notional(size, P, "down"), LIQ_FEE_BPS));
    const eqMicro = wadToMicroDown(equityWad);
    const feeTaken = eqMicro > 0n ? (liqFee < eqMicro ? liqFee : eqMicro) : 0n;
    // Whole margin goes to the house (fee + remaining equity); negative equity is house bad debt (already absorbed: user loses margin only).
    await post(c, "liquidation", `position:${p.id}`, [
      { account: p.owner, bucket: "held", delta: -margin },
      { account: HOUSE, delta: margin },
    ]);
    const u = await c.query<PositionRow>(
      `UPDATE positions SET status = 'liquidated', closed_at = now(), close_price = $2, realized_pnl = COALESCE(realized_pnl, 0) - margin,
              fees_paid = fees_paid + $3, reserved_profit = 0
        WHERE id = $1 RETURNING *`,
      [p.id, P.toString(), feeTaken.toString()],
    );
    return { row: u.rows[0], bal: await balanceOf(p.owner, c), fNow };
  });
  if (!res) return false;
  const position = viewPosition(res.row, q, res.fNow);
  hub.toAddress(res.row.owner, { t: "position", position });
  hub.toAddress(res.row.owner, { t: "balance", balance: fmt(res.bal.available), held: fmt(res.bal.held) });
  logger.info({ id, market: q.id, owner: res.row.owner }, "position liquidated");
  return true;
}

/** Accrue premium-based funding for one market over dt seconds. */
export async function accrueFunding(marketId: string, q: EngineQuote, now = new Date()) {
  if (q.price === null) return;
  await withTx(async (c) => {
    await c.query("INSERT INTO market_state (market_id, funding_updated_at) VALUES ($1, $2) ON CONFLICT DO NOTHING", [marketId, now]);
    const r = await c.query<{ funding_index: string; funding_updated_at: Date }>("SELECT funding_index, funding_updated_at FROM market_state WHERE market_id = $1 FOR UPDATE", [marketId]);
    const dt = BigInt(Math.max(0, Math.min(3600, Math.floor((now.getTime() - r.rows[0].funding_updated_at.getTime()) / 1000))));
    const skew = await netSkew(marketId, c);
    let rateBpsH = 0n;
    try {
      const mark = markPrice({ index: q.price!, depthUsd: q.depthUsd, skew });
      rateBpsH = premiumBpsSigned(mark, q.price!) / FUNDING_PREMIUM_HOURS;
    } catch {
      rateBpsH = skew > 0n ? MAX_FUNDING_BPS_H : -MAX_FUNDING_BPS_H;
    }
    if (rateBpsH > MAX_FUNDING_BPS_H) rateBpsH = MAX_FUNDING_BPS_H;
    if (rateBpsH < -MAX_FUNDING_BPS_H) rateBpsH = -MAX_FUNDING_BPS_H;
    const dF = (q.price! * rateBpsH * dt) / (BPS * 3600n);
    await c.query("UPDATE market_state SET funding_index = funding_index + $2, funding_rate_bps_h = $3, funding_updated_at = $4 WHERE market_id = $1", [
      marketId, dF.toString(), rateBpsH.toString(), now,
    ]);
  });
}

/** Release (or forfeit) caller payouts whose 24 h escrow has passed. */
export async function releaseEscrow(): Promise<number> {
  return withTx(async (c) => {
    await lockHouse(c);
    const due = await c.query<{ id: string; call_id: string; caller: string; amount: string; caller_exited_early: boolean }>(
      `SELECT p.id, p.call_id, p.caller, p.amount, COALESCE(k.caller_exited_early, false) AS caller_exited_early
         FROM caller_payouts p LEFT JOIN calls k ON k.id = p.call_id
        WHERE p.status = 'escrowed' AND p.release_at <= now() ORDER BY p.id LIMIT 500 FOR UPDATE OF p`,
    );
    for (const d of due.rows) {
      const amt = BigInt(d.amount);
      const to = d.caller_exited_early ? HOUSE : d.caller;
      await post(c, d.caller_exited_early ? "caller-forfeit" : "caller-payout", `payout:${d.id}`, [{ account: ESCROW, delta: -amt }, { account: to, delta: amt }]);
      await c.query("UPDATE caller_payouts SET status = $2, settled_at = now() WHERE id = $1", [d.id, d.caller_exited_early ? "forfeited" : "released"]);
    }
    return due.rows.length;
  });
}

let ticking = false;
export async function engineTick(): Promise<{ liquidated: number; released: number; markets: number }> {
  if (ticking) return { liquidated: 0, released: 0, markets: 0 };
  ticking = true;
  try {
    const open = await db().query<PositionRow>("SELECT * FROM positions WHERE status = 'open'");
    const byMarket = new Map<string, PositionRow[]>();
    for (const p of open.rows) {
      const arr = byMarket.get(p.market_id) ?? [];
      arr.push(p);
      byMarket.set(p.market_id, arr);
    }
    let liquidated = 0;
    let positive = 0n;
    for (const [marketId, rows] of byMarket) {
      const q = await quoteOf(marketId).catch(() => null);
      if (!q || q.price === null || q.state === "HALTED" || q.state === "GATED") continue; // no liquidations without a fresh index
      await accrueFunding(marketId, q).catch((err) => logger.warn({ err: (err as Error).message, marketId }, "funding accrual failed"));
      for (const p of rows) {
        if (!p.spot && (await liquidateIfNeeded(p.id, q).catch((err) => (logger.warn({ err: (err as Error).message, id: p.id }, "liquidation failed"), false)))) {
          liquidated++;
          continue;
        }
        const u = unrealised(p, q.price);
        if (u !== null && u > 0n) positive += u;
      }
    }
    setPositivePnl(positive);
    const released = await releaseEscrow();
    return { liquidated, released, markets: byMarket.size };
  } finally {
    ticking = false;
  }
}

let tickTimer: NodeJS.Timeout | null = null;
export function startEngine(intervalMs: number) {
  const run = () =>
    void engineTick()
      .then((r) => {
        if (r.liquidated || r.released) logger.info(r, "engine tick");
      })
      .catch((err) => logger.error({ err: (err as Error).message }, "engine tick failed"));
  run();
  tickTimer = setInterval(run, intervalMs);
  tickTimer.unref();
}
export function stopEngine() {
  if (tickTimer) clearInterval(tickTimer);
}

export { fundingRateBpsH };
