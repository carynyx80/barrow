/**
 * Consensus panel (spec §9.2). Providers come from env: AI_PROVIDERS="anthropic,openai,..." with
 * <NAME>_API_KEY and <NAME>_MODEL (and optional <NAME>_BASE_URL for OpenAI-compatible endpoints).
 * Model ids are never hard-coded. Inputs are only verified numbers (live feed reads + local perps-math).
 */
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { marketById, params } from "@squawk/config";
import { BPS, WAD, feedAnswerToPrice, formatFixed, liquidationPrice, sizeForNotional } from "@squawk/perps-math";
import { readSession } from "./auth";
import { db, dbReady } from "./db";
import { env, providerBaseUrl, providerKey, providerModel } from "./env";
import { logger } from "./log";
import { getMarket } from "./markets";
import { WindowLimit } from "./ratelimit";

const OPENAI_COMPAT_DEFAULTS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  xai: "https://api.x.ai/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
};

interface Provider { name: string; model: string; kind: "anthropic" | "openai-compatible"; apiKey: string; baseUrl?: string }

export function configuredProviders(): Provider[] {
  const out: Provider[] = [];
  for (const name of env.aiProviders) {
    const apiKey = providerKey(name);
    const model = providerModel(name);
    if (!apiKey || !model) continue;
    if (name === "anthropic") out.push({ name, model, kind: "anthropic", apiKey, baseUrl: providerBaseUrl(name) });
    else {
      const baseUrl = providerBaseUrl(name) ?? OPENAI_COMPAT_DEFAULTS[name];
      if (baseUrl) out.push({ name, model, kind: "openai-compatible", apiKey, baseUrl: baseUrl.replace(/\/$/, "") });
    }
  }
  return out;
}

export const AnswerSchema = z.object({
  stance: z.enum(["bull", "bear", "neutral"]),
  confidence: z.number().int().min(0).max(100),
  thesis: z.array(z.string().min(1).max(300)).max(3),
  risks: z.array(z.string().min(1).max(300)).max(3),
  invalidation: z.string().min(1).max(300),
});
export type Answer = z.infer<typeof AnswerSchema>;

const PanelBody = z.object({
  marketId: z.string().min(1).max(32),
  side: z.enum(["long", "short"]),
  leverage: z.number().min(1).max(100),
  sizeUsd: z.number().min(1).max(10_000_000),
});

const SYSTEM = [
  "You are one independent member of a panel of language models reviewing a draft perpetual-futures ticket on Barrow.",
  "Use ONLY the numbers in the user's JSON. Do not invent prices, news, volumes, or events. If the data is thin, say so and lower confidence.",
  "You never place, modify or recommend executing orders. Describe the setup and its risks plainly; your output is shown with a 'Not advice' label.",
  'Respond with ONLY a JSON object, no prose, no code fences, exactly: {"stance":"bull"|"bear"|"neutral","confidence":0-100 integer,"thesis":[up to 3 short strings],"risks":[up to 3 short strings],"invalidation":"one short string"}.',
].join(" ");

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in response");
  return JSON.parse(text.slice(start, end + 1));
}

