import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Deployments = Record<string, string | number> & { chainId?: number };

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");

/** Candidate paths for the deployment record written by contracts/script/Deploy.s.sol. */
export function deploymentPaths(): string[] {
  const env = process.env.DEPLOYMENTS_PATH?.trim();
  return [
    ...(env ? [env] : []),
    join(repoRoot, "packages", "config", "deployments", "4663.json"),
    join(repoRoot, "contracts", "deployments", "4663.json"),
  ];
}

/** Returns the parsed deployment record for chain 4663, or null if Squawk contracts are not deployed. */
export function loadDeployments(): Deployments | null {
  for (const p of deploymentPaths()) {
    if (!existsSync(p)) continue;
    try {
      const d = JSON.parse(readFileSync(p, "utf8")) as Deployments;
      if (d.chainId !== undefined && Number(d.chainId) !== 4663) continue;
      return d;
    } catch {
      /* unreadable file → treat as absent */
    }
  }
  return null;
}
