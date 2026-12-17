// V12 — stock-token facts: oraclePaused(), uiMultiplier(), decimals, runtime code hash, EIP-1967 beacon slot and
// the beacon's implementation, compared against the fingerprint in spec §2.2. Also re-reads the deny-list
// look-alikes so their status is on record. The creator address cannot be read over JSON-RPC (needs an explorer
// or a trace API); it is recorded as not verified.
// Usage: node scripts/verify/v12-stocks.mjs
import { tryRead, getCode, getStorage, codeHash, slotToAddress, pinBlock, saveCheck, j, STOCKS, ERC20, viem, hexBlock } from "./lib.mjs";

const EXPECT = {
  beaconImpl: "0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2",
  runtimeCodehash: "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630",
  creator: "0x4783C67b63dE2B358Ac5951a7D41F47A38F3C046",
};
const BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";
const ABI = viem.parseAbi([
  "function oraclePaused() view returns (bool)",
  "function uiMultiplier() view returns (uint256)",
  "function implementation() view returns (address)",
  "function owner() view returns (address)",
]);
const DENY = {
  impostorWBTC: "0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101",
  emptyCbBTC: "0xd3FCec4E6C6bF5D7369A912Dd52AB810F9b266d1",
  usdt0NoCode: "0x3bde42a1da8f1d95564f2c4a51a0cf73a725674c",
  lookalike1: "0x1c8a973a8788C4A57371BEd1611830a83FD580F4",
  lookalike2: "0xFED508E349C47F669E57c1A1Ba476E5E0e6b918e",
  lookalike3: "0xC7C2a1DbA2d58354F4DE66869D607BEC64Cfdff7",
};

const head = await pinBlock();
const B = hexBlock(head.number);
const stocks = {};
for (const [sym, a] of Object.entries(STOCKS)) {
  const code = await getCode(a, B);
  const r = { address: a, codeBytes: (code.length - 2) / 2, codehash: codeHash(code) };
  for (const f of ["name", "symbol", "decimals", "totalSupply"]) {
    const v = await tryRead(a, ERC20, f, [], head.number);
    r[f] = v.ok ? v.value : null;
  }
  const op = await tryRead(a, ABI, "oraclePaused", [], head.number);
  r.oraclePaused = op.ok ? op.value : "error: " + op.error;
  const um = await tryRead(a, ABI, "uiMultiplier", [], head.number);
  r.uiMultiplierRaw = um.ok ? um.value.toString() : "error: " + um.error;
  if (um.ok) r.uiMultiplier = Number(um.value) / 1e18;
  const bw = await getStorage(a, BEACON_SLOT, B);
  if (BigInt(bw) !== 0n) {
    r.beacon = slotToAddress(bw);
    const bi = await tryRead(r.beacon, ABI, "implementation", [], head.number);
    r.beaconImplementation = bi.ok ? bi.value : null;
    if (bi.ok) r.implCodehash = codeHash(await getCode(bi.value, B));
  }
  r.matchesRuntimeCodehash = r.codehash === EXPECT.runtimeCodehash;
  r.matchesBeaconImpl = r.beaconImplementation?.toLowerCase() === EXPECT.beaconImpl.toLowerCase();
  stocks[sym] = r;
}
const deny = {};
for (const [k, a] of Object.entries(DENY)) {
  const code = await getCode(a, B);
  const r = { address: a, codeBytes: (code.length - 2) / 2, codehash: codeHash(code) };
  for (const f of ["name", "symbol", "decimals", "totalSupply"]) {
    const v = await tryRead(a, ERC20, f, [], head.number);
    r[f] = v.ok ? v.value : null;
  }
  r.matchesStockFingerprint = r.codehash === EXPECT.runtimeCodehash;
  deny[k] = r;
}
const out = {
  id: "V12", block: head.number, expectedFingerprint: EXPECT, stocks, denyList: deny,
  notVerified: [
    "creator address 0x4783…C046: needs explorer / trace API (blockscout API behind a Cloudflare challenge from this sandbox)",
    "feed schedule 24/5 and 'multiplier already in feed': documentation claims, not readable on-chain; V10 gap data is consistent with market-hours updates",
    "oraclePaused() semantics during a corporate action: only the current value can be read; no historical pause observed in this run",
  ],
};
console.log(j(out));
saveCheck("V12", out);
