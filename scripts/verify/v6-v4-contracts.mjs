// V6 / V7 / V9 support — Uniswap v4 contracts on 4663: code size + runtime code hash, wiring consistency
// (StateView / V4Quoter / PositionManager all point at the same PoolManager; PositionManager → Permit2),
// PoolManager owner/protocol-fee controller, Permit2 EIP-712 domain for chain 4663.
// Canonical-build bytecode diff is done separately (see docs/verification-log.md V6) because it needs the
// v4-core / v4-periphery sources at the deployment commit and immutable masking.
// Usage: node scripts/verify/v6-v4-contracts.mjs
import { tryRead, getCode, codeHash, pinBlock, saveCheck, j, A, viem, hexBlock } from "./lib.mjs";

const ABI = viem.parseAbi([
  "function poolManager() view returns (address)",
  "function permit2() view returns (address)",
  "function owner() view returns (address)",
  "function protocolFeeController() view returns (address)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function WETH9() view returns (address)",
  "function tokenDescriptor() view returns (address)",
]);
const head = await pinBlock();
const B = hexBlock(head.number);
const names = ["PoolManager", "PositionManager", "V4Quoter", "StateView", "Permit2", "PositionDescriptor", "UniversalRouter", "UniversalRouter212"];
const c = {};
for (const n of names) {
  const code = await getCode(A[n], B);
  c[n] = { address: A[n], codeBytes: (code.length - 2) / 2, codehash: codeHash(code) };
  for (const f of ["poolManager", "permit2", "owner", "protocolFeeController", "WETH9", "tokenDescriptor"]) {
    const v = await tryRead(A[n], ABI, f, [], head.number);
    if (v.ok) c[n][f] = v.value;
  }
}
// Permit2 domain separator must be keccak(EIP712Domain(name,chainId,verifyingContract)) with name "Permit2"
const ds = await tryRead(A.Permit2, ABI, "DOMAIN_SEPARATOR", [], head.number);
const expected = viem.keccak256(
  viem.encodeAbiParameters(viem.parseAbiParameters("bytes32,bytes32,uint256,address"), [
    viem.keccak256(viem.toHex("EIP712Domain(string name,uint256 chainId,address verifyingContract)")),
    viem.keccak256(viem.toHex("Permit2")),
    4663n,
    A.Permit2,
  ]),
);
const pm = A.PoolManager.toLowerCase();
const out = {
  id: "V6", block: head.number, contracts: c,
  wiring: {
    stateViewPoolManager: c.StateView.poolManager?.toLowerCase() === pm,
    quoterPoolManager: c.V4Quoter.poolManager?.toLowerCase() === pm,
    positionManagerPoolManager: c.PositionManager.poolManager?.toLowerCase() === pm,
    positionManagerPermit2: c.PositionManager.permit2?.toLowerCase() === A.Permit2.toLowerCase(),
    permit2DomainSeparatorCanonical: ds.ok && ds.value === expected,
  },
};
console.log(j(out));
saveCheck("V6", out);
