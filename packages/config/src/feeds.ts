export interface FeedEntry {
  id: string; description: string; address: `0x${string}`; decimals: 8;
  maxAgeOpenSec: number; maxAgeCloseSec: number; vId: string; asOf: string;
}
const asOf = "2026-12-17";
// maxAge values from V10 sampling (7 days of rounds, docs/verification-log.md): heartbeat + margin.
export const feeds: FeedEntry[] = [
  { id: "BTC/USD", description: "BTC / USD", address: "0xa2c5184bF03d373Dc9dE4876eb4Bce595B460251", decimals: 8, maxAgeOpenSec: 10 * 3600, maxAgeCloseSec: 12 * 3600, vId: "V10", asOf },
  { id: "CBBTC/USD", description: "CBBTC / USD", address: "0x0009cD492adf8167f9eEBf1293556A673530a21a", decimals: 8, maxAgeOpenSec: 26 * 3600, maxAgeCloseSec: 30 * 3600, vId: "V10", asOf },
  { id: "ETH/USD", description: "ETH / USD", address: "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9", decimals: 8, maxAgeOpenSec: 10 * 3600, maxAgeCloseSec: 12 * 3600, vId: "V10", asOf },
  { id: "USDG/USD", description: "USDG / USD", address: "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2", decimals: 8, maxAgeOpenSec: 26 * 3600, maxAgeCloseSec: 30 * 3600, vId: "V10", asOf },
  { id: "USDC/USD", description: "USDC / USD", address: "0x9e6f4605992a899eE2999999F3Ec80C41F452546", decimals: 8, maxAgeOpenSec: 26 * 3600, maxAgeCloseSec: 30 * 3600, vId: "V10", asOf },
  { id: "USDT/USD", description: "USDT / USD", address: "0xbf3550B6fAe1671da7C238Af12e03Ac586BEf3B1", decimals: 8, maxAgeOpenSec: 26 * 3600, maxAgeCloseSec: 30 * 3600, vId: "V10", asOf },
  { id: "WBTC/USD", description: "WBTC / USD", address: "0x62107b0d3adA75fc1697fD342d99eed947a3aA5E", decimals: 8, maxAgeOpenSec: 10 * 3600, maxAgeCloseSec: 12 * 3600, vId: "V10", asOf },
  { id: "TSLA/USD", description: "RHTSLA / USD", address: "0x4A1166a659A55625345e9515b32adECea5547C38", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "NVDA/USD", description: "RHNVDA / USD", address: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "AAPL/USD", description: "Robinhood AAPL / USD", address: "0x6B22A786bAa607d76728168703a39Ea9C99f2cD0", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "SPY/USD", description: "RHSPY / USD", address: "0x319724394D3A0e3669269846abE664Cd621f9f6A", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "QQQ/USD", description: "Robinhood QQQ / USD", address: "0x80901d846d5D7B030F26B480776EE3b29374C2ae", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "COIN/USD", description: "Robinhood COIN / USD", address: "0xA3a468A452940B7D6b69991207B508c609a98Ef2", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "MSTR/USD", description: "Robinhood MSTR / USD", address: "0x396118bdFB181e6240E74D243F266B061c0edc3D", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "SLV/USD", description: "Robinhood SLV / USD", address: "0x209b73908e92Ae021826eD79609845451Ecba2ce", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
  { id: "USO/USD", description: "RHUSO / USD", address: "0x75a9c76Ef439e2C7c2E5a34Ab105EcFe3766431c", decimals: 8, maxAgeOpenSec: 2 * 3600, maxAgeCloseSec: 4 * 86400, vId: "V12", asOf },
];
export const feedById = (id: string) => feeds.find((f) => f.id === id);
