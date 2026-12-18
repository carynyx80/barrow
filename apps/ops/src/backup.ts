/**
 * Nightly Postgres backup (Railway cron service).
 * pg_dump (custom format, compressed) → pg_restore --list to prove the archive is readable → upload to the bucket →
 * delete backups older than BACKUP_RETAIN_DAYS (always keeping the newest BACKUP_KEEP_MIN). Exits non-zero on failure.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, log } from "./env";
import { alert } from "./alert";
import { client, expired, listBackups, remove, s3Configured, upload } from "./s3";

function run(cmd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/** Never let the connection string (it holds the password) reach a log line. */
const scrub = (s: string) => (env.databaseUrl ? s.split(env.databaseUrl).join("<DATABASE_URL>") : s).replace(/postgres(ql)?:\/\/[^\s'"]+/g, "<url>");

async function main() {
  if (!env.databaseUrl) throw new Error("DATABASE_URL is not set");
  if (!s3Configured()) throw new Error("bucket variables are not set (BUCKET_ENDPOINT, BUCKET_NAME, BUCKET_ACCESS_KEY_ID, BUCKET_SECRET_ACCESS_KEY)");

  const started = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = mkdtempSync(join(tmpdir(), "squawk-backup-"));
  const file = join(dir, `squawk-${stamp}.dump`);
  try {
    const dump = await run("pg_dump", ["--format=custom", "--compress=9", "--no-owner", "--no-acl", `--file=${file}`, `--dbname=${env.databaseUrl}`]);
    if (dump.code !== 0) throw new Error(`pg_dump failed (${dump.code}): ${scrub(dump.stderr).slice(0, 800)}`);

    const check = await run("pg_restore", ["--list", file]);
    if (check.code !== 0) throw new Error(`pg_restore --list failed: ${scrub(check.stderr).slice(0, 800)}`);
    const tables = check.stdout.split("\n").filter((l) => / TABLE DATA /.test(l)).length;
    if (tables === 0) throw new Error("archive has no table data");

    const c = client();
    const key = `${env.backupPrefix}squawk-${stamp}.dump`;
    const bytes = await upload(c, key, file);

    const all = await listBackups(c);
    if (!all.some((o) => o.Key === key)) throw new Error(`uploaded ${key} but it is not listed in the bucket`);
    const old = expired(all, Date.now(), env.retainDays, env.keepMin);
    await remove(c, old);

    log("info", "backup ok", { key, bytes, tables, kept: all.length - old.length, deleted: old.map((o) => o.Key), ms: Date.now() - started });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().then(
  () => process.exit(0),
  async (e) => {
    const msg = scrub((e as Error).message);
    log("error", "backup FAILED", { err: msg });
    await alert(`🔴 Squawk nightly database backup FAILED: ${msg}`);
    process.exit(1);
  },
);
