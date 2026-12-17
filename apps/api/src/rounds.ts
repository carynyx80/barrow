/**
 * Storage for real Chainlink rounds read from Robinhood Chain.
 * Postgres when DATABASE_URL is configured; otherwise an in-process store (lost on restart).
 * Nothing here is ever synthesised: every row is a round returned by the feed contract.
 */
import { db, dbReady } from "./db";

export interface Round {
  roundId: bigint;
  answer: bigint;
  updatedAt: number; // unix seconds
}

const MEM_CAP = 20_000;
const mem = new Map<string, Map<string, Round>>();

export async function insertRounds(feed: string, rounds: Round[]): Promise<number> {
  const valid = rounds.filter((r) => r.answer > 0n && r.updatedAt > 0);
  if (valid.length === 0) return 0;
  if (dbReady()) {
    const values: string[] = [];
    const args: unknown[] = [];
    valid.forEach((r, i) => {
      values.push(`($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4})`);
      args.push(feed, r.roundId.toString(), r.answer.toString(), r.updatedAt);
    });
    const res = await db().query(
      `INSERT INTO oracle_rounds (feed, round_id, answer, updated_at) VALUES ${values.join(",")}
       ON CONFLICT (feed, round_id) DO NOTHING`,
      args,
    );
    return res.rowCount ?? 0;
  }
  let m = mem.get(feed);
  if (!m) mem.set(feed, (m = new Map()));
  let n = 0;
  for (const r of valid) {
    const k = r.roundId.toString();
    if (!m.has(k)) {
      m.set(k, r);
      n++;
    }
  }
  if (m.size > MEM_CAP) {
    const sorted = [...m.values()].sort((a, b) => a.updatedAt - b.updatedAt);
    for (const r of sorted.slice(0, m.size - MEM_CAP)) m.delete(r.roundId.toString());
  }
  return n;
}

export async function maxRoundId(feed: string): Promise<bigint | null> {
  if (dbReady()) {
    const r = await db().query<{ m: string | null }>("SELECT max(round_id)::text AS m FROM oracle_rounds WHERE feed = $1", [feed]);
    return r.rows[0]?.m ? BigInt(r.rows[0].m) : null;
  }
  const m = mem.get(feed);
  if (!m || m.size === 0) return null;
  let best: bigint | null = null;
  for (const r of m.values()) if (best === null || r.roundId > best) best = r.roundId;
  return best;
}

export async function roundsSince(feed: string, sinceSec: number): Promise<Round[]> {
  if (dbReady()) {
    const r = await db().query<{ round_id: string; answer: string; updated_at: string }>(
      `SELECT round_id::text, answer::text, updated_at::text FROM oracle_rounds
       WHERE feed = $1 AND updated_at >= $2 ORDER BY updated_at ASC, round_id ASC LIMIT 20000`,
      [feed, sinceSec],
    );
    return r.rows.map((x) => ({ roundId: BigInt(x.round_id), answer: BigInt(x.answer), updatedAt: Number(x.updated_at) }));
  }
  const m = mem.get(feed);
  if (!m) return [];
  return [...m.values()].filter((r) => r.updatedAt >= sinceSec).sort((a, b) => a.updatedAt - b.updatedAt);
}

/** Latest stored round at or before `ts`, or null when history doesn't reach that far back. */
export async function roundAtOrBefore(feed: string, ts: number): Promise<Round | null> {
  if (dbReady()) {
    const r = await db().query<{ round_id: string; answer: string; updated_at: string }>(
      `SELECT round_id::text, answer::text, updated_at::text FROM oracle_rounds
       WHERE feed = $1 AND updated_at <= $2 ORDER BY updated_at DESC, round_id DESC LIMIT 1`,
      [feed, ts],
    );
    const x = r.rows[0];
    return x ? { roundId: BigInt(x.round_id), answer: BigInt(x.answer), updatedAt: Number(x.updated_at) } : null;
  }
  const m = mem.get(feed);
  if (!m) return null;
  let best: Round | null = null;
  for (const r of m.values()) if (r.updatedAt <= ts && (!best || r.updatedAt > best.updatedAt)) best = r;
  return best;
}
