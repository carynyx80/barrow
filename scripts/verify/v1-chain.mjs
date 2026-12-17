// V1 — chain params: chainId, head block, block cadence, Cancun opcode support (PUSH0, TSTORE/TLOAD, MCOPY,
// BLOBBASEFEE) via eth_call of raw creation bytecode, Orbit/ArbOS identity via ArbSys precompile,
// second RPC provider, CREATE2 deployer presence (needed for hook mining, V9).
// Usage: node scripts/verify/v1-chain.mjs
import { rpc, call, pinBlock, getCode, codeHash, saveCheck, j, A, hexBlock, viem } from "./lib.mjs";

const out = { id: "V1", status: "verified", notVerified: [] };
const chainId = Number(BigInt(await rpc("eth_chainId")));
const head = await pinBlock();
out.chainId = chainId;
out.block = head.number;
out.blockTimestamp = head.timestamp;

// block cadence over the last 200 blocks
const back = await rpc("eth_getBlockByNumber", [hexBlock(head.number - 200n), false]);
out.avgBlockTimeSec200 = (head.timestamp - Number(BigInt(back.timestamp))) / 200;
const full = await rpc("eth_getBlockByNumber", [hexBlock(head.number), false]);
out.headerFields = {
  baseFeePerGas: full.baseFeePerGas ?? null,
  l1BlockNumber: full.l1BlockNumber ?? null,
  sendCount: full.sendCount ?? null,
  mixHash: full.mixHash,
  gasLimit: full.gasLimit,
};

// opcode probes: eth_call with no `to` executes the data as init code and returns its RETURN data
const probes = {
  PUSH0: { code: "0x5f5ff3", expect: "0x" },
  TSTORE_TLOAD: { code: "0x602a60015d60015c60005260206000f3", expect: "0x" + "2a".padStart(64, "0") },
  MCOPY: { code: "0x602a600052602060006020" + "5e" + "60206020f3", expect: "0x" + "2a".padStart(64, "0") },
  BLOBBASEFEE: { code: "0x4a60005260206000f3", expect: null },
};
out.opcodes = {};
for (const [k, p] of Object.entries(probes)) {
  try {
    const r = await rpc("eth_call", [{ data: p.code, gas: "0x100000" }, hexBlock(head.number)]);
    out.opcodes[k] = { supported: p.expect === null ? true : r === p.expect, returned: r };
  } catch (e) {
    out.opcodes[k] = { supported: false, error: String(e.message).slice(0, 160) };
  }
}
// estimateGas on a creation tx that uses TSTORE (proves the opcode is accepted by gas estimation too)
try {
  out.estimateGasTstoreCreation = BigInt(await rpc("eth_estimateGas", [{ data: probes.TSTORE_TLOAD.code }])).toString();
} catch (e) {
  out.estimateGasTstoreCreation = "error: " + String(e.message).slice(0, 160);
}

// Arbitrum Orbit identity: ArbSys (0x64) arbOSVersion() and arbBlockNumber()
const ARBSYS = "0x0000000000000000000000000000000000000064";
try {
  const v = await call(ARBSYS, "0x051038f2", hexBlock(head.number));
  out.arbOSVersionRaw = BigInt(v).toString(); // ArbOS returns 55 + version
  out.arbOSVersion = Number(BigInt(v)) - 55;
  const bn = await call(ARBSYS, "0xa3b1b31d", hexBlock(head.number));
  out.arbBlockNumber = BigInt(bn).toString();
} catch (e) {
  out.arbOS = "error: " + String(e.message).slice(0, 160);
}
// ArbGasInfo (0x6c) getPricesInWei — Orbit gas model (L2 + L1 data components)
try {
  const r = await call("0x000000000000000000000000000000000000006C", "0x41b247a8", hexBlock(head.number));
  const words = r.slice(2).match(/.{64}/g).map((w) => BigInt("0x" + w).toString());
  out.arbGasInfo_getPricesInWei = {
    perL2Tx: words[0], perL1CalldataByte: words[1], perStorageAllocation: words[2],
    perArbGasBase: words[3], perArbGasCongestion: words[4], perArbGasTotal: words[5],
  };
} catch (e) {
  out.arbGasInfo_getPricesInWei = "error: " + String(e.message).slice(0, 160);
}

// CREATE2 deployer (Arachnid deterministic deployment proxy) used by Deploy.s.sol to mine the hook
const c2 = await getCode(A.CREATE2Deployer, hexBlock(head.number));
out.create2Deployer = { address: A.CREATE2Deployer, codeBytes: (c2.length - 2) / 2, codehash: codeHash(c2) };
out.multicall3 = { codeBytes: ((await getCode(A.Multicall3)).length - 2) / 2 };

// second mainnet RPC provider
const SECOND = process.env.RPC_URL_4663_2 ?? "https://robinhood.drpc.org";
try {
  const cid = Number(BigInt(await rpc("eth_chainId", [], SECOND, 3)));
  const bn = BigInt(await rpc("eth_blockNumber", [], SECOND, 3));
  out.secondRpc = { url: SECOND, chainId: cid, blockNumber: bn.toString(), lagVsPrimary: (head.number - bn).toString() };
} catch (e) {
  out.secondRpc = { url: SECOND, error: String(e.message).slice(0, 160) };
  out.notVerified.push("second RPC: " + String(e.message).slice(0, 80));
}

out.notVerified.push(
  "testnet 46630 RPC/faucet: testnet RPC host is not on this build sandbox's network allowlist; not probed",
  "evm_version label: inferred from opcode support only (no official chain-config read)",
);
if (chainId !== 4663) out.status = "FAILED";
if (!out.opcodes.PUSH0.supported || !out.opcodes.TSTORE_TLOAD.supported) out.status = "FAILED";
console.log(j(out));
saveCheck("V1", out);
