/**
 * Log indexer for SquawkCalls / SquawkPerps / SquawkFeeRouter.
 * Processes only blocks at head − confirmations, in chunks, each chunk in one DB transaction with its cursor.
 * Reorg guard: before each chunk the stored cursor block hash is compared with the chain; on mismatch the cursor rewinds.
 */
import { decodeEventLog, keccak256, toHex, type Abi, type Address, type Hex, type Log } from "viem";
import type pg from "pg";
import { markets } from "@squawk/config";
import { eventAbi, type ContractName } from "./abis";
import { client, withRetry } from "./chain";
import { db, dbReady } from "./db";
import type { Deployments } from "./deployments";
import { env } from "./env";
import { logger } from "./log";

const CURSOR = "squawk-core";
const REORG_REWIND = 64n;
const ZERO32 = `0x${"0".repeat(64)}`;
const marketByHash = new Map(markets.map((m) => [keccak256(toHex(m.id)).toLowerCase(), m.id]));
const marketName = (h: string) => marketByHash.get(h.toLowerCase()) ?? h;
const BUCKETS = ["PERP", "SPOT", "COPY"];
const json = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v));

export const indexerStatus = { active: false, cursor: null as string | null, head: null as string | null, lastError: null as string | null, events: 0, abiSource: {} as Record<string, string> };

interface Target { name: ContractName; address: Address; abi: Abi }

export class EventIndexer {
  private targets: Target[];
  private byAddr: Map<string, Target>;
  private blockTs = new Map<bigint, number>();
  private stopped = false;

  constructor(private d: Deployments) {
    const names: ContractName[] = ["SquawkCalls", "SquawkPerps", "SquawkFeeRouter"];
    this.targets = names
      .filter((n) => d[n])
      .map((n) => {
        const { abi, source } = eventAbi(n);
        indexerStatus.abiSource[n] = source;
        return { name: n, address: d[n] as Address, abi };
      });
    this.byAddr = new Map(this.targets.map((t) => [t.address.toLowerCase(), t]));
  }

  stop() {
    this.stopped = true;
  }

  private async cursor(): Promise<{ block: bigint; hash: string | null } | null> {
    const r = await db().query<{ block: string; block_hash: string | null }>("SELECT block, block_hash FROM idx_cursor WHERE name = $1", [CURSOR]);
    return r.rows[0] ? { block: BigInt(r.rows[0].block), hash: r.rows[0].block_hash } : null;
  }

  private async startFrom(head: bigint): Promise<bigint> {
    if (env.startBlock) return BigInt(env.startBlock) - 1n;
    if (this.d.startBlock !== null) return this.d.startBlock - 1n;
    logger.warn("no INDEXER_START_BLOCK or deployments.startBlock: starting 50,000 blocks back from head");
    return head > 50_000n ? head - 50_000n : 0n;
  }

  private async ts(block: bigint): Promise<number> {
    const hit = this.blockTs.get(block);
    if (hit !== undefined) return hit;
    const b = await withRetry("getBlock", () => client.getBlock({ blockNumber: block }));
    const t = Number(b.timestamp);
    if (this.blockTs.size > 5_000) this.blockTs.clear();
    this.blockTs.set(block, t);
    return t;
  }

  async run(): Promise<void> {
    indexerStatus.active = true;
    logger.info({ targets: this.targets.map((t) => `${t.name}@${t.address}`), abi: indexerStatus.abiSource, confirmations: env.confirmations }, "event indexer started");
    while (!this.stopped) {
      try {
        const progressed = await this.step();
        indexerStatus.lastError = null;
        if (!progressed) await new Promise((r) => setTimeout(r, env.pollMs));
      } catch (err) {
        indexerStatus.lastError = (err as Error).message?.slice(0, 300) ?? "error";
        logger.error({ err: indexerStatus.lastError }, "indexer step failed; backing off");
        await new Promise((r) => setTimeout(r, Math.min(60_000, env.pollMs * 5)));
      }
    }
  }

