/** Index prices for the engine: live Chainlink reads via markets.ts, replaceable in tests. */
import { marketById, type MarketKind } from "@squawk/config";
import { feedAnswerToPrice, WAD } from "@squawk/perps-math";
import { getMarket, type MarketState } from "./markets";

export interface EngineQuote {
  id: string;
  kind: MarketKind;
  launch: "stage2" | "after-checks" | "gated";
  state: MarketState;
  stateReason: string | null;
  /** index price, USD 1e18 per base unit; null when the feed is missing or unreadable */
  price: bigint | null;
  /** vAMM virtual depth, USD 1e18 */
  depthUsd: bigint;
}

export type PriceSource = (marketId: string) => Promise<EngineQuote | null>;

const live: PriceSource = async (marketId) => {
  const cfg = marketById(marketId);
  if (!cfg) return null;
  const m = await getMarket(cfg.id);
  if (!m) return null;
  let price: bigint | null = null;
  if (m.indexRaw && m.decimals !== null) {
    try {
      price = feedAnswerToPrice(BigInt(m.indexRaw), m.decimals);
    } catch {
      price = null;
    }
  }
  return { id: cfg.id, kind: cfg.kind, launch: cfg.launch, state: m.state, stateReason: m.stateReason, price, depthUsd: BigInt(cfg.depthUsd) * WAD };
};

let source: PriceSource = live;
export const setPriceSource = (s: PriceSource | null) => {
  source = s ?? live;
};
export const quoteOf = (marketId: string) => source(marketId);
