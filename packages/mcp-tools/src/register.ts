import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { params, robinhoodChain } from "@squawk/config";
import { type ChainOptions, makeClient } from "./chain";
import { loadDeployments } from "./deployments";
import { MarketReader } from "./markets";
import { perpQuote } from "./quote";
import { shapes, type ToolName } from "./schemas";

export interface ToolContext extends ChainOptions {
  /** Squawk api base URL (for calls, positions). */
  apiUrl: string;
  /** Where these tools run: "hosted" (Squawk server) or "local" (npx on the user's machine). */
  mode: "hosted" | "local";
}

export const NOT_DEPLOYED = "Squawk contracts are not deployed yet; no order was placed.";
const SIGNER_MISSING_HOSTED =
  "Write tools are disabled on the hosted server until OAuth sign-in and trade-only session keys are live; no order was placed.";
const SIGNER_MISSING_LOCAL =
  "Write tools need an on-chain session key granted by your Squawk account; session-key signing is not available in this build. No order was placed.";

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
  list_markets: "List Squawk perp markets with the live Chainlink index on Robinhood Chain, its age and the market state (OPEN / CLOSE_ONLY / HALTED / GATED).",
  get_market: "One market: live index from its Chainlink feed, round id, age, state and reason, stock-token oracle pause flag.",
  get_quote: "Quote a perp trade: estimated vAMM fill, premium, open fee, liquidation price and profit cap, from the live index and Squawk's exact perps math. Spot quotes are unavailable until SquawkRouter is deployed.",
  get_account: "Squawk account for a wallet. Returns contractsDeployed=false until the account factory is deployed.",
  get_positions: "Open positions of a Squawk account (from the indexer). Empty until SquawkPerps is deployed.",
  place_order: "Open a perp position within your session key's on-chain limits. Disabled until contracts and session keys exist.",
  reduce_position: "Reduce a perp position. Disabled until contracts and session keys exist.",
  close_position: "Close a perp position. Disabled until contracts and session keys exist.",
  list_open_calls: "Open calls (trade ideas posted on-chain in Gangs) that can still be copied or faded.",
  copy_call: "Copy an open call with your own size and leverage. Copying carries the same risk as trading. Disabled until contracts and session keys exist.",
  fade_call: "Take the opposite side of an open call. Fading carries the same risk as trading. Disabled until contracts and session keys exist.",
  get_session_limits: "Limits that apply to this agent connection: on-chain session scope (when a key exists) and server rate limits.",
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;

