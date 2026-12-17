// Shared helpers for scripts/verify/*. Read-only JSON-RPC against Robinhood Chain (4663).
// No keys, no writes. RPC from env RPC_URL_4663 (default public RPC); retries with backoff
// because the public endpoint drops TLS under load (spec §2.1).
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RPC = process.env.RPC_URL_4663 ?? "https://rpc.mainnet.chain.robinhood.com";

// viem is installed in the workspace under apps/api; resolve it from there.
async function loadViem() {
  try {
    return await import("viem");
  } catch {
    const req = createRequire(join(ROOT, "apps", "api", "package.json"));
    return await import(pathToFileURL(req.resolve("viem")).href);
  }
}
export const viem = await loadViem();

let id = 0;
export async function rpc(method, params = [], url = RPC, tries = 6) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      });
      const text = await r.text();
      let j;
      try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`); }
      if (j.error) {
        const e = new Error(j.error.message ?? JSON.stringify(j.error));
        e.rpc = j.error;
        // deterministic errors (reverts, bad params) are not retried
        if (j.error.code === 3 || /revert|invalid|exceed|range|limit/i.test(j.error.message ?? "")) throw e;
        last = e;
      } else return j.result;
    } catch (e) {
      if (e.rpc) throw e;
      last = e;
    }
    await new Promise((res) => setTimeout(res, 400 * 2 ** i));
  }
  throw last;
}

export const hexBlock = (n) => "0x" + BigInt(n).toString(16);

export async function call(to, data, block = "latest", overrides) {
  const params = [{ to, data }, typeof block === "bigint" || typeof block === "number" ? hexBlock(block) : block];
  if (overrides) params.push(overrides);
  return rpc("eth_call", params);
}

/** ABI read via viem encode/decode over our retrying rpc(). */
export async function read(address, abi, functionName, args = [], block = "latest") {
  const data = viem.encodeFunctionData({ abi, functionName, args });
  const out = await call(address, data, block);
  return viem.decodeFunctionResult({ abi, functionName, data: out });
}

export async function tryRead(address, abi, functionName, args = [], block = "latest") {
  try {
    return { ok: true, value: await read(address, abi, functionName, args, block) };
  } catch (e) {
    return { ok: false, error: String(e.message ?? e).slice(0, 200) };
  }
}

export async function getCode(a, block = "latest") {
  return rpc("eth_getCode", [a, typeof block === "string" ? block : hexBlock(block)]);
}
export async function getStorage(a, slot, block = "latest") {
  return rpc("eth_getStorageAt", [a, slot, typeof block === "string" ? block : hexBlock(block)]);
}
export const codeHash = (code) => (code === "0x" ? null : viem.keccak256(code));
export const slotToAddress = (w) => viem.getAddress("0x" + w.slice(-40));

export async function pinBlock() {
  const n = BigInt(await rpc("eth_blockNumber"));
  const b = await rpc("eth_getBlockByNumber", [hexBlock(n), false]);
  return { number: n, timestamp: Number(BigInt(b.timestamp)), hash: b.hash };
}

// ---- results store: docs/verification.json (machine-readable) ----
export const JSON_PATH = join(ROOT, "docs", "verification.json");
export function loadResults() {
  if (existsSync(JSON_PATH)) return JSON.parse(readFileSync(JSON_PATH, "utf8"));
  return { chainId: 4663, rpc: RPC, date: "2026-12-17", checks: {} };
}
export function saveCheck(key, result) {
  mkdirSync(dirname(JSON_PATH), { recursive: true });
  const all = loadResults();
  all.checks[key] = { ...result, ranAt: new Date().toISOString() };
  writeFileSync(JSON_PATH, JSON.stringify(all, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}
export const j = (o) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);

// ---- addresses under verification (spec §2; mirrors packages/config/src) ----
export const A = {
  USDG: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
  cbBTC: "0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4",
  USDC: "0x80e0e24718dbFcad49ECAA6F1e6C89A190586cA8",
  USDT: "0xe246bc49b0598d7cd9f0ead48b885034f1254380",
  WETH: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
  WBTC: "0x6bac06600D220Ac5Ac281AD1f504D2Cf0F90F6e6",
  PoolManager: "0x8366a39CC670B4001A1121B8F6A443A643e40951",
  PositionManager: "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
  V4Quoter: "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94",
  StateView: "0xf3334192d15450cdd385c8b70e03f9a6bd9e673b",
  Permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  PositionDescriptor: "0x9639443158e8c5efa35bd45287bf2effd3d8dc06",
  UniversalRouter: "0x8876789976dEcBfCbBbe364623C63652db8C0904",
  UniversalRouter212: "0x204FAca1764B154221e35c0d20aBb3c525710498",
  Multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
  CREATE2Deployer: "0x4e59b44847b379578588920cA78FbF26c0B4956C",
};
export const STOCKS = {
  TSLA: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d",
  NVDA: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC",
  AAPL: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9",
  SPY: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C",
  QQQ: "0xD5f3879160bc7c32ebb4dC785F8a4F505888de68",
  COIN: "0x6330D8C3178a418788dF01a47479c0ce7CCF450b",
  MSTR: "0xec262a75e413fAfD0dF80480274532C79D42da09",
  SLV: "0x411eFb0E7f985935DAec3D4C3ebaEa0d0AD7D89f",
  USO: "0xa30FA36Db767ad9eD3f7a60fC79526fB4d56D344",
  GLD: "0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e",
};
export const FEEDS = {
  "BTC/USD": "0xa2c5184bF03d373Dc9dE4876eb4Bce595B460251",
  "CBBTC/USD": "0x0009cD492adf8167f9eEBf1293556A673530a21a",
  "ETH/USD": "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9",
  "USDG/USD": "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2",
  "USDC/USD": "0x9e6f4605992a899eE2999999F3Ec80C41F452546",
  "USDT/USD": "0xbf3550B6fAe1671da7C238Af12e03Ac586BEf3B1",
  "WBTC/USD": "0x62107b0d3adA75fc1697fD342d99eed947a3aA5E",
  "TSLA/USD": "0x4A1166a659A55625345e9515b32adECea5547C38",
  "NVDA/USD": "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15",
  "AAPL/USD": "0x6B22A786bAa607d76728168703a39Ea9C99f2cD0",
  "SPY/USD": "0x319724394D3A0e3669269846abE664Cd621f9f6A",
  "QQQ/USD": "0x80901d846d5D7B030F26B480776EE3b29374C2ae",
  "COIN/USD": "0xA3a468A452940B7D6b69991207B508c609a98Ef2",
  "MSTR/USD": "0x396118bdFB181e6240E74D243F266B061c0edc3D",
  "SLV/USD": "0x209b73908e92Ae021826eD79609845451Ecba2ce",
  "USO/USD": "0x75a9c76Ef439e2C7c2E5a34Ab105EcFe3766431c",
};

export const ERC20 = viem.parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
]);
export const AGG = viem.parseAbi([
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)",
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
  "function aggregator() view returns (address)",
  "function phaseId() view returns (uint16)",
]);
