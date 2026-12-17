import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { env } from "./env";
import { logger } from "./log";

let pool: pg.Pool | null = null;
let ready = false;

function sslFor(url: string): pg.PoolConfig["ssl"] {
  try {
    const mode = new URL(url).searchParams.get("sslmode");
    if (mode && ["require", "verify-full", "verify-ca", "prefer"].includes(mode)) return { rejectUnauthorized: mode.startsWith("verify") };
  } catch {
    /* ignore */
  }
  return false;
}
function stripSsl(url: string) {
  try {
    const u = new URL(url);
    u.searchParams.delete("sslmode");
    return u.toString();
  } catch {
    return url;
  }
}

export async function initDb(): Promise<boolean> {
  if (!env.databaseUrl) {
    logger.warn("DATABASE_URL not set: indexer reads the chain but stores nothing");
    return false;
  }
  pool = new pg.Pool({ connectionString: stripSsl(env.databaseUrl), ssl: sslFor(env.databaseUrl), max: 5, connectionTimeoutMillis: 10_000 });
  pool.on("error", (err) => logger.error({ err: err.message }, "pg pool error"));
  const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "schema.sql"), "utf8");
  for (let attempt = 1; attempt <= 5; attempt++) {
    const c = await pool.connect().catch((e: Error) => e);
    if (c instanceof Error) {
      logger.error({ attempt, err: c.message }, "database connect failed");
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
      continue;
    }
    try {
      await c.query("SELECT pg_advisory_lock(46631)");
      await c.query(sql);
      ready = true;
      logger.info("indexer schema ready");
      return true;
    } catch (err) {
      logger.error({ attempt, err: (err as Error).message }, "schema init failed");
    } finally {
      await c.query("SELECT pg_advisory_unlock(46631)").catch(() => undefined);
      c.release();
    }
    await new Promise((r) => setTimeout(r, 1_000 * attempt));
  }
  return false;
}

export const dbReady = () => ready && pool !== null;
export function db(): pg.Pool {
  if (!pool || !ready) throw new Error("database unavailable");
  return pool;
}
export async function dbPing(): Promise<boolean> {
  if (!pool || !ready) return false;
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
export async function closeDb() {
  if (pool) await pool.end().catch(() => undefined);
}
