/** Keeper jobs (spec §7.6): heartbeat, funding pokes, liquidation scan, market-state hints. Liquidations are permissionless. */
import { formatEther, keccak256, toHex, type Abi, type Address, type Hex } from "viem";
import pg from "pg";
import { feedById, markets } from "@squawk/config";
import { aggregatorAbi, guardianAbi, heartbeatAbi, ON_CHAIN_STATE, perpsAbi, registryAbi, stockTokenAbi } from "./abis";
import { publicClient, type Wallet } from "./chain";
import type { Deployments } from "./deployments";
import { env } from "./env";
import { logger } from "./log";

export interface JobStatus { lastRunAt: string | null; lastOkAt: string | null; lastError: string | null; lastTx: string | null; runs: number }
const job = (): JobStatus => ({ lastRunAt: null, lastOkAt: null, lastError: null, lastTx: null, runs: 0 });

export const status = {
  keeper: null as Address | null,
  balanceEth: null as string | null,
  lowBalance: false,
  jobs: { beat: job(), funding: job(), liquidations: job(), marketState: job() },
  liquidationsSent: 0,
  hints: [] as { market: string; onChain: string; hint: string; reason: string | null }[],
};

const marketHash = (id: string) => keccak256(toHex(id));

export class Keeper {
  private timers: NodeJS.Timeout[] = [];
  private busy = new Set<string>();
  private pool: pg.Pool | null = null;
  constructor(private d: Deployments, private wallet: Wallet) {
    status.keeper = wallet.account.address;
    if (env.databaseUrl) {
      this.pool = new pg.Pool({ connectionString: env.databaseUrl, max: 2, connectionTimeoutMillis: 10_000 });
      this.pool.on("error", (e) => logger.error({ err: e.message }, "pg pool error"));
    }
  }

  start() {
    const every = (name: keyof typeof status.jobs, ms: number, fn: () => Promise<void>) => {
      const run = async () => {
        if (this.busy.has(name)) return;
        this.busy.add(name);
        const j = status.jobs[name];
        j.lastRunAt = new Date().toISOString();
        j.runs++;
        try {
          await fn();
          j.lastOkAt = new Date().toISOString();
          j.lastError = null;
        } catch (err) {
          j.lastError = (err as Error).message?.split("\n")[0]?.slice(0, 300) ?? "error";
          logger.warn({ job: name, err: j.lastError }, "keeper job failed");
        } finally {
          this.busy.delete(name);
        }
      };
      void run();
      this.timers.push(setInterval(() => void run(), ms));
    };
    if (this.d.SequencerHeartbeat) every("beat", env.beatMs, () => this.beat());
    if (this.d.SquawkPerps && this.d.SquawkRegistry) every("funding", env.fundingMs, () => this.funding());
    if (this.d.SquawkPerps) every("liquidations", env.liqScanMs, () => this.liquidations());
    if (this.d.SquawkRegistry) every("marketState", env.stateMs, () => this.marketState());
    this.timers.push(setInterval(() => void this.balance(), 300_000));
    void this.balance();
  }

  async stop() {
    this.timers.forEach(clearInterval);
    await this.pool?.end().catch(() => undefined);
  }

  private async send(label: string, address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []): Promise<Hex> {
    const { request } = await publicClient.simulateContract({ address, abi, functionName, args, account: this.wallet.account } as never);
    const hash = await this.wallet.writeContract(request as never);
    const rcpt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (rcpt.status !== "success") throw new Error(`${label} reverted in ${hash}`);
    logger.info({ label, tx: hash, gasUsed: rcpt.gasUsed.toString() }, "keeper tx confirmed");
    return hash;
  }

  private async balance() {
    try {
      const b = await publicClient.getBalance({ address: this.wallet.account.address });
      status.balanceEth = formatEther(b);
      status.lowBalance = b < env.minBalanceWei;
      if (status.lowBalance) logger.warn({ keeper: this.wallet.account.address, balanceEth: status.balanceEth }, "keeper gas balance low: top up ETH");
    } catch (err) {
      logger.warn({ err: (err as Error).message?.slice(0, 200) }, "balance check failed");
    }
  }

  private async beat() {
    status.jobs.beat.lastTx = await this.send("beat", this.d.SequencerHeartbeat!, heartbeatAbi as Abi, "beat");
  }

  private async listedMarkets(): Promise<{ id: string; hash: Hex; state: string }[]> {
    const res = await publicClient.multicall({
      contracts: markets.map((m) => ({ address: this.d.SquawkRegistry!, abi: registryAbi, functionName: "market", args: [marketHash(m.id)] }) as const),
      allowFailure: true,
    });
    const out: { id: string; hash: Hex; state: string }[] = [];
    res.forEach((r, i) => {
      if (r.status !== "success") return;
      const state = ON_CHAIN_STATE[Number((r.result as { state: number }).state)] ?? "NONE";
      if (state !== "NONE") out.push({ id: markets[i].id, hash: marketHash(markets[i].id), state });
    });
    return out;
  }

