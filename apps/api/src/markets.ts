import { formatUnits, type Address } from "viem";
import { feeds, feedById, markets, type FeedEntry, type MarketEntry } from "@squawk/config";
import { aggregatorAbi, client, getBlockNumber, stockTokenAbi, withRetry } from "./chain";
import { env } from "./env";
import { logger } from "./log";
import { insertRounds, maxRoundId, roundAtOrBefore, roundsSince, type Round } from "./rounds";

export type MarketState = "OPEN" | "CLOSE_ONLY" | "HALTED" | "GATED";

export interface Market {
  id: string;
  label: string;
  base: string;
  kind: MarketEntry["kind"];
  launch: MarketEntry["launch"];
  feed: { id: string; description: string; address: string } | null;
  index: string | null;
  indexRaw: string | null;
  decimals: number | null;
  roundId: string | null;
  updatedAt: number | null;
  ageSec: number | null;
  state: MarketState;
  stateReason: string | null;
  oraclePaused: boolean | null;
  change24h: string | null;
  note?: string;
}

export interface FeedRead {
  feed: FeedEntry;
  ok: boolean;
  roundId: bigint | null;
  answer: bigint | null;
  updatedAt: number | null;
  decimals: number | null;
  description: string | null;
}

interface Snapshot {
  at: number;
  block: number | null;
  feeds: Map<string, FeedRead>;
  paused: Map<string, boolean | null>;
}

const CACHE_MS = 15_000;
let snapshot: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;
let lastRpcOk = false;

export const rpcHealthy = () => lastRpcOk;

async function readChain(): Promise<Snapshot> {
  const feedCalls = feeds.flatMap((f) => [
    { address: f.address as Address, abi: aggregatorAbi, functionName: "latestRoundData" } as const,
    { address: f.address as Address, abi: aggregatorAbi, functionName: "decimals" } as const,
    { address: f.address as Address, abi: aggregatorAbi, functionName: "description" } as const,
  ]);
  const stockMarkets = markets.filter((m) => m.stockToken && (m.kind === "EQUITY" || m.kind === "ETF"));
  const pausedCalls = stockMarkets.map(
    (m) => ({ address: m.stockToken as Address, abi: stockTokenAbi, functionName: "oraclePaused" }) as const,
  );
  const [block, results] = await Promise.all([
    getBlockNumber(),
    withRetry("markets.multicall", () => client.multicall({ contracts: [...feedCalls, ...pausedCalls], allowFailure: true })),
  ]);
  const out = new Map<string, FeedRead>();
  feeds.forEach((f, i) => {
    const lr = results[i * 3];
    const dec = results[i * 3 + 1];
    const desc = results[i * 3 + 2];
    const decimals = dec.status === "success" ? Number(dec.result) : null;
    if (lr.status === "success") {
      const [roundId, answer, , updatedAt] = lr.result as readonly [bigint, bigint, bigint, bigint, bigint];
      out.set(f.id, {
        feed: f, ok: true, roundId, answer, updatedAt: Number(updatedAt), decimals,
        description: desc.status === "success" ? String(desc.result) : null,
      });
    } else {
      out.set(f.id, { feed: f, ok: false, roundId: null, answer: null, updatedAt: null, decimals, description: desc.status === "success" ? String(desc.result) : null });
    }
  });
  const paused = new Map<string, boolean | null>();
  const base = feeds.length * 3;
  stockMarkets.forEach((m, i) => {
    const r = results[base + i];
    paused.set(m.id, r.status === "success" ? Boolean(r.result) : null); // revert → unknown, never blocks
  });
  lastRpcOk = true;
  return { at: Date.now(), block, feeds: out, paused };
}

export async function getSnapshot(force = false): Promise<Snapshot | null> {
  if (!force && snapshot && Date.now() - snapshot.at < CACHE_MS) return snapshot;
  if (!inflight) {
    inflight = readChain()
      .then((s) => (snapshot = s))
      .catch((err) => {
        lastRpcOk = false;
        logger.error({ err: (err as Error).message?.slice(0, 300) }, "market read failed");
        throw err;
      })
      .finally(() => {
        inflight = null;
      });
  }
  try {
    return await inflight;
  } catch {
    return snapshot; // last good snapshot (ages are recomputed from updatedAt, so staleness stays visible)
  }
}

