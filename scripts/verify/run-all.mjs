// Runs every read-only V-check in sequence and refreshes docs/verification.json.
// V6 canonical bytecode diff needs local builds of v4-core / v4-periphery; run v6-bytecode-diff.mjs separately.
// Usage: node scripts/verify/run-all.mjs
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const steps = ["v1-chain.mjs", "v2-v5-tokens.mjs", "v6-v4-contracts.mjs", "v8-pools.mjs", "v10-feeds.mjs", "v12-stocks.mjs", "v14-directory.mjs"];
let failed = 0;
for (const s of steps) {
  console.error(`\n=== ${s}`);
  const r = spawnSync(process.execPath, [join(here, s)], { stdio: ["ignore", "ignore", "inherit"] });
  if (r.status !== 0) { failed++; console.error(`${s} exited ${r.status}`); }
}
console.error(failed ? `\n${failed} check script(s) failed` : "\nall check scripts ran; see docs/verification.json");
process.exit(failed ? 1 : 0);
