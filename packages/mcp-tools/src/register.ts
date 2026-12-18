import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { params, robinhoodChain } from "@squawk/config";
import { type ChainOptions, makeClient } from "./chain";
import { MarketReader } from "./markets";
import { perpQuote } from "./quote";
import { shapes, type ToolName } from "./schemas";

export interface ToolContext extends ChainOptions {
  /** Barrow api base URL (for calls, positions). */
  apiUrl: string;
  /** Where these tools run: "hosted" (Barrow server) or "local" (npx on the user's machine). */
  mode: "hosted" | "local";
}

export const NO_KEY =
  "This tool needs a Barrow API key. Create one at Barrow → Agents (trade-only: it can place and close orders, never withdraw), then send it as `Authorization: Bearer brw_...` on the MCP connection. No order was placed.";

/** Per-connection auth: the user's API key from the MCP request's Authorization header (never stored by this server). */
export interface ToolAuth {
  apiKey?: string;
}

type Content = { content: { type: "text"; text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> };
const json = (data: unknown): Content => {
  const obj = (data && typeof data === "object" && !Array.isArray(data) ? data : { result: data }) as Record<string, unknown>;
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: obj };
};
const fail = (message: string, extra: Record<string, unknown> = {}): Content => ({
  content: [{ type: "text", text: message }],
  structuredContent: { error: message, ...extra },
  isError: true,
});

