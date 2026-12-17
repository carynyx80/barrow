import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { env } from "./env";
import { logger } from "./log";

export class DbUnavailableError extends Error {
  constructor() {
    super("Database not configured or unreachable");
  }
}

let pool: pg.Pool | null = null;
let ready = false;

function sslFor(url: string): pg.PoolConfig["ssl"] {
  try {
    const u = new URL(url);
    const mode = u.searchParams.get("sslmode");
    if (mode === "require" || mode === "verify-full" || mode === "verify-ca" || mode === "prefer") {
      return { rejectUnauthorized: mode === "verify-full" || mode === "verify-ca" };
    }
  } catch {
    /* fall through */
  }
  return false;
}

function stripSslParams(url: string): string {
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
    logger.warn("DATABASE_URL not set: gangs, auth handles and stored oracle rounds use in-memory fallbacks or return 503");
    return false;
  }
  pool = new pg.Pool({
    connectionString: stripSslParams(env.databaseUrl),
    ssl: sslFor(env.databaseUrl),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (err) => logger.error({ err: err.message }, "pg pool error"));
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await migrate();
      ready = true;
      logger.info("database ready");
      return true;
    } catch (err) {
      logger.error({ attempt, err: (err as Error).message }, "database init failed");
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
  return false;
}

async function migrate() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const c = await pool!.connect();
  try {
    await c.query("SELECT pg_advisory_lock(4663)");
    for (const f of files) {
      await c.query(readFileSync(join(dir, f), "utf8"));
    }
    // One empty public room so the app isn't empty. Labelled as system-created; no messages are seeded.
    await c.query(
      `INSERT INTO gangs (name, slug, owner, visibility, system, member_cap)
       SELECT 'The Floor', 'the-floor', NULL, 'PUBLIC', true, 1000
       WHERE NOT EXISTS (SELECT 1 FROM gangs WHERE slug = 'the-floor')`,
    );
  } finally {
    await c.query("SELECT pg_advisory_unlock(4663)").catch(() => undefined);
    c.release();
  }
}

export const dbReady = () => ready && pool !== null;

export function db(): pg.Pool {
  if (!pool || !ready) throw new DbUnavailableError();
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