function formatPct(cur: bigint, ref: bigint): string {
  // hundredths of a percent, truncated toward zero
  const h = ((cur - ref) * 10_000n) / ref;
  const neg = h < 0n;
  const a = neg ? -h : h;
  return `${neg ? "-" : ""}${a / 100n}.${(a % 100n).toString().padStart(2, "0")}`;
}

async function change24h(feedId: string, current: bigint, nowSec: number): Promise<string | null> {
  try {
    const ref = await roundAtOrBefore(feedId, nowSec - 86_400);
    if (!ref || ref.answer <= 0n) return null;
    return formatPct(current, ref.answer);
  } catch {
    return null;
  }
}

async function buildMarket(m: MarketEntry, snap: Snapshot | null, nowSec: number): Promise<Market> {
  const feedCfg = m.feedId ? feedById(m.feedId) : undefined;
  const base: Market = {
    id: m.id, label: m.label, base: m.base, kind: m.kind, launch: m.launch,
    feed: feedCfg ? { id: feedCfg.id, description: feedCfg.description, address: feedCfg.address } : null,
    index: null, indexRaw: null, decimals: null, roundId: null, updatedAt: null, ageSec: null,
    state: "GATED", stateReason: null, oraclePaused: null, change24h: null,
    ...(m.note ? { note: m.note } : {}),
  };
  if (!feedCfg) {
    base.stateReason = "No verified price feed on Robinhood Chain";
    return base;
  }
  const read = snap?.feeds.get(feedCfg.id);
  const paused = snap?.paused.get(m.id) ?? null;
  base.oraclePaused = paused;
  if (!read || !read.ok || read.answer === null || read.updatedAt === null) {
    base.state = "HALTED";
    base.stateReason = "Feed read failed";
    return base;
  }
  const decimals = read.decimals ?? feedCfg.decimals;
  base.decimals = decimals;
  base.roundId = read.roundId?.toString() ?? null;
  base.updatedAt = read.updatedAt;
  base.ageSec = Math.max(0, nowSec - read.updatedAt);
  if (read.answer <= 0n) {
    base.state = "HALTED";
    base.stateReason = "Feed answer is not positive";
    return base;
  }
  base.index = formatUnits(read.answer, decimals);
  base.indexRaw = read.answer.toString();
  if (read.updatedAt > nowSec + 60) {
    base.state = "HALTED";
    base.stateReason = "Feed timestamp is in the future";
  } else if (base.ageSec > feedCfg.maxAgeCloseSec) {
    base.state = "HALTED";
    base.stateReason = `Feed older than ${Math.round(feedCfg.maxAgeCloseSec / 3600)} h`;
  } else if (base.ageSec > feedCfg.maxAgeOpenSec) {
    base.state = "CLOSE_ONLY";
    base.stateReason = `Feed older than ${Math.round(feedCfg.maxAgeOpenSec / 3600)} h`;
  } else if (paused === true) {
    base.state = "CLOSE_ONLY";
    base.stateReason = "Stock token oracle paused (corporate action)";
  } else {
    base.state = "OPEN";
  }
  base.change24h = await change24h(feedCfg.id, read.answer, nowSec);
  return base;
}

export async function listMarkets(): Promise<{ asOfBlock: number | null; markets: Market[] }> {
  const snap = await getSnapshot();
  const now = Math.floor(Date.now() / 1000);
  const out = await Promise.all(markets.map((m) => buildMarket(m, snap, now)));
  return { asOfBlock: snap?.block ?? null, markets: out };
}

export async function getMarket(id: string): Promise<Market | null> {
  const m = markets.find((x) => x.id.toLowerCase() === id.toLowerCase());
  if (!m) return null;
  const snap = await getSnapshot();
  return buildMarket(m, snap, Math.floor(Date.now() / 1000));
}

// ───────────────────────── candles ─────────────────────────

export interface Candle { t: number; o: string; h: string; l: string; c: string }

