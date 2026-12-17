import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress, type Address } from "viem";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export interface Deployments {
  path: string;
  startBlock: bigint | null;
  SequencerHeartbeat?: Address;
  SquawkPerps?: Address;
  SquawkRegistry?: Address;
  Guardian?: Address;
  [k: string]: unknown;
}

/** packages/config/deployments/4663.json (spec), then contracts/deployments/4663.json (forge output), or DEPLOYMENTS_PATH. */
export function loadDeployments(): Deployments | null {
  const candidates = [
    process.env.DEPLOYMENTS_PATH?.trim(),
    join(repoRoot, "packages", "config", "deployments", "4663.json"),
    join(repoRoot, "contracts", "deployments", "4663.json"),
  ].filter((p): p is string => !!p);
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const raw = JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
      if (raw.chainId !== undefined && Number(raw.chainId) !== 4663) continue;
      const out: Deployments = { path: p, startBlock: raw.startBlock !== undefined ? BigInt(String(raw.startBlock)) : null };
      for (const k of ["SequencerHeartbeat", "SquawkPerps", "SquawkRegistry", "Guardian", "SquawkOracle"]) {
        const v = raw[k];
        if (typeof v === "string" && isAddress(v) && BigInt(v) !== 0n) out[k] = getAddress(v);
      }
      return out;
    } catch {
      /* unreadable → keep looking */
    }
  }
  return null;
}
