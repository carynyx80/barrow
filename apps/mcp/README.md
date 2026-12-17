# @squawk/mcp

Squawk MCP server (spec §9.4, off-chain engine). Streamable HTTP transport, stateless, at `POST /mcp`. `GET /mcp` and `DELETE /mcp` answer 405 (no standalone SSE stream, no sessions).

**Auth:** Squawk runs an off-chain custodial engine (USDG ledger on the Squawk api). Agents act through a **Squawk API key** the user creates in the app (Agents → API keys, `POST /v1/api-keys`). Send it on every MCP request as:

```
Authorization: Bearer sqk_...
```

This server reads the key from the request header, forwards it to the api (`API_URL`) for that one call, and never stores or logs it (the header is redacted in logs). The api enforces the key's scope server-side: `maxOrderUsd`, `maxLeverage`, `maxDailyLossUsd` (losses + fees today, UTC; closes always allowed), market allow-list, expiry ≤ 30 days, 60 requests/min and 30 orders/hour per key. Keys can place, reduce and close orders and read the account, positions and calls. **They can never withdraw, transfer, create or revoke keys, or post chat**, and no such tool exists here.

Read tools (no key): `list_markets`, `get_market`, `get_quote` (estimate from live Chainlink index + `@squawk/perps-math`), `list_open_calls`, `get_session_limits`.

Key tools:
- `get_account` → `GET /v1/account`
- `get_positions` → `GET /v1/positions?status=`
- `place_order { market, side, sizeUsd, leverage, limitPrice? }` → `POST /v1/orders` with `marginUsd = sizeUsd / leverage` (a `limitPrice` becomes `maxSlippageBps` against the live index)
- `close_position { positionId }` → `POST /v1/positions/:id/close`
- `reduce_position { positionId, sizeUsd }` → close with `fraction = sizeUsd / current notional`
- `copy_call` / `fade_call { callId, sizeUsd, leverage }` → `POST /v1/orders` with `callId` and `kind` (same side / opposite side of the call), inside the call's 3-minute window

Without a key, write tools refuse with a message explaining how to create one; nothing is placed. Errors from the api are returned with the code that blocked them (e.g. `key-daily-loss`, `house-reserves`, `window-closed`).

Rate limit: 60 requests/min per IP (`MCP_RATE_LIMIT_PER_MIN`).

Local (stdio) variant: `packages/mcp-local`, same tools; set `SQUAWK_API_KEY` in its environment to enable write tools.

Self-test against a running server: `MCP_URL=http://localhost:8080/mcp pnpm --filter @squawk/mcp test`.