const DESCRIPTIONS: Record<ToolName, string> = {
  list_markets: "List Barrow perp markets with the live Chainlink index on Robinhood Chain, its age and the market state (OPEN / CLOSE_ONLY / HALTED / GATED).",
  get_market: "One market: live index from its Chainlink feed, round id, age, state and reason, stock-token oracle pause flag.",
  get_quote: "Quote a perp trade: estimated vAMM fill, premium, open fee, liquidation price and profit cap, from the live index and Barrow's exact perps math. Spot quotes are unavailable until BarrowRouter is deployed.",
  get_account: "Your Barrow balance, held margin, equity and unrealised PnL (needs your API key).",
  get_positions: "Your open Barrow positions with PnL at index, liquidation price and funding owed (needs your API key).",
  place_order: "Open a perp position (USDG-settled, off-chain ledger) within your API key's limits. sizeUsd is notional; margin = sizeUsd / leverage.",
  reduce_position: "Reduce a position by a USD notional amount at index (needs your API key).",
  close_position: "Close a position fully at the index-anchored vAMM price (needs your API key).",
  list_open_calls: "Open calls (trade ideas posted in Gangs) that can still be copied or faded.",
  copy_call: "Copy an open call with your own size and leverage, inside its 3-minute window. Copying carries the same risk as trading.",
  fade_call: "Take the opposite side of an open call inside its window. Fading carries the same risk as trading.",
  get_session_limits: "Limits that apply to this agent connection: API key scope enforced by the Barrow server and rate limits.",
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;

export class ApiCallError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function api(ctx: ToolContext, path: string, opts: { method?: "GET" | "POST"; body?: unknown; apiKey?: string } = {}): Promise<unknown> {
  const url = new URL(path, ctx.apiUrl.endsWith("/") ? ctx.apiUrl : ctx.apiUrl + "/");
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`;
  const res = await fetch(url, {
    method: opts.method ?? "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
  if (!res.ok) throw new ApiCallError(res.status, data?.error ?? "error", data?.message ?? `Barrow api answered ${res.status} for ${url.pathname}`);
  return data;
}
const apiGet = (ctx: ToolContext, path: string, apiKey?: string) => api(ctx, path, { apiKey });

/** Shared state across servers in one process (market cache, rpc client). */
export function createToolRuntime(ctx: ToolContext) {
  const client = makeClient(ctx);
  const reader = new MarketReader(client);
  return { ctx, client, reader };
}
export type ToolRuntime = ReturnType<typeof createToolRuntime>;

export function registerBarrowTools(server: McpServer, rt: ToolRuntime, auth: ToolAuth = {}): void {
  const { ctx, reader } = rt;
  const apiKey = auth.apiKey && /^(?:brw|sqk)_[A-Za-z0-9_-]{20,80}$/.test(auth.apiKey) ? auth.apiKey : undefined;
  const refused = (e: unknown, what: string): Content =>
    e instanceof ApiCallError
      ? fail(`${what} refused by Barrow (${e.code}): ${e.message}`, { placed: false, code: e.code, status: e.status })
      : fail(`${what} failed: ${(e as Error).message}`, { placed: false });

  server.registerTool("list_markets", { title: "List markets", description: DESCRIPTIONS.list_markets, inputSchema: shapes.list_markets, annotations: READ_ONLY }, async () => {
    try {
      const r = await reader.list();
      return json({ chainId: robinhoodChain.id, ...r, source: "Chainlink feeds on Robinhood Chain, read via multicall" });
    } catch (e) {
      return fail(`Could not read markets from Robinhood Chain: ${(e as Error).message}`);
    }
  });

  server.registerTool("get_market", { title: "Get market", description: DESCRIPTIONS.get_market, inputSchema: shapes.get_market, annotations: READ_ONLY }, async ({ id }) => {
    const m = await reader.get(id);
    if (!m) return fail(`Unknown market ${id}`);
    if (m.state === "HALTED" && m.stateReason === "Feed read failed") return fail("Could not read the feed from Robinhood Chain right now; try again.", { market: m.id });
    return json({
      ...m,
      engine: "off-chain custodial (USDG ledger on Barrow's server; prices are live Chainlink reads)",
      explorer: m.feed ? `${robinhoodChain.explorer}/address/${m.feed.address}` : null,
    });
  });

  server.registerTool("get_quote", { title: "Get quote", description: DESCRIPTIONS.get_quote, inputSchema: shapes.get_quote, annotations: READ_ONLY }, async (a) => {
    if (a.venue === "spot") {
      return fail("Spot on Barrow is a synthetic 1× long (perp venue with leverage 1); use venue=perp with leverage 1. No AMM spot quote is produced.");
    }
    if (!a.market || !a.side || a.sizeUsd === undefined || a.leverage === undefined) {
      return fail("Perp quotes need market, side, sizeUsd and leverage.");
    }
    const m = await reader.get(a.market);
    if (!m) return fail(`Unknown market ${a.market}`);
    try {
      const q = perpQuote(m, { side: a.side, sizeUsd: a.sizeUsd, leverage: a.leverage });
      return q.ok ? json(q) : fail(q.reason, { market: q.market, state: q.state });
    } catch (e) {
      return fail(`Quote failed: ${(e as Error).message}`);
    }
  });

  server.registerTool("get_account", { title: "Get account", description: DESCRIPTIONS.get_account, inputSchema: shapes.get_account, annotations: READ_ONLY }, async () => {
    if (!apiKey) return fail(NO_KEY.replace(" No order was placed.", ""), { reason: "no-api-key" });
    try {
      return json(await apiGet(ctx, "v1/account", apiKey));
    } catch (e) {
      return refused(e, "Account lookup");
    }
  });

  server.registerTool("get_positions", { title: "Get positions", description: DESCRIPTIONS.get_positions, inputSchema: shapes.get_positions, annotations: READ_ONLY }, async ({ status }) => {
    if (!apiKey) return fail(NO_KEY.replace(" No order was placed.", ""), { reason: "no-api-key" });
    try {
      return json(await apiGet(ctx, `v1/positions?status=${status ?? "open"}`, apiKey));
    } catch (e) {
      return refused(e, "Positions lookup");
    }
  });

  server.registerTool("list_open_calls", { title: "List open calls", description: DESCRIPTIONS.list_open_calls, inputSchema: shapes.list_open_calls, annotations: READ_ONLY }, async ({ gangId }) => {
    try {
      const qs = new URLSearchParams({ status: "open", ...(gangId ? { gangId } : {}) });
      const r = (await apiGet(ctx, `v1/calls?${qs}`)) as { calls?: unknown[] };
      const calls = r.calls ?? [];
      return json({ ...r, calls, ...(calls.length === 0 ? { message: gangId ? "No open calls in this Gang." : "No open calls yet." } : {}) });
    } catch (e) {
      return fail(`Could not fetch calls: ${(e as Error).message}`);
    }
  });

  server.registerTool("get_session_limits", { title: "Get session limits", description: DESCRIPTIONS.get_session_limits, inputSchema: shapes.get_session_limits, annotations: READ_ONLY }, async () =>
    json({
      mode: ctx.mode,
      apiKeyPresent: Boolean(apiKey),
      writeToolsEnabled: Boolean(apiKey),
      ...(apiKey ? {} : { reason: NO_KEY.replace(" No order was placed.", "") }),
      enforcedByServer: [
        "maxOrderUsd (notional per order)", "maxLeverage", "maxDailyLossUsd (realised + unrealised losses + fees today, UTC; closes always allowed)",
        "markets allow-list", "expiry ≤ 30 days", "60 requests/min and 30 orders/hour per key",
      ],
      leverageMax: { CRYPTO: params.leverage.CRYPTO.base, EQUITY: params.leverage.EQUITY.base, ETF: params.leverage.ETF.base },
      serverRateLimits: ctx.mode === "hosted" ? { requestsPerMinutePerIp: 60 } : null,
      forbidden: "API keys can never withdraw, transfer, create or revoke keys, or post chat.",
    }),
  );

  const needKey = (): Content | null => (apiKey ? null : fail(NO_KEY, { placed: false, reason: "no-api-key" }));
  const order = async (body: Record<string, unknown>, what: string): Promise<Content> => {
    try {
      return json({ placed: true, ...((await api(ctx, "v1/orders", { method: "POST", body, apiKey })) as object) });
    } catch (e) {
      return refused(e, what);
    }
  };

  server.registerTool("place_order", { title: "Place order", description: DESCRIPTIONS.place_order, inputSchema: shapes.place_order, annotations: WRITE }, async (a) => {
    const nk = needKey();
    if (nk) return nk;
    let maxSlippageBps: number | undefined;
    if (a.limitPrice !== undefined) {
      const m = await reader.get(a.market);
      const idx = m?.index ? Number(m.index) : NaN;
      if (!Number.isFinite(idx) || idx <= 0) return fail("No live index to check the limit price against; no order was placed.", { placed: false });
      if ((a.side === "long" && a.limitPrice < idx) || (a.side === "short" && a.limitPrice > idx)) {
        return fail(`Limit ${a.limitPrice} is already worse than the index ${idx}; no order was placed.`, { placed: false });
      }
      maxSlippageBps = Math.min(1000, Math.floor((Math.abs(a.limitPrice - idx) / idx) * 10_000));
    }
    return order({ marketId: a.market, side: a.side, marginUsd: +(a.sizeUsd / a.leverage).toFixed(6), leverage: a.leverage, ...(maxSlippageBps !== undefined ? { maxSlippageBps } : {}) }, "Order");
  });

  server.registerTool("close_position", { title: "Close position", description: DESCRIPTIONS.close_position, inputSchema: shapes.close_position, annotations: WRITE }, async ({ positionId }) => {
    const nk = needKey();
    if (nk) return nk;
    try {
      return json({ closed: true, ...((await api(ctx, `v1/positions/${positionId}/close`, { method: "POST", body: {}, apiKey })) as object) });
    } catch (e) {
      return refused(e, "Close");
    }
  });

  server.registerTool("reduce_position", { title: "Reduce position", description: DESCRIPTIONS.reduce_position, inputSchema: shapes.reduce_position, annotations: WRITE }, async ({ positionId, sizeUsd }) => {
    const nk = needKey();
    if (nk) return nk;
    try {
      const r = (await apiGet(ctx, "v1/positions?status=open", apiKey)) as { positions: { id: string; notional: string }[] };
      const p = r.positions.find((x) => x.id === positionId);
      if (!p) return fail(`No open position ${positionId} on this account.`, { placed: false });
      const n = Number(p.notional);
      if (!(n > 0)) return fail("Position notional unknown right now (no index); try again.", { placed: false });
      const fraction = Math.min(1, sizeUsd / n);
      return json({ reduced: true, fraction, ...((await api(ctx, `v1/positions/${positionId}/close`, { method: "POST", body: { fraction }, apiKey })) as object) });
    } catch (e) {
      return refused(e, "Reduce");
    }
  });

  const copyOrFade = (kind: "copy" | "fade") => async ({ callId, sizeUsd, leverage }: { callId: string; sizeUsd: number; leverage: number }): Promise<Content> => {
    const nk = needKey();
    if (nk) return nk;
    try {
      const r = (await apiGet(ctx, `v1/calls/${callId}`, apiKey)) as { call: { marketId: string; side: "long" | "short"; status: string } };
      const side = kind === "copy" ? r.call.side : r.call.side === "long" ? "short" : "long";
      return order({ marketId: r.call.marketId, side, marginUsd: +(sizeUsd / leverage).toFixed(6), leverage, callId, kind }, kind === "copy" ? "Copy" : "Fade");
    } catch (e) {
      return refused(e, kind === "copy" ? "Copy" : "Fade");
    }
  };
  server.registerTool("copy_call", { title: "Copy call", description: DESCRIPTIONS.copy_call, inputSchema: shapes.copy_call, annotations: WRITE }, copyOrFade("copy"));
  server.registerTool("fade_call", { title: "Fade call", description: DESCRIPTIONS.fade_call, inputSchema: shapes.fade_call, annotations: WRITE }, copyOrFade("fade"));
}
