/**
 * Squawk MCP tools over stdio, running on your own machine.
 * Same tools as the hosted server. Squawk's server never sees anything you configure here.
 * stdout carries the MCP protocol, so all logging goes to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createToolRuntime, registerSquawkTools, SERVER_INFO, SERVER_INSTRUCTIONS } from "@squawk/mcp-tools";

const str = (k: string) => (process.env[k]?.trim() ? process.env[k]!.trim() : undefined);

const runtime = createToolRuntime({
  apiUrl: str("SQUAWK_API_URL") ?? str("API_URL") ?? "https://api-production-4f5a1fdd.up.railway.app",
  rpcPrimary: str("RPC_URL_PRIMARY"),
  rpcSecondary: str("RPC_URL_SECONDARY"),
  mode: "local",
});

const server = new McpServer(SERVER_INFO, { instructions: SERVER_INSTRUCTIONS });
registerSquawkTools(server, runtime, { apiKey: str("SQUAWK_API_KEY") });
await server.connect(new StdioServerTransport());
process.stderr.write(`squawk-mcp-local: ready on stdio (read tools live; write tools ${str("SQUAWK_API_KEY") ? "enabled with SQUAWK_API_KEY" : "need SQUAWK_API_KEY"})\n`);

const stop = async () => {
  await server.close().catch(() => undefined);
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
process.stdin.on("close", () => void stop());
