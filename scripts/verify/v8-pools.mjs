// V8 — live Uniswap v4 pool inventory on 4663 for Squawk's spot pairs.
// 1. Finds the PoolManager deployment block (binary search on eth_getCode against an archive RPC).
// 2. Scans PoolManager `Initialize` logs in ≤10M-block chunks, filtered on the indexed currency0 AND currency1
//    topics so both sides are among USDG, WETH, cbBTC, native ETH, USDC, USDT and the §2.2 stock tokens
//    (the spot pairs Squawk can price with a feed). Pools against unlisted tokens are out of scope.
// 3. Reads StateView getSlot0 / getLiquidity at a pinned head block and values the in-range virtual reserves
//    (L/√P and L·√P) with the Chainlink feeds, and the pool-vs-feed price deviation.
// In-range virtual reserves are a depth proxy, NOT TVL (v4 is a singleton; per-pool balances are not stored).
// Usage: node scripts/verify/v8-pools.mjs   (ARCHIVE_RPC_4663 defaults to https://robinhood.drpc.org)
import { rpc, read, tryRead, pinBlock, saveCheck, j, A, STOCKS, FEEDS, ERC20, AGG, viem, hexBlock } from "./lib.mjs";

const ARCHIVE = process.env.ARCHIVE_RPC_4663 ?? "https://robinhood.drpc.org";
const STATEVIEW = viem.parseAbi([
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32) view returns (uint128)",
]);
const INIT = viem.parseAbiItem(
  "event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
);
const TOPIC0 = viem.toEventSelector(INIT);

const head = await pinBlock();

// deployment block
let lo = 0n, hi = head.number;
while (lo < hi) {
  const mid = (lo + hi) / 2n;
  const c = await rpc("eth_getCode", [A.PoolManager, hexBlock(mid)], ARCHIVE);
  if (c.length > 2) hi = mid; else lo = mid + 1n;
}
const deployBlock = lo;
console.error("PoolManager deploy block", deployBlock);

const WATCH = {
  [A.USDG.toLowerCase()]: "USDG", [A.WETH.toLowerCase()]: "WETH", [A.cbBTC.toLowerCase()]: "cbBTC",
  "0x0000000000000000000000000000000000000000": "ETH(native)", [A.USDC.toLowerCase()]: "USDC", [A.USDT.toLowerCase()]: "USDT",
};
for (const [s, a] of Object.entries(STOCKS)) WATCH[a.toLowerCase()] = s;
const pad = (a) => "0x" + a.slice(2).toLowerCase().padStart(64, "0");
const watchTopics = Object.keys(WATCH).map(pad);

const CHUNK = 9_999_999n;
const logs = new Map();
// adaptive split: the public RPC caps a query at 10M blocks and 10,000 results
async function scan(from, to, topics) {
  try {
    const got = await rpc("eth_getLogs", [{ address: A.PoolManager, topics, fromBlock: hexBlock(from), toBlock: hexBlock(to) }]);
    for (const l of got) logs.set(l.topics[1], l);
  } catch (e) {
    if (!/exceed|limit|range/i.test(e.message) || to - from < 1000n) throw e;
    const mid = (from + to) / 2n;
    await scan(from, mid, topics);
    await scan(mid + 1n, to, topics);
  }
}
for (let from = deployBlock; from <= head.number; from += CHUNK + 1n) {
  const to = from + CHUNK > head.number ? head.number : from + CHUNK;
  // topics: [event, id, currency0, currency1] — both currencies must be watched (feed-priced) assets
  await scan(from, to, [TOPIC0, null, watchTopics, watchTopics]);
  console.error("scanned to", to, "pools so far", logs.size);
}

// USD price per whole token from feeds (8 dp → float only for reporting)
const FEED_OF = {
  USDG: FEEDS["USDG/USD"], WETH: FEEDS["ETH/USD"], "ETH(native)": FEEDS["ETH/USD"], cbBTC: FEEDS["CBBTC/USD"],
  USDC: FEEDS["USDC/USD"], USDT: FEEDS["USDT/USD"],
};
for (const s of Object.keys(STOCKS)) if (FEEDS[s + "/USD"]) FEED_OF[s] = FEEDS[s + "/USD"];
const usd = {};
for (const [s, f] of Object.entries(FEED_OF)) {
  const r = await read(f, AGG, "latestRoundData", [], head.number);
  usd[s] = Number(r[1]) / 1e8;
}

const decCache = {};
async function meta(addr) {
  const k = addr.toLowerCase();
  if (decCache[k]) return decCache[k];
  if (k === "0x0000000000000000000000000000000000000000") return (decCache[k] = { symbol: "ETH", decimals: 18 });
  const d = await tryRead(addr, ERC20, "decimals", [], head.number);
  const s = await tryRead(addr, ERC20, "symbol", [], head.number);
  return (decCache[k] = { symbol: s.ok ? s.value : "?", decimals: d.ok ? Number(d.value) : null });
}