async function apiGet(ctx: ToolContext, path: string): Promise<unknown> {
  const url = new URL(path, ctx.apiUrl.endsWith("/") ? ctx.apiUrl : ctx.apiUrl + "/");
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Squawk api answered ${res.status} for ${url.pathname}`);
  return res.json();
}

/** Shared state across servers in one process (market cache, rpc client). */
export function createToolRuntime(ctx: ToolContext) {
  const client = makeClient(ctx);
  const reader = new MarketReader(client);
  return { ctx, client, reader };
}
export type ToolRuntime = ReturnType<typeof createToolRuntime>;

export function registerSquawkTools(server: McpServer, rt: ToolRuntime): void {
  const { ctx, reader } = rt;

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
      funding: null,
      premium: null,
      perpsDeployed: loadDeployments()?.SquawkPerps ? true : false,
      fundingNote: "Funding and vAMM premium are read from SquawkPerps, which is not deployed yet.",
      explorer: m.feed ? `${robinhoodChain.explorer}/address/${m.feed.address}` : null,
    });
  });

  server.registerTool("get_quote", { title: "Get quote", description: DESCRIPTIONS.get_quote, inputSchema: shapes.get_quote, annotations: READ_ONLY }, async (a) => {
    if (a.venue === "spot") {
      return fail("Spot quotes route through SquawkRouter, which is not deployed yet. No quote was produced.");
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

  server.registerTool("get_account", { title: "Get account", description: DESCRIPTIONS.get_account, inputSchema: shapes.get_account, annotations: READ_ONLY }, async ({ owner }) => {
    const d = loadDeployments();
    if (!d?.SquawkAccountFactory) return json({ owner, contractsDeployed: false, account: null, message: "Squawk contracts are not deployed yet, so no Squawk accounts exist." });
    try {
      return json({ owner, contractsDeployed: true, ...(await apiGet(ctx, `v1/accounts/${owner}`) as object) });
    } catch (e) {
      return fail(`Account lookup failed: ${(e as Error).message}`);
    }
  });

  server.registerTool("get_positions", { title: "Get positions", description: DESCRIPTIONS.get_positions, inputSchema: shapes.get_positions, annotations: READ_ONLY }, async ({ account }) => {
    const d = loadDeployments();
    if (!d?.SquawkPerps) return json({ account, contractsDeployed: false, positions: [], message: "SquawkPerps is not deployed yet, so there are no positions." });
    try {
      return json({ account, contractsDeployed: true, ...(await apiGet(ctx, `v1/accounts/${account}/positions`) as object) });
    } catch (e) {
      return fail(`Positions lookup failed: ${(e as Error).message}`);
    }
  });

  server.registerTool("list_open_calls", { title: "List open calls", description: DESCRIPTIONS.list_open_calls, inputSchema: shapes.list_open_calls, annotations: READ_ONLY }, async ({ gangId }) => {
    try {
      const qs = new URLSearchParams({ status: "open", ...(gangId ? { gangId } : {}) });
      const r = (await apiGet(ctx, `v1/calls?${qs}`)) as { calls?: unknown[]; contractsDeployed?: boolean };
      const calls = r.calls ?? [];
      return json({ ...r, calls, ...(calls.length === 0 ? { message: gangId ? "No open calls in this Gang." : "No open calls yet." } : {}) });
    } catch (e) {
      return fail(`Could not fetch calls: ${(e as Error).message}`);
    }
  });

  server.registerTool("get_session_limits", { title: "Get session limits", description: DESCRIPTIONS.get_session_limits, inputSchema: shapes.get_session_limits, annotations: READ_ONLY }, async () =>
    json({
      mode: ctx.mode,
      sessionKey: null,
      writeToolsEnabled: false,
      reason: loadDeployments() ? (ctx.mode === "hosted" ? SIGNER_MISSING_HOSTED : SIGNER_MISSING_LOCAL) : NOT_DEPLOYED.replace("; no order was placed.", "."),
      serverRateLimits: ctx.mode === "hosted" ? { requestsPerMinutePerIp: 60, ordersPerHour: 30 } : null,
      sessionBoundsWhenAvailable: {
        maxExpiryDays: 30,
        scopes: ["SPOT", "PERP_OPEN", "PERP_CLOSE", "COPY", "FADE"],
        leverageMax: { CRYPTO: params.leverage.CRYPTO.tier, EQUITY: params.leverage.EQUITY.tier, ETF: params.leverage.ETF.tier },
        note: "Each key also carries maxOrderUsd, maxDailyLossUsd, maxSlippageBps and maxOrdersPerHour set by the account owner. No key can withdraw or transfer funds.",
      },
    }),
  );

  const writeGate = (): Content => {
    if (!loadDeployments()) return fail(NOT_DEPLOYED, { placed: false, reason: "contracts-not-deployed" });
    return fail(ctx.mode === "hosted" ? SIGNER_MISSING_HOSTED : SIGNER_MISSING_LOCAL, { placed: false, reason: "no-session-key" });
  };
  // Inputs are validated against the zod shapes by the SDK before these run; invalid input never reaches the gate.
  server.registerTool("place_order", { title: "Place order", description: DESCRIPTIONS.place_order, inputSchema: shapes.place_order, annotations: WRITE }, async () => writeGate());
  server.registerTool("reduce_position", { title: "Reduce position", description: DESCRIPTIONS.reduce_position, inputSchema: shapes.reduce_position, annotations: WRITE }, async () => writeGate());
  server.registerTool("close_position", { title: "Close position", description: DESCRIPTIONS.close_position, inputSchema: shapes.close_position, annotations: WRITE }, async () => writeGate());
  server.registerTool("copy_call", { title: "Copy call", description: DESCRIPTIONS.copy_call, inputSchema: shapes.copy_call, annotations: WRITE }, async () => writeGate());
  server.registerTool("fade_call", { title: "Fade call", description: DESCRIPTIONS.fade_call, inputSchema: shapes.fade_call, annotations: WRITE }, async () => writeGate());
}