  private async funding() {
    for (const m of await this.listedMarkets()) {
      try {
        status.jobs.funding.lastTx = await this.send(`pokeFunding:${m.id}`, this.d.SquawkPerps!, perpsAbi as Abi, "pokeFunding", [m.hash]);
      } catch (err) {
        logger.warn({ market: m.id, err: (err as Error).message?.split("\n")[0] }, "funding poke failed");
      }
    }
  }

  /** At-risk set = open positions from the indexer's table (if DATABASE_URL), else ids 1..nextPositionId−1 (bounded). */
  private async candidateIds(): Promise<bigint[]> {
    if (this.pool) {
      try {
        const r = await this.pool.query<{ id: string }>("SELECT id::text FROM positions WHERE status = 'OPEN' ORDER BY id LIMIT 5000");
        return r.rows.map((x) => BigInt(x.id));
      } catch (err) {
        logger.warn({ err: (err as Error).message }, "positions query failed; scanning by id");
      }
    }
    const next = (await publicClient.readContract({ address: this.d.SquawkPerps!, abi: perpsAbi, functionName: "nextPositionId" })) as bigint;
    const ids: bigint[] = [];
    for (let i = next - 1n; i >= 1n && ids.length < 2000; i--) ids.push(i);
    return ids;
  }

  private async liquidations() {
    const ids = await this.candidateIds();
    if (ids.length === 0) return;
    const res = await publicClient.multicall({
      contracts: ids.map((id) => ({ address: this.d.SquawkPerps!, abi: perpsAbi, functionName: "isLiquidatable", args: [id] }) as const),
      allowFailure: true,
    });
    const liq = ids.filter((_, i) => res[i].status === "success" && res[i].result === true);
    for (const id of liq.slice(0, 20)) {
      try {
        status.jobs.liquidations.lastTx = await this.send(`liquidate:${id}`, this.d.SquawkPerps!, perpsAbi as Abi, "liquidate", [id]);
        status.liquidationsSent++;
      } catch (err) {
        logger.warn({ id: id.toString(), err: (err as Error).message?.split("\n")[0] }, "liquidation failed (another liquidator may have been first)");
      }
    }
  }

  /** Market-state hints from feed age + stock oracle pause. The contract enforces staleness itself; this is a UX hint. */
  private async marketState() {
    const listed = await this.listedMarkets();
    const now = Math.floor(Date.now() / 1000);
    const hints: typeof status.hints = [];
    for (const m of listed) {
      const cfg = markets.find((x) => x.id === m.id)!;
      const feed = cfg.feedId ? feedById(cfg.feedId) : undefined;
      if (!feed) continue;
      let hint = "OPEN";
      let reason: string | null = null;
      try {
        const [, answer, , updatedAt] = (await publicClient.readContract({ address: feed.address, abi: aggregatorAbi, functionName: "latestRoundData" })) as readonly [bigint, bigint, bigint, bigint, bigint];
        const age = now - Number(updatedAt);
        if (answer <= 0n || age > feed.maxAgeCloseSec) [hint, reason] = ["HALTED", `feed stale (${age}s)`];
        else if (age > feed.maxAgeOpenSec) [hint, reason] = ["CLOSE_ONLY", `feed older than ${feed.maxAgeOpenSec}s`];
        if (hint === "OPEN" && cfg.stockToken) {
          const paused = await publicClient.readContract({ address: cfg.stockToken, abi: stockTokenAbi, functionName: "oraclePaused" }).catch(() => null);
          if (paused === true) [hint, reason] = ["CLOSE_ONLY", "stock token oracle paused"];
        }
      } catch (err) {
        [hint, reason] = ["UNKNOWN", `feed read failed: ${(err as Error).message?.split("\n")[0]?.slice(0, 120)}`];
      }
      hints.push({ market: m.id, onChain: m.state, hint, reason });
    }
    status.hints = hints;
    // Act only when this key owns the Guardian (pause-only powers; it can never re-open a market or move funds).
    const toFlip = hints.filter((h) => h.onChain === "OPEN" && (h.hint === "CLOSE_ONLY" || h.hint === "HALTED"));
    if (toFlip.length === 0 || !this.d.Guardian) {
      if (toFlip.length) logger.warn({ toFlip }, "market-state hint: guardian action suggested");
      return;
    }
    const owner = (await publicClient.readContract({ address: this.d.Guardian, abi: guardianAbi, functionName: "owner" }).catch(() => null)) as Address | null;
    if (!owner || owner.toLowerCase() !== this.wallet.account.address.toLowerCase()) {
      logger.warn({ toFlip }, "market-state hint: guardian owner must act (keeper is not the guardian owner)");
      return;
    }
    for (const h of toFlip) {
      status.jobs.marketState.lastTx = await this.send(`closeOnly:${h.market}`, this.d.Guardian, guardianAbi as Abi, "closeOnlyMarket", [this.d.SquawkRegistry!, marketHash(h.market)]);
    }
  }
}
