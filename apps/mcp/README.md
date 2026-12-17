# @squawk/mcp

Squawk MCP server (spec §9.4). Streamable HTTP transport, stateless, at `POST /mcp`. `GET /mcp` and `DELETE /mcp` answer 405 (no standalone SSE stream, no sessions).

**v1 auth status:** OAuth 2.1 is not implemented yet. Read tools are public (no auth). Write tools (`place_order`, `reduce_position`, `close_position`, `copy_call`, `fade_call`) validate input and then refuse with "Squawk contracts are not deployed yet; no order was placed." — they never return a transaction hash until contracts, OAuth and trade-only session keys exist. No withdraw/transfer/key/chat tools exist.

Read tools: `list_markets`, `get_market`, `get_quote` (perp: est. vAMM fill, premium, fee, liquidation price, profit cap via `@squawk/perps-math`), `list_open_calls` (from `API_URL/v1/calls`), `get_session_limits`, `get_account`, `get_positions`.

Rate limit: 60 requests/min per IP (`MCP_RATE_LIMIT_PER_MIN`).

Self-test against a running server: `MCP_URL=http://localhost:8080/mcp pnpm --filter @squawk/mcp test`.
