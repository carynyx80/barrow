// V6 — canonical-build bytecode diff. Compares on-chain runtime code with a local Foundry build of the
// canonical Uniswap sources after zeroing immutable references (immutables differ per deployment).
// Build artefacts are produced outside the repo:
//   git clone --depth 1 https://github.com/Uniswap/v4-core && (cd v4-core && forge build src/PoolManager.sol)
//   git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/Uniswap/v4-periphery \
//     && (cd v4-periphery && forge build src/lens/StateView.sol src/lens/V4Quoter.sol src/PositionManager.sol)
// Usage: node scripts/verify/v6-bytecode-diff.mjs <v4-core dir> <v4-periphery dir>
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { getCode, pinBlock, saveCheck, loadResults, j, A, hexBlock } from "./lib.mjs";

const [coreDir, periDir] = process.argv.slice(2);
if (!coreDir || !periDir) { console.error("usage: v6-bytecode-diff.mjs <v4-core> <v4-periphery>"); process.exit(2); }
const head = await pinBlock();
const targets = [
  ["PoolManager", `${coreDir}/out/PoolManager.sol/PoolManager.json`, coreDir],
  ["StateView", `${periDir}/foundry-out/StateView.sol/StateView.json`, periDir],
  ["V4Quoter", `${periDir}/foundry-out/V4Quoter.sol/V4Quoter.json`, periDir],
  ["PositionManager", `${periDir}/foundry-out/PositionManager.sol/PositionManager.json`, periDir],
];
const res = {};
for (const [name, file, dir] of targets) {
  let art;
  try { art = JSON.parse(readFileSync(file, "utf8")); } catch (e) { res[name] = { status: "not verified: artefact missing " + file }; continue; }
  const commit = execSync(`git -C ${dir} log -1 --format=%H`).toString().trim();
  const local = art.deployedBytecode.object.slice(2);
  const onchain = (await getCode(A[name], hexBlock(head.number))).slice(2);
  const l = local.split(""), o = onchain.split("");
  const immutables = [];
  for (const refs of Object.values(art.deployedBytecode.immutableReferences ?? {}))
    for (const r of refs) {
      immutables.push({ offset: r.start, value: "0x" + onchain.slice(r.start * 2, (r.start + r.length) * 2) });
      for (let i = r.start * 2; i < (r.start + r.length) * 2; i++) { l[i] = "0"; o[i] = "0"; }
    }
  let diffBytes = 0;
  for (let i = 0; i < Math.max(l.length, o.length); i += 2) if (l[i] !== o[i] || l[i + 1] !== o[i + 1]) diffBytes++;
  res[name] = {
    sourceRepo: dir.split("/").pop(), sourceCommit: commit, localBytes: local.length / 2, onchainBytes: onchain.length / 2,
    immutables, differingBytes: diffBytes, identicalAfterImmutableMask: diffBytes === 0,
  };
}
const out = { id: "V6-diff", block: head.number, results: res };
console.log(j(out));
const prev = loadResults().checks.V6 ?? {};
saveCheck("V6", { ...prev, canonicalDiff: out });
