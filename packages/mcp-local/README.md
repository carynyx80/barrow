# @squawk/mcp-local

Barrow's MCP tools over stdio, on your machine.

```
npx @squawk/mcp-local          # once published
pnpm --filter @squawk/mcp-local start   # from this repo
```

Client config (Claude Desktop, Codex, any stdio MCP client):

```json
{ "mcpServers": { "squawk": { "command": "npx", "args": ["-y", "@squawk/mcp-local"] } } }
```

Env (optional): `BARROW_API_URL`, `RPC_URL_PRIMARY`, `RPC_URL_SECONDARY`.

Read tools (`list_markets`, `get_market`, `get_quote`, `list_open_calls`, `get_session_limits`, `get_account`, `get_positions`) read live data from Robinhood Chain.
Write tools validate their input and then refuse: Barrow contracts are not deployed yet and session-key signing is not in this build, so no order is ever placed and no transaction hash is ever invented.
No tool can withdraw, transfer, grant keys or post chat.
