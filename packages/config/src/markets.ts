export type MarketKind = "CRYPTO" | "EQUITY" | "ETF";
export interface MarketEntry {
  id: string; label: string; base: string; kind: MarketKind; feedId: string | null;
  stockToken?: `0x${string}`; aliases: string[]; launch: "stage2" | "after-checks" | "gated";
  depthUsd: number; note?: string;
}
export const markets: MarketEntry[] = [
  { id: "BTC-USD", label: "Bitcoin", base: "BTC", kind: "CRYPTO", feedId: "BTC/USD", aliases: ["btc", "bitcoin"], launch: "stage2", depthUsd: 40_000_000 },
  { id: "ETH-USD", label: "Ether", base: "ETH", kind: "CRYPTO", feedId: "ETH/USD", aliases: ["eth", "ether", "ethereum"], launch: "stage2", depthUsd: 20_000_000 },
  { id: "TSLA-USD", label: "Tesla", base: "TSLA", kind: "EQUITY", feedId: "TSLA/USD", stockToken: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", aliases: ["tsla", "tesla"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "NVDA-USD", label: "NVIDIA", base: "NVDA", kind: "EQUITY", feedId: "NVDA/USD", stockToken: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", aliases: ["nvda", "nvidia"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "AAPL-USD", label: "Apple", base: "AAPL", kind: "EQUITY", feedId: "AAPL/USD", stockToken: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", aliases: ["aapl", "apple"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "COIN-USD", label: "Coinbase", base: "COIN", kind: "EQUITY", feedId: "COIN/USD", stockToken: "0x6330D8C3178a418788dF01a47479c0ce7CCF450b", aliases: ["coin"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "MSTR-USD", label: "Strategy", base: "MSTR", kind: "EQUITY", feedId: "MSTR/USD", stockToken: "0xec262a75e413fAfD0dF80480274532C79D42da09", aliases: ["mstr", "strategy", "microstrategy"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "SPY-USD", label: "S&P 500 (SPY)", base: "SPY", kind: "ETF", feedId: "SPY/USD", stockToken: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C", aliases: ["spy", "s&p", "spx"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "QQQ-USD", label: "Nasdaq-100 (QQQ)", base: "QQQ", kind: "ETF", feedId: "QQQ/USD", stockToken: "0xD5f3879160bc7c32ebb4dC785F8a4F505888de68", aliases: ["qqq", "nasdaq"], launch: "after-checks", depthUsd: 4_000_000 },
  { id: "SILVER-USD", label: "Silver (SLV ETF)", base: "SLV", kind: "ETF", feedId: "SLV/USD", stockToken: "0x411eFb0E7f985935DAec3D4C3ebaEa0d0AD7D89f", aliases: ["silver", "slv"], launch: "after-checks", depthUsd: 4_000_000, note: "Tracks the SLV ETF, not spot silver." },
  { id: "OIL-USD", label: "Oil (USO ETF)", base: "USO", kind: "ETF", feedId: "USO/USD", stockToken: "0xa30FA36Db767ad9eD3f7a60fC79526fB4d56D344", aliases: ["oil", "uso", "crude"], launch: "after-checks", depthUsd: 4_000_000, note: "Tracks the USO ETF, not spot crude." },
  { id: "GOLD-USD", label: "Gold (GLD ETF)", base: "GLD", kind: "ETF", feedId: null, stockToken: "0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e", aliases: ["gold", "gld"], launch: "gated", depthUsd: 4_000_000, note: "Coming when a verified price feed exists." },
];
export const marketById = (id: string) => markets.find((m) => m.id.toLowerCase() === id.toLowerCase());
