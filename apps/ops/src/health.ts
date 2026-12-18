/**
 * Health checks (Railway cron service, every 5 minutes). Each check is ok / warn / fail.
 * Results are logged as JSON. A change of state (and every HEALTH_REALERT_MIN while still bad) is posted to
 * ALERT_WEBHOOK_URL if set. Exits 1 when any check fails, so the cron run shows as failed in Railway.
 */
import { createPublicClient, erc20Abi, fallback, formatEther, formatUnits, getAddress, http, type Address } from "viem";
import { companyWallet, robinhoodChain, tokens } from "@squawk/config";
import { env, log } from "./env";
import { alert } from "./alert";
import { pool } from "./db";
import { client as s3client, listBackups, s3Configured } from "./s3";
import { decideAlert, depositWatcher, solvency, type Result, type Status } from "./checks";

const USDG = tokens.find((t) => t.symbol === "USDG")!;
const wallet = getAddress((env.companyWallet ?? companyWallet) as Address);
const t = { retryCount: 2, retryDelay: 500, timeout: 10_000 } as const;
const chain = createPublicClient({
  chain: { id: robinhoodChain.id, name: robinhoodChain.name, nativeCurrency: robinhoodChain.nativeCurrency, rpcUrls: { default: { http: [env.rpcPrimary] } } },
  transport: fallback([http(env.rpcPrimary, t), http(env.rpcSecondary, t)], { rank: false }),
});

const db = env.databaseUrl ? pool(env.databaseUrl) : null;

async function guard(name: string, fn: () => Promise<Result | Result[]>): Promise<Result[]> {
  try {
    const r = await fn();
    return Array.isArray(r) ? r : [r];
  } catch (e) {
    return [{ name, status: "fail", detail: `check errored: ${(e as Error).message.slice(0, 300)}` }];
  }
}

async function endpoints(): Promise<Result[]> {
  return Promise.all(
    env.endpoints.map(async (spec) => {
      const i = spec.indexOf("=");
      const name = i > 0 ? spec.slice(0, i) : spec;
      const url = i > 0 ? spec.slice(i + 1) : spec;
      const started = Date.now();
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "manual" });
        const ms = Date.now() - started;
        const ok = r.status >= 200 && r.status < 400;
        return { name: `http:${name}`, status: (ok ? (ms > 5000 ? "warn" : "ok") : "fail") as Status, detail: `${r.status} in ${ms} ms` };
      } catch (e) {
        return { name: `http:${name}`, status: "fail" as Status, detail: `unreachable: ${(e as Error).message.slice(0, 200)}` };
      }
    }),
  );
}