export async function candles(marketId: string, tf: "5m" | "1h"): Promise<Candle[] | null> {
  const m = markets.find((x) => x.id.toLowerCase() === marketId.toLowerCase());
  if (!m) return null;
  if (!m.feedId) return [];
  const feedCfg = feedById(m.feedId)!;
  const step = tf === "5m" ? 300 : 3600;
  const now = Math.floor(Date.now() / 1000);
  const rows = await roundsSince(feedCfg.id, now - step * 500);
  const buckets = new Map<number, Round[]>();
  for (const r of rows) {
    const t = Math.floor(r.updatedAt / step) * step;
    const b = buckets.get(t);
    if (b) b.push(r);
    else buckets.set(t, [r]);
  }
  const fmt = (v: bigint) => formatUnits(v, feedCfg.decimals);
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, rs]) => {
      let h = rs[0].answer;
      let l = rs[0].answer;
      for (const r of rs) {
        if (r.answer > h) h = r.answer;
        if (r.answer < l) l = r.answer;
      }
      return { t, o: fmt(rs[0].answer), h: fmt(h), l: fmt(l), c: fmt(rs[rs.length - 1].answer) };
    });
}

// ───────────────────────── oracle round poller ─────────────────────────

const MAX_WALK = 600;
const BATCH = 50;

/** Store the latest round and walk back through earlier rounds until we reach what is already stored or the backfill window. */
async function syncFeed(read: FeedRead, nowSec: number): Promise<number> {
  if (!read.ok || read.roundId === null || read.answer === null || read.updatedAt === null) return 0;
  const feedId = read.feed.id;
  const stored = await maxRoundId(feedId);
  let inserted = await insertRounds(feedId, [{ roundId: read.roundId, answer: read.answer, updatedAt: read.updatedAt }]);
  const cutoff = nowSec - env.backfillHours * 3600;
  const phaseBase = (read.roundId >> 64n) << 64n;
  let cursor = read.roundId - 1n;
  if (stored !== null && stored >= read.roundId) return inserted; // nothing new
  const floor = stored; // stop at already-stored history
  let walked = 0;
  while (cursor > phaseBase && walked < MAX_WALK) {
    const ids: bigint[] = [];
    for (let i = 0; i < BATCH && cursor > phaseBase && (floor === null || cursor > floor); i++, cursor--) ids.push(cursor);
    if (ids.length === 0) break;
    const res = await withRetry(`rounds:${feedId}`, () =>
      client.multicall({
        contracts: ids.map((id) => ({ address: read.feed.address as Address, abi: aggregatorAbi, functionName: "getRoundData", args: [id] }) as const),
        allowFailure: true,
      }),
    );
    const got: Round[] = [];
    let reachedCutoff = false;
    let failures = 0;
    res.forEach((r) => {
      if (r.status !== "success") {
        failures++;
        return;
      }
      const [rid, ans, , upd] = r.result as readonly [bigint, bigint, bigint, bigint, bigint];
      const u = Number(upd);
      if (u === 0) return;
      got.push({ roundId: rid, answer: ans, updatedAt: u });
      if (u < cutoff) reachedCutoff = true;
    });
    inserted += await insertRounds(feedId, got);
    walked += ids.length;
    if (reachedCutoff || failures === ids.length) break;
    if (floor !== null && cursor <= floor) break;
  }
  return inserted;
}

let pollTimer: NodeJS.Timeout | null = null;
let polling = false;

export async function pollOnce(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const snap = await getSnapshot(true);
    if (!snap) return;
    const now = Math.floor(Date.now() / 1000);
    let total = 0;
    for (const read of snap.feeds.values()) {
      try {
        total += await syncFeed(read, now);
      } catch (err) {
        logger.warn({ feed: read.feed.id, err: (err as Error).message?.slice(0, 200) }, "round sync failed");
      }
    }
    if (total > 0) logger.info({ inserted: total }, "oracle rounds stored");
  } finally {
    polling = false;
  }
}

export function startPoller() {
  void pollOnce();
  pollTimer = setInterval(() => void pollOnce(), env.pollIntervalMs);
  pollTimer.unref();
}

export function stopPoller() {
  if (pollTimer) clearInterval(pollTimer);
}
