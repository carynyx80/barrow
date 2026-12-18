import Fastify, { type FastifyBaseLogger } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createToolRuntime, READ_TOOLS, registerBarrowTools, SERVER_INFO, SERVER_INSTRUCTIONS, WRITE_TOOLS } from "@squawk/mcp-tools";
import { env } from "./env";
import { logger } from "./log";

const runtime = createToolRuntime({ apiUrl: env.apiUrl, rpcPrimary: env.rpcPrimary, rpcSecondary: env.rpcSecondary, mode: "hosted" });

const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, trustProxy: true, bodyLimit: 256 * 1024 });

// ── 60 requests / minute / IP (sliding window) ──
const hits = new Map<string, number[]>();
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of hits) {
    const keep = arr.filter((t) => now - t < 60_000);
    if (keep.length) hits.set(k, keep);
    else hits.delete(k);
  }
}, 60_000).unref();
function limited(ip: string): number {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (arr.length >= env.rateLimitPerMin) {
    hits.set(ip, arr);
    return Math.ceil((arr[0] + 60_000 - now) / 1000);
  }
  arr.push(now);
  hits.set(ip, arr);
  return 0;
}

const info = () => ({
  name: "barrow-mcp",
  transport: "streamable-http (stateless)",
  endpoint: "/mcp",
  auth: "Read tools are public. Write tools and get_account/get_positions use your Barrow API key sent as `Authorization: Bearer brw_...` on each MCP request; the key is forwarded to the Barrow api and never stored here.",
  engine: "off-chain custodial (Barrow USDG ledger); limits are enforced by the api per key",
  readTools: READ_TOOLS,
  writeTools: { names: WRITE_TOOLS, enabled: "with an API key" },
  rateLimit: `${env.rateLimitPerMin} requests per minute per IP`,
  forbidden: "No tool can withdraw, transfer, grant or revoke keys, or post chat.",
});

app.get("/healthz", async () => ({ ok: true, rpc: runtime.reader.healthy(), engine: "offchain" }));
app.get("/", async () => info());

app.post("/mcp", async (req, reply) => {
  const wait = limited(req.ip);
  if (wait > 0) {
    reply.header("retry-after", String(wait));
    return reply.code(429).send({ jsonrpc: "2.0", error: { code: -32000, message: `Rate limited: ${env.rateLimitPerMin} requests per minute. Retry in ${wait}s.` }, id: null });
  }
  // Stateless: a fresh server + transport per request (no session state to leak between clients).
  const server = new McpServer(SERVER_INFO, { instructions: SERVER_INSTRUCTIONS });
  const authz = req.headers.authorization;
  const apiKey = authz && /^Bearer\s+(?:brw|sqk)_/i.test(authz) ? authz.replace(/^Bearer\s+/i, "").trim() : undefined;
  registerBarrowTools(server, runtime, { apiKey });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  reply.hijack();
  reply.raw.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  } catch (err) {
    req.log.error({ err: (err as Error).message }, "mcp request failed");
    if (!reply.raw.headersSent) {
      reply.raw.writeHead(500, { "content-type": "application/json" });
      reply.raw.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }));
    }
  }
});

// Stateless server: no standalone SSE stream and no sessions to delete (MCP spec allows 405 here).
const notAllowed = async (_req: unknown, reply: import("fastify").FastifyReply) => {
  reply.header("allow", "POST");
  return reply.code(405).send({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: this MCP server is stateless; use POST /mcp." }, id: null, server: info() });
};
app.get("/mcp", notAllowed);
app.delete("/mcp", notAllowed);

await app.listen({ port: env.port, host: env.host });
logger.info({ apiUrl: env.apiUrl }, "barrow mcp listening");
void runtime.reader.snapshot(); // warm the market cache

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  setTimeout(() => process.exit(1), 10_000).unref();
  await app.close().catch(() => undefined);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err: (err as Error)?.message }, "unhandled rejection"));
