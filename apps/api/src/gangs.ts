import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { params } from "@squawk/config";
import { requireSession } from "./auth";
import { db, dbReady, DbUnavailableError } from "./db";
import { hub } from "./hub";
import { moderate } from "./moderation";
import { TokenBucket } from "./ratelimit";

export interface Message {
  id: string;
  gangId: string;
  author: { address: string | null; handle: string | null };
  body: string;
  createdAt: string;
  kind: "chat" | "system";
}

export interface Gang {
  id: string;
  name: string;
  slug: string;
  owner: string | null;
  visibility: "PUBLIC" | "INVITE";
  system: boolean;
  memberCap: number;
  memberCount: number;
  messageCount: number;
  createdAt: string;
  lastMessageAt: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const chatLimiter = new TokenBucket(params.chatRatePerSec, params.chatBurst);
const createLimiter = new TokenBucket(1 / 60, 3);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GANG_SELECT = `
  SELECT g.id, g.name, g.slug, g.owner, g.visibility, g.system, g.member_cap, g.created_at,
    (SELECT count(*) FROM gang_members m WHERE m.gang_id = g.id)::int AS member_count,
    (SELECT count(*) FROM messages x WHERE x.gang_id = g.id AND x.deleted_by IS NULL)::int AS message_count,
    (SELECT max(created_at) FROM messages x WHERE x.gang_id = g.id AND x.deleted_by IS NULL) AS last_message_at
  FROM gangs g`;

interface GangRow {
  id: string; name: string; slug: string; owner: string | null; visibility: "PUBLIC" | "INVITE"; system: boolean;
  member_cap: number; created_at: Date; member_count: number; message_count: number; last_message_at: Date | null;
}

const toGang = (r: GangRow): Gang => ({
  id: r.id, name: r.name, slug: r.slug, owner: r.owner, visibility: r.visibility, system: r.system,
  memberCap: r.member_cap, memberCount: r.member_count, messageCount: r.message_count,
  createdAt: r.created_at.toISOString(), lastMessageAt: r.last_message_at ? r.last_message_at.toISOString() : null,
});

interface MsgRow { id: string; gang_id: string; address: string | null; handle: string | null; body: string; kind: "chat" | "system"; created_at: Date }
const toMessage = (r: MsgRow): Message => ({
  id: String(r.id), gangId: r.gang_id, author: { address: r.address, handle: r.handle }, body: r.body,
  createdAt: r.created_at.toISOString(), kind: r.kind,
});

function requireDb() {
  if (!dbReady()) throw new DbUnavailableError();
  return db();
}

export async function findGang(idOrSlug: string): Promise<Gang | null> {
  const d = requireDb();
  const byId = UUID.test(idOrSlug);
  const r = await d.query<GangRow>(`${GANG_SELECT} WHERE ${byId ? "g.id = $1::uuid" : "g.slug = $1"}`, [byId ? idOrSlug : idOrSlug.toLowerCase()]);
  return r.rows[0] ? toGang(r.rows[0]) : null;
}

export async function listGangs(): Promise<Gang[]> {
  const r = await requireDb().query<GangRow>(`${GANG_SELECT} WHERE g.visibility = 'PUBLIC' ORDER BY g.system DESC, last_message_at DESC NULLS LAST, g.created_at DESC LIMIT 200`);
  return r.rows.map(toGang);
}

async function recentMessages(gangId: string, limit = 100): Promise<Message[]> {
  const r = await requireDb().query<MsgRow>(
    `SELECT * FROM (
       SELECT x.id, x.gang_id, x.address, u.handle, x.body, x.kind, x.created_at
       FROM messages x LEFT JOIN users u ON u.address = x.address
       WHERE x.gang_id = $1 AND x.deleted_by IS NULL ORDER BY x.id DESC LIMIT $2
     ) t ORDER BY id ASC`,
    [gangId, limit],
  );
  return r.rows.map(toMessage);
}

async function members(gangId: string) {
  const r = await requireDb().query<{ address: string; handle: string | null; role: string }>(
    `SELECT m.address, u.handle, m.role FROM gang_members m LEFT JOIN users u ON u.address = m.address
     WHERE m.gang_id = $1 ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'MOD' THEN 1 ELSE 2 END, m.joined_at ASC LIMIT 1000`,
    [gangId],
  );
  return r.rows;
}

function slugify(name: string) {
  const s = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s || "gang";
}

export async function joinGang(gangId: string, address: string): Promise<{ joined: boolean; role: string }> {
  const d = requireDb();
  const g = await findGang(gangId);
  if (!g) throw new ApiError(404, "not-found", "Gang not found.");
  const existing = await d.query<{ role: string }>("SELECT role FROM gang_members WHERE gang_id = $1 AND address = $2", [g.id, address]);
  if (existing.rows[0]) return { joined: false, role: existing.rows[0].role };
  if (g.visibility !== "PUBLIC") throw new ApiError(403, "invite-only", "This Gang is invite-only.");
  if (g.memberCount >= g.memberCap) throw new ApiError(409, "full", "This Gang is full.");
  await d.query("INSERT INTO gang_members (gang_id, address, role) VALUES ($1, $2, 'MEMBER') ON CONFLICT DO NOTHING", [g.id, address]);
  return { joined: true, role: "MEMBER" };
}

export async function postMessage(gangIdOrSlug: string, address: string, rawBody: unknown): Promise<Message> {
  if (!chatLimiter.take(address)) throw new ApiError(429, "rate-limited", "Slow down: 1 message per second.");
  const mod = moderate(rawBody);
  if (!mod.ok) throw new ApiError(400, mod.code, mod.message);
  const d = requireDb();
  const g = await findGang(gangIdOrSlug);
  if (!g) throw new ApiError(404, "not-found", "Gang not found.");
  const m = await d.query<{ role: string; muted_until: Date | null }>(
    "SELECT role, muted_until FROM gang_members WHERE gang_id = $1 AND address = $2",
    [g.id, address],
  );
  if (!m.rows[0]) await joinGang(g.id, address); // public rooms: posting joins you
  else if (m.rows[0].muted_until && m.rows[0].muted_until.getTime() > Date.now()) {
    throw new ApiError(403, "muted", "You are muted in this Gang.");
  }
  const r = await d.query<MsgRow>(
    `WITH ins AS (INSERT INTO messages (gang_id, address, body, kind) VALUES ($1, $2, $3, 'chat') RETURNING *)
     SELECT ins.id, ins.gang_id, ins.address, u.handle, ins.body, ins.kind, ins.created_at FROM ins LEFT JOIN users u ON u.address = ins.address`,
    [g.id, address, mod.body],
  );
  const msg = toMessage(r.rows[0]);
  hub.toRoom(g.id, { t: "msg", message: msg });
  return msg;
}

const CreateBody = z.object({ name: z.string().min(3).max(40), visibility: z.enum(["PUBLIC", "INVITE"]).default("PUBLIC") });

export function registerGangRoutes(app: FastifyInstance) {
  app.get("/v1/gangs", async () => ({ gangs: await listGangs() }));

  app.post("/v1/gangs", async (req, reply) => {
    const s = requireSession(req, reply);
    if (!s) return;
    const d = requireDb();
    const b = CreateBody.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad-request", message: "Name must be 3 to 40 characters." });
    if (b.data.visibility !== "PUBLIC") {
      return reply.code(403).send({ error: "tier-required", message: "Invite-only Gangs are a $BARROW tier perk and aren't available yet." });
    }
    if (!createLimiter.take(s.address)) return reply.code(429).send({ error: "rate-limited", message: "Too many Gangs created." });
    const name = b.data.name.trim().replace(/\s+/g, " ");
    const mod = moderate(name);
    if (!mod.ok) return reply.code(400).send({ error: mod.code, message: mod.message });
    const owned = await d.query<{ n: number }>("SELECT count(*)::int AS n FROM gangs WHERE owner = $1", [s.address]);
    if ((owned.rows[0]?.n ?? 0) >= 1) {
      return reply.code(409).send({ error: "limit", message: "Tier 0 accounts can own one public Gang." });
    }
    const baseSlug = slugify(name);
    let slug = baseSlug;
    for (let i = 2; i < 50; i++) {
      const ex = await d.query("SELECT 1 FROM gangs WHERE slug = $1", [slug]);
      if (!ex.rowCount) break;
      slug = `${baseSlug}-${i}`;
    }
    const c = await d.connect();
    try {
      await c.query("BEGIN");
      const g = await c.query<{ id: string }>(
        "INSERT INTO gangs (name, slug, owner, visibility, member_cap) VALUES ($1, $2, $3, 'PUBLIC', 50) RETURNING id",
        [name, slug, s.address],
      );
      await c.query("INSERT INTO gang_members (gang_id, address, role) VALUES ($1, $2, 'OWNER')", [g.rows[0].id, s.address]);
      await c.query("COMMIT");
      const gang = await findGang(g.rows[0].id);
      return reply.code(201).send(gang);
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      if ((err as { code?: string }).code === "23505") return reply.code(409).send({ error: "taken", message: "That name is taken." });
      throw err;
    } finally {
      c.release();
    }
  });

  app.get<{ Params: { id: string } }>("/v1/gangs/:id", async (req, reply) => {
    const g = await findGang(req.params.id);
    if (!g) return reply.code(404).send({ error: "not-found", message: "Gang not found." });
    const [m, msgs] = await Promise.all([members(g.id), recentMessages(g.id)]);
    const { viewCall } = await import("./engine"); // lazy: engine imports this module
    const cr = await requireDb().query("SELECT * FROM calls WHERE gang_id = $1 ORDER BY posted_at DESC LIMIT 20", [g.id]);
    const calls = await Promise.all(cr.rows.map((c) => viewCall(c)));
    return { gang: g, members: m, messages: msgs, calls, presence: hub.count(g.id) };
  });

  app.post<{ Params: { id: string } }>("/v1/gangs/:id/join", async (req, reply) => {
    const s = requireSession(req, reply);
    if (!s) return;
    const r = await joinGang(req.params.id, s.address);
    return { ok: true, ...r };
  });

  app.post<{ Params: { id: string } }>("/v1/gangs/:id/messages", async (req, reply) => {
    const s = requireSession(req, reply);
    if (!s) return;
    const body = (req.body as { body?: unknown } | undefined)?.body;
    const msg = await postMessage(req.params.id, s.address, body);
    return reply.code(201).send({ message: msg });
  });
}
