import pg from "pg";
import { env } from "./env";
import { logger } from "./log";

let pool: pg.Pool | null = null;
let ready = false;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS streams (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  streamer     text NOT NULL,
  gang_id      text,
  livekit_room text NOT NULL UNIQUE,
  status       text NOT NULL DEFAULT 'CREATED',
  started_at   timestamptz,
  ended_at     timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS streams_status ON streams (status);
`;

export async function initDb(): Promise<boolean> {
  if (!env.databaseUrl) {
    logger.warn("DATABASE_URL not set: stream ownership cannot be checked, so only viewer (subscribe) tokens are issued");
    return false;
  }
  const u = new URL(env.databaseUrl);
  const mode = u.searchParams.get("sslmode");
  u.searchParams.delete("sslmode");
  pool = new pg.Pool({ connectionString: u.toString(), ssl: mode === "require" ? { rejectUnauthorized: false } : false, max: 5, connectionTimeoutMillis: 10_000 });
  pool.on("error", (e) => logger.error({ err: e.message }, "pg pool error"));
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await pool.query(SCHEMA);
      ready = true;
      logger.info("streams schema ready");
      return true;
    } catch (err) {
      logger.error({ attempt, err: (err as Error).message }, "database init failed");
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
  return false;
}
export const dbReady = () => ready && pool !== null;
export const db = () => {
  if (!pool || !ready) throw new Error("database unavailable");
  return pool;
};
export async function closeDb() {
  if (pool) await pool.end().catch(() => undefined);
}
