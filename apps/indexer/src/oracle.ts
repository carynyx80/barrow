/** Stores every new Chainlink round seen on the configured feeds (latestRoundData polling). Same table/keys as the api. */
import type { Address } from "viem";
import { feeds } from "@squawk/config";
import { aggregatorAbi, client, withRetry } from "./chain";
import { db, dbReady } from "./db";
import { logger } from "./log";

export const oracleStatus = { lastPollAt: 0, lastOk: false, stored: 0 };

export async function pollOracleRounds(): Promise<void> {
  try {
    const res = await withRetry("oracle.multicall", () =>
      client.multicall({
        contracts: feeds.map((f) => ({ address: f.address as Address, abi: aggregatorAbi, functionName: "latestRoundData" }) as const),
        allowFailure: true,
      }),
    3);
    const rows: [string, string, string, number][] = [];
    res.forEach((r, i) => {
      if (r.status !== "success") return;
      const [roundId, answer, , updatedAt] = r.result as readonly [bigint, bigint, bigint, bigint, bigint];
      if (answer > 0n && updatedAt > 0n) rows.push([feeds[i].id, roundId.toString(), answer.toString(), Number(updatedAt)]);
    });
    oracleStatus.lastPollAt = Date.now();
    oracleStatus.lastOk = true;
    if (!dbReady() || rows.length === 0) return;
    const values = rows.map((_, i) => `($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4})`).join(",");
    const r = await db().query(
      `INSERT INTO oracle_rounds (feed, round_id, answer, updated_at) VALUES ${values} ON CONFLICT (feed, round_id) DO NOTHING`,
      rows.flat(),
    );
    if (r.rowCount) {
      oracleStatus.stored += r.rowCount;
      logger.info({ inserted: r.rowCount }, "oracle rounds stored");
    }
  } catch (err) {
    oracleStatus.lastOk = false;
    logger.warn({ err: (err as Error).message?.slice(0, 200) }, "oracle poll failed");
  }
}
