/** Live market reads straight from the Chainlink feeds on Robinhood Chain (multicall). Mirrors apps/api/src/markets.ts state rules. */
import { formatUnits, type Address, type PublicClient } from "viem";
import { feedById, feeds, markets, type MarketEntry } from "@squawk/config";
import { aggregatorAbi, stockTokenAbi, withRetry } from "./chain";

export type MarketState = "OPEN" | "CLOSE_ONLY" | "HALTED" | "GATED";

export interface MarketView {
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
  note?: string;
}

interface FeedRead { ok: boolean; roundId: bigint | null; answer: bigint | null; updatedAt: number | null; decimals: number | null }
interface Snapshot { at: number; block: bigint | null; feeds: Map<string, FeedRead>; paused: Map<string, boolean | null> }

const CACHE_MS = 15_000;

export class MarketReader {
  private snap: Snapshot | null = null;
  private inflight: Promise<Snapshot> | null = null;
  constructor(private client: PublicClient) {}

  private async read(): Promise<Snapshot> {
    const feedCalls = feeds.flatMap((f) => [
      { address: f.address as Address, abi: aggregatorAbi, functionName: "latestRoundData" } as const,
      { address: f.address as Address, abi: aggregatorAbi, functionName: "decimals" } as const,
    ]);
    const stock = markets.filter((m) => m.stockToken && m.kind !== "CRYPTO");
    const pausedCalls = stock.map((m) => ({ address: m.stockToken as Address, abi: stockTokenAbi, functionName: "oraclePaused" }) as const);
    const [block, res] = await Promise.all([
      this.client.getBlockNumber().catch(() => null),
      withRetry(() => this.client.multicall({ contracts: [...feedCalls, ...pausedCalls], allowFailure: true })),
    ]);
    const out = new Map<string, FeedRead>();
    feeds.forEach((f, i) => {
      const lr = res[i * 2];
      const dec = res[i * 2 + 1];
      const decimals = dec.status === "success" ? Number(dec.result) : null;
      if (lr.status === "success") {
        const [roundId, answer, , updatedAt] = lr.result as readonly [bigint, bigint, bigint, bigint, bigint];
        out.set(f.id, { ok: true, roundId, answer, updatedAt: Number(updatedAt), decimals });
      } else out.set(f.id, { ok: false, roundId: null, answer: null, updatedAt: null, decimals });
    });
    const paused = new Map<string, boolean | null>();
    stock.forEach((m, i) => {
      const r = res[feeds.length * 2 + i];
      paused.set(m.id, r.status === "success" ? Boolean(r.result) : null);
    });
    return { at: Date.now(), block, feeds: out, paused };
  }

  async snapshot(): Promise<Snapshot | null> {
    if (this.snap && Date.now() - this.snap.at < CACHE_MS) return this.snap;
    if (!this.inflight) {
      this.inflight = this.read()
        .then((s) => (this.snap = s))
        .finally(() => (this.inflight = null));
    }
    try {
      return await this.inflight;
    } catch {
      return this.snap;
    }
  }

  private build(m: MarketEntry, s: Snapshot | null, now: number): MarketView {
    const f = m.feedId ? feedById(m.feedId) : undefined;
    const v: MarketView = {
      id: m.id, label: m.label, base: m.base, kind: m.kind, launch: m.launch,
      feed: f ? { id: f.id, description: f.description, address: f.address } : null,
      index: null, indexRaw: null, decimals: null, roundId: null, updatedAt: null, ageSec: null,
      state: "GATED", stateReason: null, oraclePaused: null, ...(m.note ? { note: m.note } : {}),
    };
    if (!f) {
      v.stateReason = "No verified price feed on Robinhood Chain";
      return v;
    }
    const r = s?.feeds.get(f.id);
    const paused = s?.paused.get(m.id) ?? null;
    v.oraclePaused = paused;
    if (!r || !r.ok || r.answer === null || r.updatedAt === null) {
      v.state = "HALTED";
      v.stateReason = "Feed read failed";
      return v;
    }
    const dec = r.decimals ?? f.decimals;
    v.decimals = dec;
    v.roundId = r.roundId?.toString() ?? null;
    v.updatedAt = r.updatedAt;
    v.ageSec = Math.max(0, now - r.updatedAt);
    if (r.answer <= 0n) {
      v.state = "HALTED";
      v.stateReason = "Feed answer is not positive";
      return v;
    }
    v.index = formatUnits(r.answer, dec);
    v.indexRaw = r.answer.toString();
    if (r.updatedAt > now + 60) [v.state, v.stateReason] = ["HALTED", "Feed timestamp is in the future"];
    else if (v.ageSec > f.maxAgeCloseSec) [v.state, v.stateReason] = ["HALTED", `Feed older than ${Math.round(f.maxAgeCloseSec / 3600)} h`];
    else if (v.ageSec > f.maxAgeOpenSec) [v.state, v.stateReason] = ["CLOSE_ONLY", `Feed older than ${Math.round(f.maxAgeOpenSec / 3600)} h`];
    else if (paused === true) [v.state, v.stateReason] = ["CLOSE_ONLY", "Stock token oracle paused (corporate action)"];
    else v.state = "OPEN";
    return v;
  }

  async list(): Promise<{ asOfBlock: string | null; markets: MarketView[] }> {
    const s = await this.snapshot();
    const now = Math.floor(Date.now() / 1000);
    return { asOfBlock: s?.block?.toString() ?? null, markets: markets.map((m) => this.build(m, s, now)) };
  }

  async get(id: string): Promise<MarketView | null> {
    const m = markets.find((x) => x.id.toLowerCase() === id.toLowerCase());
    if (!m) return null;
    return this.build(m, await this.snapshot(), Math.floor(Date.now() / 1000));
  }

  /** true once at least one read succeeded recently */
  healthy(): boolean {
    return !!this.snap && Date.now() - this.snap.at < 5 * 60_000;
  }
}