async function ledger(): Promise<Result> {
  const total = await db!.query<{ s: string }>("SELECT COALESCE(sum(delta), 0)::text AS s FROM ledger");
  const mm = await db!.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM (
       SELECT 1 FROM (SELECT account, bucket, sum(delta) AS s FROM ledger GROUP BY account, bucket) l
       FULL OUTER JOIN balances b ON b.account = l.account AND b.bucket = l.bucket
       WHERE COALESCE(l.s, 0) <> COALESCE(b.amount, 0)) x`,
  );
  const neg = await db!.query<{ n: string }>("SELECT count(*)::text AS n FROM balances WHERE amount < 0 AND account NOT LIKE '@%'");
  const sum = total.rows[0].s;
  const mismatches = Number(mm.rows[0].n);
  const negatives = Number(neg.rows[0].n);
  const ok = sum === "0" && mismatches === 0 && negatives === 0;
  return { name: "ledger", status: ok ? "ok" : "fail", detail: `ledger sum ${sum}, ${mismatches} balance mismatches, ${negatives} negative user balances` };
}

const usdgOf = (a: Address) => chain.readContract({ address: getAddress(USDG.address), abi: erc20Abi, functionName: "balanceOf", args: [a] });

async function payoutWallet(): Promise<Address | null> {
  const r = await db!.query<{ value: string }>("SELECT value FROM app_meta WHERE key = 'payout_wallet'").catch(() => null);
  const v = r?.rows[0]?.value;
  return v && /^0x[0-9a-fA-F]{40}$/.test(v) ? getAddress(v) : null;
}

async function money(): Promise<Result[]> {
  const hot = await payoutWallet();
  const [companyUsdg, eth, liab, head, cur, hotUsdg, hotEth, sending] = await Promise.all([
    usdgOf(wallet),
    chain.getBalance({ address: wallet }),
    db!.query<{ s: string }>("SELECT COALESCE(sum(amount), 0)::text AS s FROM balances WHERE account NOT IN ('@house', '@chain')"),
    chain.getBlockNumber(),
    db!.query<{ block: string; updated_at: Date }>("SELECT block::text, updated_at FROM chain_cursors WHERE name = 'usdg-deposits'"),
    hot ? usdgOf(hot) : Promise.resolve(0n),
    hot ? chain.getBalance({ address: hot }) : Promise.resolve(null),
    db!.query<{ n: string; oldest: Date | null }>("SELECT count(*)::text AS n, min(sent_at) AS oldest FROM withdrawals WHERE status = 'sending'").catch(() => null),
  ]);
  const usdg = companyUsdg + hotUsdg;
  const gas: Result = {
    name: "gas",
    status: eth < BigInt(Math.round(env.minGasEth * 1e9)) * 10n ** 9n ? "warn" : "ok",
    detail: `company wallet has ${formatEther(eth)} ETH for withdrawal gas (warn below ${env.minGasEth})`,
  };
  const c = cur.rows[0] ? { block: BigInt(cur.rows[0].block), updatedAt: cur.rows[0].updated_at } : null;
  const out: Result[] = [];
  if (hot) {
    const low = hotEth !== null && hotEth < BigInt(Math.round(env.payoutMinGasEth * 1e9)) * 10n ** 9n;
    out.push({ name: "payout-wallet", status: low ? "warn" : "ok", detail: `payout wallet ${hot} holds ${formatUnits(hotUsdg, 6)} USDG and ${hotEth === null ? "?" : formatEther(hotEth)} ETH (warn below ${env.payoutMinGasEth} ETH)` });
  }
  const sN = Number(sending?.rows[0]?.n ?? 0);
  const sMin = sending?.rows[0]?.oldest ? (Date.now() - sending.rows[0].oldest.getTime()) / 60_000 : 0;
  out.push({
    name: "payouts-in-flight",
    status: sMin > env.payoutMaxSendingMin ? "fail" : "ok",
    detail: sN === 0 ? "no automatic payouts in flight" : `${sN} automatic payout(s) in flight, oldest ${sMin.toFixed(1)} min (fail after ${env.payoutMaxSendingMin} min)`,
  });
  return [...out, solvency(usdg, BigInt(liab.rows[0].s)), gas, depositWatcher(c, head, Date.now(), env.depositMaxStaleMin, env.depositMaxLagBlocks)];
}

async function queues(): Promise<Result[]> {
  const w = await db!.query<{ n: string; oldest: Date | null }>(
    "SELECT count(*)::text AS n, min(created_at) AS oldest FROM withdrawals WHERE status = 'queued'",
  );
  const d = await db!.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM deposits WHERE status = 'pending' AND created_at < now() - make_interval(mins => $1)",
    [env.depositMaxPendingMin],
  );
  const e = await db!.query<{ n: string }>("SELECT count(*)::text AS n FROM caller_payouts WHERE status = 'escrowed' AND release_at < now() - interval '1 hour'");
  const nW = Number(w.rows[0].n);
  const oldestH = w.rows[0].oldest ? (Date.now() - w.rows[0].oldest.getTime()) / 3_600_000 : 0;
  return [
    {
      name: "withdrawal-queue",
      status: oldestH > env.withdrawalMaxQueuedH ? "warn" : "ok",
      detail: nW === 0 ? "no withdrawals waiting" : `${nW} waiting for payout, oldest ${oldestH.toFixed(1)} h (warn after ${env.withdrawalMaxQueuedH} h)`,
    },
    { name: "stuck-deposits", status: Number(d.rows[0].n) > 0 ? "warn" : "ok", detail: `${d.rows[0].n} deposits pending longer than ${env.depositMaxPendingMin} min` },
    { name: "escrow-release", status: Number(e.rows[0].n) > 0 ? "warn" : "ok", detail: `${e.rows[0].n} caller payouts overdue for release` },
  ];
}

async function backups(): Promise<Result> {
  if (!s3Configured()) return { name: "backup", status: "warn", detail: "bucket variables not set on the health service" };
  const all = await listBackups(s3client());
  if (all.length === 0) return { name: "backup", status: "fail", detail: "no backups in the bucket" };
  const newest = all[0];
  const ageH = (Date.now() - (newest.LastModified?.getTime() ?? 0)) / 3_600_000;
  return {
    name: "backup",
    status: ageH > env.backupMaxAgeH ? "fail" : "ok",
    detail: `${all.length} backups; newest ${newest.Key} (${((newest.Size ?? 0) / 1024).toFixed(0)} KiB) is ${ageH.toFixed(1)} h old`,
  };
}

async function notify(results: Result[]) {
  if (!db) return;
  await db.query(
    `CREATE TABLE IF NOT EXISTS ops_health_state (
       check_name text PRIMARY KEY, status text NOT NULL, detail text NOT NULL,
       since timestamptz NOT NULL DEFAULT now(), last_alert_at timestamptz, checked_at timestamptz NOT NULL DEFAULT now())`,
  );
  const prev = await db.query<{ check_name: string; status: Status; last_alert_at: Date | null }>("SELECT check_name, status, last_alert_at FROM ops_health_state");
  const byName = new Map(prev.rows.map((r) => [r.check_name, { status: r.status, lastAlertAt: r.last_alert_at }]));
  const lines: string[] = [];
  for (const r of results) {
    const p = byName.get(r.name) ?? null;
    const d = decideAlert(p, r.status, Date.now(), env.realertMin);
    if (d === "alert") lines.push(`${r.status === "fail" ? "🔴" : "🟠"} ${r.name}: ${r.detail}`);
    if (d === "recovered") lines.push(`🟢 ${r.name} recovered: ${r.detail}`);
    await db.query(
      `INSERT INTO ops_health_state (check_name, status, detail, since, last_alert_at, checked_at)
       VALUES ($1, $2, $3, now(), CASE WHEN $4 THEN now() END, now())
       ON CONFLICT (check_name) DO UPDATE SET
         status = EXCLUDED.status, detail = EXCLUDED.detail, checked_at = now(),
         since = CASE WHEN ops_health_state.status = EXCLUDED.status THEN ops_health_state.since ELSE now() END,
         last_alert_at = CASE WHEN $4 THEN now() WHEN EXCLUDED.status = 'ok' THEN NULL ELSE ops_health_state.last_alert_at END`,
      [r.name, r.status, r.detail, d === "alert" || d === "recovered"],
    );
  }
  if (lines.length) await alert(`Barrow health\n${lines.join("\n")}`);
}

async function main() {
  const results: Result[] = [];
  results.push(...(await guard("http", endpoints)));
  if (db) {
    const parts = await Promise.all([guard("ledger", ledger), guard("chain", money), guard("queues", queues)]);
    for (const p of parts) results.push(...p);
  } else {
    results.push({ name: "database", status: "fail", detail: "DATABASE_URL is not set" });
  }
  results.push(...(await guard("backup", backups)));

  for (const r of results) log(r.status === "fail" ? "error" : r.status === "warn" ? "warn" : "info", `${r.status.toUpperCase()} ${r.name}`, { check: r.name, status: r.status, detail: r.detail });
  const failed = results.filter((r) => r.status === "fail").length;
  const warned = results.filter((r) => r.status === "warn").length;
  log(failed ? "error" : "info", `health: ${results.length - failed - warned} ok, ${warned} warn, ${failed} fail`, { failed, warned });

  await guard("notify", async () => {
    await notify(results);
    return [];
  }).then((r) => r.forEach((x) => log("warn", "alert bookkeeping failed", { detail: x.detail })));
  await db?.end();
  return failed;
}

main().then(
  (failed) => process.exit(failed ? 1 : 0),
  (e) => {
    log("error", "health job crashed", { err: (e as Error).message });
    process.exit(1);
  },
);
