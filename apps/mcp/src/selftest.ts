/** Connects to a running Squawk MCP server with the official SDK client and exercises the tools. Usage: MCP_URL=http://localhost:8080/mcp tsx src/selftest.ts */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = new URL(process.env.MCP_URL ?? "http://localhost:8080/mcp");
const client = new Client({ name: "squawk-selftest", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(url));
const tools = await client.listTools();
console.log("tools:", tools.tools.map((t) => t.name).join(", "));
const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]?.text ?? "");
const m = await client.callTool({ name: "get_market", arguments: { id: "BTC-USD" } });
const mk = JSON.parse(text(m));
console.log("get_market BTC-USD:", { index: mk.index, ageSec: mk.ageSec, state: mk.state, roundId: mk.roundId });
if (!mk.index || Number(mk.index) <= 0) throw new Error("no live BTC price");
const q = await client.callTool({ name: "get_quote", arguments: { venue: "perp", market: "ETH-USD", side: "long", sizeUsd: 1000, leverage: 5 } });
console.log("get_quote ETH-USD:", JSON.parse(text(q)));
const calls = await client.callTool({ name: "list_open_calls", arguments: {} });
console.log("list_open_calls:", text(calls));
const po = await client.callTool({ name: "place_order", arguments: { market: "BTC-USD", side: "long", sizeUsd: 100, leverage: 2 } });
console.log("place_order:", po.isError, text(po));
const bad = await client.callTool({ name: "place_order", arguments: { market: "DOGE-USD", side: "up", sizeUsd: -1, leverage: 2 } });
console.log("place_order (invalid):", bad.isError, text(bad).slice(0, 200));
const lim = await client.callTool({ name: "get_session_limits", arguments: {} });
console.log("get_session_limits:", text(lim).slice(0, 200));
await client.close();