// Multicall3 aggregate3 batches of StateView reads (thousands of pools exist; sequential reads are too slow)
const MC = viem.parseAbi([
  "struct Call3 { address target; bool allowFailure; bytes callData; }",
  "struct Result { bool success; bytes returnData; }",
  "function aggregate3(Call3[] calls) payable returns (Result[] returnData)",
]);
const evs = [...logs.values()].map((l) => ({ l, ev: viem.decodeEventLog({ abi: [INIT], data: l.data, topics: l.topics }) }));
const state = new Map();
for (let i = 0; i < evs.length; i += 250) {
  const part = evs.slice(i, i + 250);
  const calls = part.flatMap(({ ev }) => [
    { target: A.StateView, allowFailure: true, callData: viem.encodeFunctionData({ abi: STATEVIEW, functionName: "getSlot0", args: [ev.args.id] }) },
    { target: A.StateView, allowFailure: true, callData: viem.encodeFunctionData({ abi: STATEVIEW, functionName: "getLiquidity", args: [ev.args.id] }) },
  ]);
  const res = await read(A.Multicall3, MC, "aggregate3", [calls], head.number);
  if (i % 2500 === 0) console.error("state read", i, "/", evs.length);
  part.forEach(({ ev }, k) => {
    const s0 = viem.decodeFunctionResult({ abi: STATEVIEW, functionName: "getSlot0", data: res[2 * k].returnData });
    const L = viem.decodeFunctionResult({ abi: STATEVIEW, functionName: "getLiquidity", data: res[2 * k + 1].returnData });
    state.set(ev.args.id, { s0, L });
  });
}

const pools = [];
for (const { l, ev } of evs) {
  const { id, currency0, currency1, fee, tickSpacing, hooks } = ev.args;
  const { s0, L } = state.get(id);
  if (L === 0n) continue; // no in-range liquidity: not a listing candidate; counted below
  const [m0, m1] = [await meta(currency0), await meta(currency1)];
  const sqrtP = Number(s0[0]) / 2 ** 96;
  const p = {
    poolId: id, currency0, currency1, symbol0: WATCH[currency0.toLowerCase()] ?? m0.symbol, symbol1: WATCH[currency1.toLowerCase()] ?? m1.symbol,
    fee, dynamicFee: fee === 0x800000, tickSpacing, hooks, initBlock: BigInt(l.blockNumber).toString(),
    sqrtPriceX96: s0[0].toString(), tick: s0[1], lpFee: s0[3], liquidity: L.toString(),
  };
  if (m0.decimals != null && m1.decimals != null && sqrtP > 0) {
    const price1per0 = sqrtP ** 2 * 10 ** (m0.decimals - m1.decimals);
    p.price1per0 = price1per0;
    const v0 = Number(L) / sqrtP / 10 ** m0.decimals; // virtual in-range reserves (whole tokens)
    const v1 = (Number(L) * sqrtP) / 10 ** m1.decimals;
    const u0 = usd[p.symbol0], u1 = usd[p.symbol1];
    if (u0 != null && u1 != null) {
      p.inRangeVirtualUsd = Math.round(v0 * u0 + v1 * u1);
      p.feedDevBps = Math.round(((price1per0 * u1) / u0 - 1) * 10_000);
    } else if (u1 != null) p.inRangeVirtualUsd = Math.round(2 * v1 * u1);
    else if (u0 != null) p.inRangeVirtualUsd = Math.round(2 * v0 * u0);
  }
  pools.push(p);
}
const zeroLiquidity = evs.length - pools.length;
pools.sort((a, b) => (b.inRangeVirtualUsd ?? -1) - (a.inRangeVirtualUsd ?? -1));

const MIN_USD = 25_000; // minSpotLiquidityUsd [DEFAULT]
const ZERO = "0x0000000000000000000000000000000000000000";
const candidates = pools.filter(
  (p) => (p.inRangeVirtualUsd ?? 0) >= MIN_USD && p.feedDevBps != null && Math.abs(p.feedDevBps) <= 150 && p.hooks === ZERO,
);
const out = {
  id: "V8", block: head.number, deployBlock, poolsScanned: logs.size, poolsWithZeroLiquidity: zeroLiquidity, poolsWithLiquidity: pools.length, feedUsd: usd,
  method: "Initialize logs filtered by watched currencies; StateView at pinned block; depth = in-range virtual reserves valued at feeds",
  listingRule: "in-range virtual USD ≥ 25,000, |pool−feed| ≤ 150 bps, no hook (hooked pools need source review)",
  candidates: candidates.map((p) => ({ pair: `${p.symbol0}/${p.symbol1}`, poolId: p.poolId, fee: p.fee, tickSpacing: p.tickSpacing, usd: p.inRangeVirtualUsd, devBps: p.feedDevBps })),
  // keep every pool between two watched (feed-priced) assets, plus the 50 deepest others
  pools: pools.filter((p, i) => p.feedDevBps != null || i < 50),
};
console.log(j({ ...out, pools: pools.slice(0, 40) }));
saveCheck("V8", out);
