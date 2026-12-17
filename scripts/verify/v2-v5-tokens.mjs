// V2 (cbBTC provenance), V3 (USDG), V4/V5 (bridged USDC/USDT supply), plus WETH/WBTC re-read.
// Reads ERC-20 metadata, EIP-1967 implementation/admin/beacon slots, runtime code hashes of proxy and
// implementation, and probes privileged-role / pause / freeze / blacklist views. Also scans the implementation
// bytecode for well-known privileged selectors (PUSH4 <sel>), which shows which powers exist even when no
// view getter is exposed. Issuer documentation (Coinbase / Paxos / Circle / Tether) cannot be read from this
// sandbox: those confirmations are recorded as not verified.
// Usage: node scripts/verify/v2-v5-tokens.mjs
import { read, tryRead, getCode, getStorage, codeHash, slotToAddress, pinBlock, saveCheck, j, A, ERC20, viem, hexBlock } from "./lib.mjs";

const SLOT = {
  impl: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  admin: "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103",
  beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
  // OpenZeppelin legacy (zos) implementation slot, used by older Paxos/Centre proxies
  zosImpl: "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3",
  zosAdmin: "0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b",
};
const VIEWS = viem.parseAbi([
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
  "function masterMinter() view returns (address)",
  "function pauser() view returns (address)",
  "function blacklister() view returns (address)",
  "function rescuer() view returns (address)",
  "function supplyController() view returns (address)",
  "function assetProtectionRole() view returns (address)",
  "function admin() view returns (address)",
  "function implementation() view returns (address)",
  "function version() view returns (string)",
  "function endpoint() view returns (address)",
  "function l2Gateway() view returns (address)",
  "function l1Address() view returns (address)",
  "function DEFAULT_ADMIN_ROLE() view returns (bytes32)",
]);
const SELECTORS = {
  "pause()": null, "unpause()": null, "blacklist(address)": null, "unBlacklist(address)": null,
  "isBlacklisted(address)": null, "freeze(address)": null, "unfreeze(address)": null, "isFrozen(address)": null,
  "wipeFrozenAddress(address)": null, "mint(address,uint256)": null, "configureMinter(address,uint256)": null,
  "increaseSupply(uint256)": null, "decreaseSupply(uint256)": null, "burn(uint256)": null,
  "upgradeTo(address)": null, "upgradeToAndCall(address,bytes)": null, "grantRole(bytes32,address)": null,
  "send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)": null, // LayerZero OFT v2
  "setPeer(uint32,bytes32)": null, "bridgeMint(address,uint256)": null, "bridgeBurn(address,uint256)": null,
};
for (const s of Object.keys(SELECTORS)) SELECTORS[s] = viem.toFunctionSelector("function " + s);

function scanSelectors(code) {
  const hit = [];
  const hex = code.toLowerCase();
  for (const [sig, sel] of Object.entries(SELECTORS)) if (hex.includes("63" + sel.slice(2))) hit.push(sig);
  return hit;
}

const head = await pinBlock();
const B = hexBlock(head.number);
const results = {};
for (const [sym, addr] of Object.entries({ USDG: A.USDG, cbBTC: A.cbBTC, USDC: A.USDC, USDT: A.USDT, WETH: A.WETH, WBTC: A.WBTC })) {
  const r = { address: addr };
  for (const f of ["name", "symbol", "decimals", "totalSupply"]) {
    const v = await tryRead(addr, ERC20, f, [], head.number);
    r[f] = v.ok ? v.value : "error: " + v.error;
  }
  const code = await getCode(addr, B);
  r.codeBytes = (code.length - 2) / 2;
  r.codehash = codeHash(code);
  for (const [k, s] of Object.entries(SLOT)) {
    const w = await getStorage(addr, s, B);
    if (BigInt(w) !== 0n) r[k + "Slot"] = slotToAddress(w);
  }
  const implAddr = r.implSlot ?? r.zosImplSlot;
  if (implAddr) {
    const ic = await getCode(implAddr, B);
    r.implementation = { address: implAddr, codeBytes: (ic.length - 2) / 2, codehash: codeHash(ic), privilegedSelectors: scanSelectors(ic) };
  } else {
    r.privilegedSelectors = scanSelectors(code);
  }
  if (r.adminSlot) {
    const ac = await getCode(r.adminSlot, B);
    r.adminCodeBytes = (ac.length - 2) / 2; // 0 => EOA admin; >0 => ProxyAdmin / multisig contract
    const own = await tryRead(r.adminSlot, VIEWS, "owner", [], head.number);
    if (own.ok) r.adminOwner = own.value;
  }
  r.views = {};
  for (const f of ["owner", "paused", "masterMinter", "pauser", "blacklister", "rescuer", "supplyController", "assetProtectionRole", "version", "endpoint", "l2Gateway", "l1Address"]) {
    const v = await tryRead(addr, VIEWS, f, [], head.number);
    if (v.ok) r.views[f] = v.value;
  }
  results[sym] = r;
}

const out = {
  id: "V2-V5",
  block: head.number,
  tokens: results,
  status: {
    V2: "partially verified: on-chain facts recorded (metadata, proxy slots, code hashes, privileged selectors). NOT verified: Coinbase's official cbBTC deployment list for 4663 (issuer docs not reachable from this sandbox; robinhoodchain.blockscout.com API answered with a Cloudflare challenge).",
    V3: "partially verified: decimals 6 re-read, proxy slots, code hashes, freeze/pause selectors recorded. NOT verified: Paxos docs (LayerZero OFT behaviour, official listing) — not reachable from this sandbox.",
    V4: "on-chain supply recorded; Circle-native USDC announcement NOT verified (docs not reachable). Entry stays disabled.",
    V5: "on-chain supply recorded; USD₮0 deployment NOT verified (docs not reachable). Entry stays disabled.",
  },
};
console.log(j(out));
saveCheck("V2-V5", out);
