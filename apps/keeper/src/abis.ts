import { parseAbi } from "viem";

export const heartbeatAbi = parseAbi([
  "function beat()",
  "function lastBeat() view returns (uint64)",
  "function resumedAt() view returns (uint64)",
  "function gapSec() view returns (uint32)",
  "function inGrace() view returns (bool)",
]);

export const perpsAbi = parseAbi([
  "function pokeFunding(bytes32 id)",
  "function isLiquidatable(uint256 id) view returns (bool)",
  "function liquidate(uint256 id) returns (uint256 liqFeeUsdg)",
  "function nextPositionId() view returns (uint256)",
]);

export const registryAbi = parseAbi([
  "struct MarketParams { uint256 depthUsd; uint16 maxSkewBps; uint16 maxPremiumBps; uint16 openFeeBps; uint16 mmrBps; uint16 maxLeverage; uint16 oiCapBps; uint32 maxAgeOpenSec; uint32 maxAgeCloseSec; }",
  "struct Market { address feed; uint8 kind; uint8 state; address stockToken; MarketParams params; }",
  "function market(bytes32 id) view returns (Market)",
]);

export const guardianAbi = parseAbi([
  "function owner() view returns (address)",
  "function closeOnlyMarket(address registry, bytes32 id)",
]);

export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);
export const stockTokenAbi = parseAbi(["function oraclePaused() view returns (bool)"]);

export const ON_CHAIN_STATE = ["NONE", "OPEN", "CLOSE_ONLY", "HALTED"] as const;
