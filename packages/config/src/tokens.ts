export type TokenRole = "collateral" | "spot" | "stock";
export interface TokenEntry {
  symbol: string; name: string; address: `0x${string}`; decimals: number;
  role: TokenRole; enabled: boolean; vId: string; asOf: string; note?: string;
}
const asOf = "2026-12-17";
export const tokens: TokenEntry[] = [
  { symbol: "USDG", name: "Global Dollar", address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", decimals: 6, role: "collateral", enabled: true, vId: "V3", asOf, note: "Primary collateral, LP vault asset, fee unit. Issuer: Paxos (can freeze)." },
  { symbol: "cbBTC", name: "Coinbase Wrapped BTC", address: "0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4", decimals: 8, role: "collateral", enabled: true, vId: "V2", asOf, note: "Capped secondary collateral, 80% weight. Provenance pending V2." },
  { symbol: "USDC", name: "USD Coin (bridged)", address: "0x80e0e24718dbFcad49ECAA6F1e6C89A190586cA8", decimals: 6, role: "collateral", enabled: false, vId: "V4", asOf, note: "Disabled until V4." },
  { symbol: "USDT", name: "Tether USD (bridged)", address: "0xe246bc49b0598d7cd9f0ead48b885034f1254380", decimals: 6, role: "spot", enabled: false, vId: "V5", asOf, note: "Disabled until V5." },
  { symbol: "WETH", name: "Wrapped Ether", address: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73", decimals: 18, role: "spot", enabled: true, vId: "V1", asOf },
  { symbol: "WBTC", name: "Wrapped BTC (canonical)", address: "0x6bac06600D220Ac5Ac281AD1f504D2Cf0F90F6e6", decimals: 8, role: "spot", enabled: false, vId: "V1", asOf, note: "Effectively empty. Disabled." },
  { symbol: "TSLA", name: "Tesla • Robinhood Token", address: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "NVDA", name: "NVIDIA • Robinhood Token", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "AAPL", name: "Apple • Robinhood Token", address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust • Robinhood Token", address: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "QQQ", name: "Invesco QQQ • Robinhood Token", address: "0xD5f3879160bc7c32ebb4dC785F8a4F505888de68", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "COIN", name: "Coinbase • Robinhood Token", address: "0x6330D8C3178a418788dF01a47479c0ce7CCF450b", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "MSTR", name: "Strategy Inc. • Robinhood Token", address: "0xec262a75e413fAfD0dF80480274532C79D42da09", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "SLV", name: "iShares Silver Trust • Robinhood Token", address: "0x411eFb0E7f985935DAec3D4C3ebaEa0d0AD7D89f", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "USO", name: "United States Oil Fund • Robinhood Token", address: "0xa30FA36Db767ad9eD3f7a60fC79526fB4d56D344", decimals: 18, role: "stock", enabled: true, vId: "V12", asOf },
  { symbol: "GLD", name: "SPDR Gold Trust • Robinhood Token", address: "0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e", decimals: 18, role: "stock", enabled: true, vId: "V13", asOf, note: "Token verified; no price feed on 4663, so no GLD market." },
];