async function askAnthropic(p: Provider, user: string): Promise<string> {
  const client = new Anthropic({ apiKey: p.apiKey, ...(p.baseUrl ? { baseURL: p.baseUrl } : {}), timeout: 60_000, maxRetries: 1 });
  const res = await client.messages.create({
    model: p.model,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") throw new Error("model declined");
  return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

async function askOpenAiCompatible(p: Provider, user: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify({
        model: p.model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) throw new Error(`provider HTTP ${res.status}`);
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return j.choices?.[0]?.message?.content ?? "";
  } finally {
    clearTimeout(timer);
  }
}

async function askOne(p: Provider, user: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = p.kind === "anthropic" ? await askAnthropic(p, user) : await askOpenAiCompatible(p, user);
      const parsed = AnswerSchema.safeParse(extractJson(text));
      if (parsed.success) return { provider: p.name, model: p.model, ...parsed.data };
      logger.warn({ provider: p.name }, "panel answer failed schema validation");
    } catch (err) {
      logger.warn({ provider: p.name, err: (err as Error).message?.slice(0, 200) }, "panel provider error");
    }
  }
  return { provider: p.name, model: p.model, stance: null, confidence: null, thesis: [], risks: [], invalidation: null, error: "no answer" };
}

const limiter = new WindowLimit(params.aiPanelPerHour, 3_600_000);
const cache = new Map<string, { at: number; value: unknown }>();

const bucketLev = (x: number) => Math.round(x * 2) / 2;
const bucketSize = (x: number) => (x < 100 ? "lt100" : x < 1000 ? "100-1k" : x < 10_000 ? "1k-10k" : "gt10k");

export function registerAiRoutes(app: FastifyInstance) {
  app.post("/v1/ai/panel", async (req, reply) => {
    const providers = configuredProviders();
    if (providers.length === 0) return { status: "offline" };

    const b = PanelBody.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad-request", message: "marketId, side, leverage and sizeUsd are required." });
    const cfg = marketById(b.data.marketId);
    if (!cfg) return reply.code(404).send({ error: "not-found", message: "Unknown market." });
    const lev = params.leverage[cfg.kind];
    if (b.data.leverage > lev.hard) return reply.code(400).send({ error: "bad-leverage", message: `Max leverage on ${cfg.base} is ${lev.hard}x.` });

    const market = await getMarket(cfg.id);
    if (!market || market.index === null || market.indexRaw === null) {
      return reply.code(409).send({ error: "no-price", message: "No verified index price for this market right now." });
    }

    const key = [cfg.id, b.data.side, bucketLev(b.data.leverage), bucketSize(b.data.sizeUsd), market.roundId].join("|");
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;

    const session = readSession(req);
    for (const k of [`ip:${req.ip}`, ...(session ? [`addr:${session.address}`] : [])]) {
      const r = limiter.take(k);
      if (!r.ok) {
        reply.header("retry-after", String(r.retryAfterSec));
        return reply.code(429).send({ error: "rate-limited", message: `Panel limit is ${params.aiPanelPerHour} per hour.` });
      }
    }

    // Local, deterministic risk numbers from perps-math (never from an LLM).
    const P = feedAnswerToPrice(BigInt(market.indexRaw), market.decimals ?? 8);
    const marginWad = BigInt(Math.round(b.data.sizeUsd * 100)) * (WAD / 100n);
    const levTenths = BigInt(Math.round(b.data.leverage * 10));
    const notionalWad = (marginWad * levTenths) / 10n;
    const size = sizeForNotional(notionalWad, P);
    const mmrBps = BigInt(Math.round(lev.mmr * Number(BPS)));
    const liq = liquidationPrice({ size: b.data.side === "long" ? size : -size, entry: P, margin: marginWad }, mmrBps);

    const inputs = {
      marketId: cfg.id,
      label: cfg.label,
      kind: cfg.kind,
      feed: market.feed?.description ?? null,
      index: market.index,
      ageSec: market.ageSec,
      updatedAt: market.updatedAt,
      change24h: market.change24h,
      state: market.state,
      stateReason: market.stateReason,
      ticket: { side: b.data.side, leverage: b.data.leverage, marginUsd: b.data.sizeUsd, notionalUsd: formatFixed(notionalWad, 18, 2) },
      risk: {
        liquidationPrice: liq === null ? null : formatFixed(liq, 18, 4),
        maintenanceMarginPct: lev.mmr * 100,
        maxLossUsd: b.data.sizeUsd,
        maxPayoutUsd: b.data.sizeUsd * params.profitCapMultiple.value,
        entryAssumption: "index (vAMM premium not included; perps contracts not deployed)",
      },
      funding: null,
      openInterestSkew: null,
      squawkCallStats: null,
    };

    const user = `Draft ticket and verified inputs (JSON):\n${JSON.stringify(inputs)}`;
    const answers = await Promise.all(providers.map((p) => askOne(p, user)));
    const value = { status: "ok", inputs, answers, notAdvice: "Not advice. Models can be wrong." };
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 500) for (const [k, v] of cache) if (Date.now() - v.at > 60_000) cache.delete(k);

    if (dbReady()) {
      const hash = createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
      db()
        .query("INSERT INTO ai_runs (market, inputs_hash, outputs_json) VALUES ($1, $2, $3)", [cfg.id, hash, JSON.stringify(answers)])
        .catch(() => undefined);
    }
    return value;
  });
}