  /** One chunk. Returns true if it advanced. */
  private async step(): Promise<boolean> {
    if (!dbReady()) throw new Error("database unavailable: event indexing needs DATABASE_URL");
    const latest = await withRetry("blockNumber", () => client.getBlockNumber());
    const safe = latest - BigInt(env.confirmations);
    indexerStatus.head = latest.toString();
    let cur = await this.cursor();
    if (!cur) {
      cur = { block: await this.startFrom(safe), hash: null };
    } else if (cur.hash) {
      const b = await withRetry("getBlock", () => client.getBlock({ blockNumber: cur!.block }));
      if (b.hash !== cur.hash) {
        const to = cur.block > REORG_REWIND ? cur.block - REORG_REWIND : 0n;
        logger.warn({ at: cur.block.toString(), rewindTo: to.toString() }, "reorg detected: rewinding cursor");
        await db().query("DELETE FROM idx_events WHERE block > $1", [to.toString()]);
        await db().query("UPDATE idx_cursor SET block = $2, block_hash = NULL, updated_at = now() WHERE name = $1", [CURSOR, to.toString()]);
        return true;
      }
    }
    indexerStatus.cursor = cur.block.toString();
    if (cur.block >= safe) return false;
    const from = cur.block + 1n;
    const to = from + BigInt(env.batchBlocks) - 1n < safe ? from + BigInt(env.batchBlocks) - 1n : safe;
    const logs = await withRetry("getLogs", () =>
      client.getLogs({ address: this.targets.map((t) => t.address), fromBlock: from, toBlock: to }),
    );
    const toBlock = await withRetry("getBlock", () => client.getBlock({ blockNumber: to }));
    const c = await db().connect();
    try {
      await c.query("BEGIN");
      for (const log of logs) await this.apply(c, log);
      await c.query(
        `INSERT INTO idx_cursor (name, block, block_hash) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET block = EXCLUDED.block, block_hash = EXCLUDED.block_hash, updated_at = now()`,
        [CURSOR, to.toString(), toBlock.hash],
      );
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
    indexerStatus.cursor = to.toString();
    if (logs.length) logger.info({ from: from.toString(), to: to.toString(), logs: logs.length }, "indexed range");
    return true;
  }

  private async apply(c: pg.PoolClient, log: Log): Promise<void> {
    const t = this.byAddr.get(log.address.toLowerCase());
    if (!t || log.transactionHash === null || log.logIndex === null || log.blockNumber === null) return;
    let ev: { eventName: string; args: Record<string, unknown> };
    try {
      ev = decodeEventLog({ abi: t.abi, data: log.data, topics: log.topics as [Hex, ...Hex[]] }) as unknown as typeof ev;
    } catch {
      return; // event we don't track (e.g. governance)
    }
    const at = await this.ts(log.blockNumber);
    const tx = log.transactionHash;
    const li = log.logIndex;
    const ins = await c.query(
      `INSERT INTO idx_events (tx_hash, log_index, block, block_hash, contract, name, args, at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [tx, li, log.blockNumber.toString(), log.blockHash, t.name, ev.eventName, json(ev.args), at],
    );
    if (ins.rowCount === 0) return; // already applied (idempotent replays)
    indexerStatus.events++;
    const a = ev.args as Record<string, any>;
    const s = (v: unknown) => (v === undefined || v === null ? null : String(v));
    switch (`${t.name}.${ev.eventName}`) {
      case "SquawkCalls.CallPosted":
        await c.query(
          `INSERT INTO calls (id, caller_account, gang_id, venue, market, side, size_usd, fill, index_at_post, leverage, posted_at, window_ends, tx)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
          [a.id, a.callerAccount, a.gangId, Number(a.venue), marketName(a.market), Number(a.side), s(a.sizeUsd), s(a.fill), s(a.indexAtPost), Number(a.leverage), at, Number(a.windowEnds), tx],
        );
        break;
      case "SquawkCalls.Copied":
        await c.query(
          `INSERT INTO copies (tx, log_index, call_id, copier_account, kind, size_usd) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
          [tx, li, a.id, a.account, a.isFade ? "FADE" : "COPY", s(a.sizeUsd)],
        );
        await c.query(`UPDATE calls SET ${a.isFade ? "fades = fades + 1" : "copies = copies + 1"} WHERE id = $1`, [a.id]);
        break;
      case "SquawkCalls.CallerExitedEarly":
        await c.query("UPDATE calls SET caller_exited_early = true WHERE id = $1", [a.id]);
        break;
      case "SquawkPerps.PositionOpened": {
        const callId = a.callId && a.callId !== ZERO32 ? a.callId : null;
        await c.query(
          `INSERT INTO positions (id, account, market, side, size, entry, margin, opened_at, call_id, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'OPEN') ON CONFLICT (id) DO NOTHING`,
          [s(a.id), a.account, marketName(a.market), a.isLong ? "LONG" : "SHORT", s(a.size), s(a.fill), s(a.marginUsdg), at, callId],
        );
        if (callId) await c.query("UPDATE copies SET fill = $2, fee = $3 WHERE tx = $1 AND call_id = $4", [tx, s(a.fill), s(a.feeUsdg), callId]);
        break;
      }
      case "SquawkPerps.PositionDecreased":
        await c.query(
          `UPDATE positions SET size = GREATEST(size - $2::numeric, 0), pnl = COALESCE(pnl, 0) + $3::numeric,
             status = CASE WHEN $4 THEN 'CLOSED' ELSE status END, closed_at = CASE WHEN $4 THEN $5 ELSE closed_at END
           WHERE id = $1`,
          [s(a.id), s(a.sizeClosed), s(a.pnlUsd), Boolean(a.closed), at],
        );
        break;
      case "SquawkPerps.MarginAdded":
        await c.query("UPDATE positions SET margin = margin + $2::numeric WHERE id = $1", [s(a.id), s(a.amountUsdg)]);
        break;
      case "SquawkPerps.Liquidated":
        await c.query("UPDATE positions SET status = 'LIQUIDATED', closed_at = $2, size = 0 WHERE id = $1", [s(a.id), at]);
        break;
      case "SquawkPerps.FundingUpdated":
        await c.query(
          `INSERT INTO funding_snapshots (market, block, tx, log_index, rate_per_sec, cum_funding, at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
          [marketName(a.market), log.blockNumber.toString(), tx, li, s(a.ratePerSec), s(a.cumFunding), at],
        );
        break;
      case "SquawkFeeRouter.Credited":
        await c.query(
          `INSERT INTO fee_events (tx, log_index, bucket, route, token, amount, call_id, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
          [tx, li, BUCKETS[Number(a.bucket)] ?? String(a.bucket), a.isFade ? "FADE" : a.callId && a.callId !== ZERO32 ? "COPY" : "DIRECT", a.token, s(a.amount), a.callId !== ZERO32 ? a.callId : null, at],
        );
        break;
      default:
        break; // stored in idx_events only
    }
  }
}
