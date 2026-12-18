/** Routes for the off-chain engine: account, deposits, withdrawals, admin, reserves, orders, positions, calls, leaderboard. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { feedById, marketById, robinhoodChain } from "@squawk/config";
import { feedAnswerToPrice, formatFixed } from "@squawk/perps-math";
import { requireActor } from "./apikeys";
import { readSession } from "./auth";
import { getBlockNumber } from "./chain";
import { db } from "./db";
import { depositStatus, notifyTx, viewDeposit, type DepositRow } from "./deposits";
import {
  addMargin, closePosition, COPY_WINDOW_SEC, listPositions, MIN_COPY_NOTIONAL, openOrder, unrealised, viewCall, type CallRow, type PositionRow,
} from "./engine";
import { env } from "./env";
import { houseFigures, USDG } from "./house";
import { balanceOf, fmt, reconcile } from "./ledger";
import { quoteOf } from "./prices";
import { TokenBucket } from "./ratelimit";
import { roundAtOrBefore } from "./rounds";
import { payoutAddress } from "./payout-wallet";
import { payoutOverview } from "./payouts";
import { cancelWithdrawal, holdForManual, listWithdrawals, markPaid, queueWithdrawal, rejectWithdrawal, viewWithdrawal } from "./withdrawals";

const orderLimiter = new TokenBucket(2, 10); // per address
const notifyLimiter = new TokenBucket(0.2, 5);
const withdrawLimiter = new TokenBucket(0.1, 5);

const badReq = (reply: FastifyReply, err: z.ZodError) =>
  reply.code(400).send({ error: "bad-request", message: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });

function requireAdmin(req: FastifyRequest, reply: FastifyReply): string | null {
  const s = readSession(req);
  if (!s) {
    void reply.code(401).send({ error: "unauthorized", message: "Sign in with the company wallet." });
    return null;
  }
  if (s.address.toLowerCase() !== env.companyWallet) {
    void reply.code(403).send({ error: "forbidden", message: "Admin only (company wallet)." });
    return null;
  }
  return s.address;
}

const Money = z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,6})?$/)]);
const OrderBody = z.object({
  marketId: z.string().min(3).max(20),
  side: z.enum(["long", "short"]),
  marginUsd: Money,
  leverage: z.number().min(1).max(25),
  maxSlippageBps: z.number().int().min(0).max(1000).optional(),
  callId: z.string().max(64).optional(),
  kind: z.enum(["copy", "fade"]).optional(),
  postToGangId: z.string().max(64).optional(),
  spot: z.boolean().optional(),
});
const CloseBody = z.object({ fraction: z.number().gt(0).lte(1).optional() }).optional();
const AmountBody = z.object({ amount: Money });
const TxBody = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

async function handles(addresses: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!addresses.length) return out;
  const r = await db().query<{ address: string; handle: string | null }>("SELECT address, handle FROM users WHERE address = ANY($1)", [addresses]);
  for (const a of addresses) out.set(a, null);
  for (const row of r.rows) out.set(row.address, row.handle);
  return out;
}

export async function accountView(address: string) {
  const [bal, positions, deps, wds, head] = await Promise.all([
    balanceOf(address),
    db().query<PositionRow>("SELECT * FROM positions WHERE owner = $1 AND status = 'open'", [address]),
    db().query<DepositRow>("SELECT * FROM deposits WHERE from_address = $1 ORDER BY id DESC LIMIT 50", [address]),
    listWithdrawals({ owner: address }),
    getBlockNumber(),
  ]);
  let upnl = 0n;
  for (const p of positions.rows) {
    const q = await quoteOf(p.market_id).catch(() => null);
    upnl += unrealised(p, q?.price ?? null) ?? 0n;
  }
  const h = await handles([address]);
  return {
    address, handle: h.get(address) ?? null, balance: fmt(bal.available), held: fmt(bal.held),
    equity: fmt(bal.available + bal.held + upnl), unrealizedPnl: fmt(upnl),
    deposits: deps.rows.map((d) => viewDeposit(d, head)), withdrawals: wds.map(viewWithdrawal),
  };
}

export function registerTradingRoutes(app: FastifyInstance) {
  // ───────── account ─────────
  app.get("/v1/account", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: true });
    if (!actor) return;
    return accountView(actor.address);
  });

  // ───────── deposits ─────────
  app.get("/v1/deposit-info", async () => ({
    companyWallet: env.companyWallet,
    token: { symbol: "USDG", address: USDG.address, decimals: USDG.decimals },
    chainId: robinhoodChain.id,
    minDeposit: "1",
    confirmations: env.depositConfirmations,
    note: "Send USDG on Robinhood Chain from the wallet you sign in with. The sending address is credited after confirmations. Other tokens are not credited. Custodial: Barrow holds deposits in the company wallet.",
    autoPayout: env.autoPayout.enabled && payoutAddress()
      ? { maxPerWithdrawal: env.autoPayout.maxUsdg, minAccountAgeH: env.autoPayout.minAccountAgeH }
      : null,
    watcher: { lastScanAt: depositStatus.lastScanAt ? new Date(depositStatus.lastScanAt).toISOString() : null, cursor: depositStatus.cursor, ok: depositStatus.lastError === null },
  }));

  app.post("/v1/deposits/notify", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    if (!notifyLimiter.take(actor.address)) return reply.code(429).send({ error: "rate-limited", message: "Too many requests." });
    const b = TxBody.safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    const r = await notifyTx(b.data.txHash as `0x${string}`, actor.address);
    if (!r.found) return reply.code(404).send({ error: "not-found", message: "Transaction not found yet. It is picked up automatically once mined." });
    if (r.deposits.length === 0) {
      return reply.code(404).send({ error: "no-deposit", message: "No USDG transfer from your address to the company wallet in this transaction." });
    }
    return r.deposits[0];
  });

  // ───────── withdrawals ─────────
  app.post("/v1/withdrawals", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    if (!withdrawLimiter.take(actor.address)) return reply.code(429).send({ error: "rate-limited", message: "Too many requests." });
    const b = AmountBody.safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    return queueWithdrawal(actor.address, b.data.amount);
  });
  app.delete<{ Params: { id: string } }>("/v1/withdrawals/:id", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    return cancelWithdrawal(actor.address, req.params.id);
  });

  // ───────── admin ─────────
  app.get<{ Querystring: { status?: string } }>("/v1/admin/withdrawals", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const status = ["queued", "sending", "paid", "rejected"].includes(req.query.status ?? "") ? req.query.status : undefined;
    const rows = await listWithdrawals({ status });
    return { withdrawals: rows.map((w) => ({ ...viewWithdrawal(w), owner: w.owner })) };
  });
  app.post<{ Params: { id: string } }>("/v1/admin/withdrawals/:id/paid", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const b = TxBody.safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    return markPaid(req.params.id, b.data.txHash);
  });
  app.post<{ Params: { id: string } }>("/v1/admin/withdrawals/:id/hold", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return holdForManual(req.params.id);
  });
  app.post<{ Params: { id: string } }>("/v1/admin/withdrawals/:id/reject", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const b = z.object({ reason: z.string().trim().min(1).max(200) }).safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    return rejectWithdrawal(req.params.id, b.data.reason);
  });
  app.get("/v1/admin/overview", async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const [h, oi, fees, users, rec, flows] = await Promise.all([
      houseFigures(),
      db().query<{ market_id: string; side: string; s: string }>(
        "SELECT market_id, side, COALESCE(sum(abs(size)), 0)::text AS s FROM positions WHERE status = 'open' GROUP BY market_id, side",
      ),
      db().query<{ perp: string; copy: string; esc: string; rel: string; forf: string }>(
        `SELECT COALESCE((SELECT sum(fees_paid - copy_fee) FROM positions), 0)::text AS perp,
                COALESCE((SELECT sum(copy_fee) FROM positions), 0)::text AS copy,
                COALESCE((SELECT sum(amount) FROM caller_payouts WHERE status = 'escrowed'), 0)::text AS esc,
                COALESCE((SELECT sum(amount) FROM caller_payouts WHERE status = 'released'), 0)::text AS rel,
                COALESCE((SELECT sum(amount) FROM caller_payouts WHERE status = 'forfeited'), 0)::text AS forf`,
      ),
      db().query<{ n: number }>("SELECT count(*)::int AS n FROM users"),
      reconcile(),
      db().query<{ kind: string; s: string }>("SELECT kind, sum(delta)::text AS s FROM ledger WHERE account = '@house' GROUP BY kind ORDER BY kind"),
    ]);
    const f = fees.rows[0];
    const oiMap = new Map<string, { marketId: string; long: string; short: string }>();
    for (const r of oi.rows) {
      const e = oiMap.get(r.market_id) ?? { marketId: r.market_id, long: "0", short: "0" };
      const base = (BigInt(r.s) / 10n ** 10n).toString(); // base units with 8 decimals
      const v = base.length > 8 ? `${base.slice(0, -8)}.${base.slice(-8)}` : `0.${base.padStart(8, "0")}`;
      if (r.side === "long") e.long = v.replace(/\.?0+$/, "") || "0";
      else e.short = v.replace(/\.?0+$/, "") || "0";
      oiMap.set(r.market_id, e);
    }
    return {
      reserves: fmt(h.reserves), reservesSource: h.source, liabilities: fmt(h.liabilities), freeReserves: fmt(h.freeReserves),
      reservedProfit: fmt(h.reservedProfit), openInterest: [...oiMap.values()],
      fees: [
        { bucket: "PERP (open, close, liquidation)", amount: fmt(BigInt(f.perp)) },
        { bucket: "COPY", amount: fmt(BigInt(f.copy)) },
        { bucket: "CALLER_ESCROWED", amount: fmt(BigInt(f.esc)) },
        { bucket: "CALLER_RELEASED", amount: fmt(BigInt(f.rel)) },
        { bucket: "CALLER_FORFEITED", amount: fmt(BigInt(f.forf)) },
      ],
      houseFlows: flows.rows.map((x) => ({ kind: x.kind, amount: fmt(BigInt(x.s)) })),
      users: users.rows[0].n,
      reconciliation: rec,
      payout: await payoutOverview(),
    };
  });

  // ───────── reserves (public) ─────────
  app.get("/v1/reserves", async (_req, reply) => {
    try {
      const h = await houseFigures();
      reply.header("cache-control", "public, max-age=10");
      return {
        companyWallet: env.companyWallet, reservesUsdg: fmt(h.reserves), liabilities: fmt(h.liabilities), freeReserves: fmt(h.freeReserves),
        reservedProfit: fmt(h.reservedProfit), block: h.block, checkedAt: h.checkedAt, ...(h.source === "override" ? { source: "override (non-production)" } : {}),
      };
    } catch {
      return reply.code(503).send({ error: "rpc-unavailable", message: "Could not read the company wallet balance right now." });
    }
  });

  // ───────── orders / positions ─────────
  app.post("/v1/orders", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: true });
    if (!actor) return;
    if (!orderLimiter.take(actor.address)) return reply.code(429).send({ error: "rate-limited", message: "Too many orders." });
    const b = OrderBody.safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    return openOrder(actor, b.data);
  });
  app.post<{ Params: { id: string } }>("/v1/positions/:id/close", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: true });
    if (!actor) return;
    if (!orderLimiter.take(actor.address)) return reply.code(429).send({ error: "rate-limited", message: "Too many orders." });
    const b = CloseBody.safeParse(req.body ?? undefined);
    if (!b.success) return badReq(reply, b.error);
    return closePosition(actor, req.params.id, b.data?.fraction ?? 1);
  });
  app.post<{ Params: { id: string } }>("/v1/positions/:id/margin", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: false });
    if (!actor) return;
    const b = AmountBody.safeParse(req.body);
    if (!b.success) return badReq(reply, b.error);
    return addMargin(actor, req.params.id, b.data.amount);
  });
  app.get<{ Querystring: { status?: string } }>("/v1/positions", async (req, reply) => {
    const actor = await requireActor(req, reply, { allowKey: true });
    if (!actor) return;
    const s = req.query.status === "closed" ? "closed" : req.query.status === "all" ? "all" : "open";
    return { positions: await listPositions(actor.address, s) };
  });

  // ───────── calls ─────────
  app.get<{ Querystring: { gangId?: string; status?: string } }>("/v1/calls", async (req, reply) => {
    if (req.headers.authorization && !(await requireActor(req, reply, { allowKey: true }))) return;
    const args: unknown[] = [];
    const where: string[] = [];
    if (req.query.gangId) {
      if (!/^[0-9a-f-]{36}$/i.test(req.query.gangId)) return { calls: [] };
      where.push(`c.gang_id = $${args.push(req.query.gangId)}`);
    } else {
      where.push("g.visibility = 'PUBLIC'");
    }
    if (req.query.status !== "all") where.push("c.window_ends > now()");
    const r = await db().query<CallRow>(
      `SELECT c.* FROM calls c JOIN gangs g ON g.id = c.gang_id WHERE ${where.join(" AND ")} ORDER BY c.posted_at DESC LIMIT 100`,
      args,
    );
    const h = await handles([...new Set(r.rows.map((x) => x.caller))]);
    const quotes = new Map<string, Awaited<ReturnType<typeof quoteOf>>>();
    for (const id of new Set(r.rows.map((x) => x.market_id))) quotes.set(id, await quoteOf(id).catch(() => null));
    return {
      calls: await Promise.all(r.rows.map((c) => viewCall(c, h, quotes.get(c.market_id) ?? null))),
      rules: { windowSec: COPY_WINDOW_SEC, minCopyUsd: fmt(MIN_COPY_NOTIONAL), copyFeeBps: 10 },
    };
  });
  app.get<{ Params: { id: string } }>("/v1/calls/:id", async (req, reply) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return reply.code(404).send({ error: "not-found", message: "Unknown call." });
    const r = await db().query<CallRow>("SELECT * FROM calls WHERE id = $1", [req.params.id]);
    if (!r.rows[0]) return reply.code(404).send({ error: "not-found", message: "Unknown call." });
    const cp = await db().query<PositionRow>("SELECT * FROM positions WHERE call_id = $1 AND kind <> 'own' ORDER BY opened_at", [req.params.id]);
    const h = await handles([...new Set([r.rows[0].caller, ...cp.rows.map((p) => p.owner)])]);
    return {
      call: await viewCall(r.rows[0], h),
      copies: cp.rows.map((p) => ({
        owner: p.owner, handle: h.get(p.owner) ?? null, kind: p.kind, sizeUsd: fmt(BigInt(p.notional_open)),
        fill: formatFixed(BigInt(p.entry), 18, 8), createdAt: p.opened_at.toISOString(),
      })),
    };
  });

  // ───────── leaderboard ─────────
  app.get<{ Querystring: { window?: string } }>("/v1/leaderboard", async (req) => {
    const days = req.query.window === "30d" ? 30 : 7;
    return { window: `${days}d`, rows: await leaderboard(days), formula: LEADERBOARD_FORMULA };
  });
}

export const LEADERBOARD_FORMULA =
  "Computed from Barrow's ledger only, at Chainlink index prices: calls posted in the window; copied volume = Σ notional of copies and fades of those calls; " +
  "hit rate = share of calls older than 1 h where the index moved in the call's direction 1 h after posting; copier median PnL = median realised PnL ÷ initial margin of closed copies; " +
  "earnings = caller copy-fee share released from 24 h escrow. Ranked by copied volume. No self-reported numbers.";

export async function leaderboard(days: number) {
  const calls = await db().query<CallRow>("SELECT * FROM calls WHERE posted_at > now() - make_interval(days => $1)", [days]);
  const byCaller = new Map<string, CallRow[]>();
  for (const c of calls.rows) byCaller.set(c.caller, [...(byCaller.get(c.caller) ?? []), c]);
  if (byCaller.size === 0) return [];
  const callIds = calls.rows.map((c) => c.id);
  const copies = await db().query<PositionRow>("SELECT * FROM positions WHERE call_id = ANY($1) AND kind <> 'own'", [callIds]);
  const earnings = await db().query<{ caller: string; s: string }>(
    "SELECT caller, sum(amount)::text AS s FROM caller_payouts WHERE status = 'released' AND call_id = ANY($1) GROUP BY caller",
    [callIds],
  );
  const earn = new Map(earnings.rows.map((e) => [e.caller, BigInt(e.s)]));
  const callCaller = new Map(calls.rows.map((c) => [c.id, c.caller]));
  const volume = new Map<string, bigint>();
  const pcts = new Map<string, number[]>();
  for (const p of copies.rows) {
    const caller = callCaller.get(p.call_id!)!;
    volume.set(caller, (volume.get(caller) ?? 0n) + BigInt(p.notional_open));
    if (p.kind === "copy" && p.status !== "open" && p.realized_pnl !== null) {
      const initMargin = Number(BigInt(p.notional_open)) / Number(p.leverage);
      if (initMargin > 0) (pcts.get(caller) ?? pcts.set(caller, []).get(caller)!).push((Number(BigInt(p.realized_pnl)) / initMargin) * 100);
    }
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = [];
  const h = await handles([...byCaller.keys()]);
  for (const [caller, cs] of byCaller) {
    let judged = 0;
    let hits = 0;
    for (const c of cs) {
      const t1 = Math.floor(c.posted_at.getTime() / 1000) + 3600;
      if (t1 > nowSec) continue;
      const cfg = marketById(c.market_id);
      const feed = cfg?.feedId ? feedById(cfg.feedId) : undefined;
      if (!feed) continue;
      const r = await roundAtOrBefore(feed.id, t1).catch(() => null);
      if (!r || r.answer <= 0n) continue;
      const p1 = feedAnswerToPrice(r.answer, feed.decimals);
      const p0 = BigInt(c.index_at_post);
      judged++;
      if ((c.side === "long" && p1 > p0) || (c.side === "short" && p1 < p0)) hits++;
    }
    const arr = (pcts.get(caller) ?? []).sort((a, b) => a - b);
    const median = arr.length ? (arr.length % 2 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2) : null;
    rows.push({
      address: caller, handle: h.get(caller) ?? null, calls: cs.length, copiedVolume: fmt(volume.get(caller) ?? 0n),
      hitRate1h: judged ? Math.round((hits / judged) * 1000) / 1000 : null,
      copierMedianPnlPct: median === null ? null : Math.round(median * 100) / 100,
      earnings: fmt(earn.get(caller) ?? 0n), _vol: volume.get(caller) ?? 0n,
    });
  }
  rows.sort((a, b) => (b._vol > a._vol ? 1 : b._vol < a._vol ? -1 : b.calls - a.calls));
  return rows.map(({ _vol, ...r }, i) => ({ rank: i + 1, ...r }));
}

