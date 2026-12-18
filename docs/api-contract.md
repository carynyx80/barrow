# Barrow API contract (apps/api ⇄ apps/web)

Base: `${NEXT_PUBLIC_API_URL}/v1` (JSON). WebSocket: `${NEXT_PUBLIC_WS_URL}` = api origin with `wss://…/ws`.
All numbers that are money/prices are **strings** (decimal, already scaled for display) plus raw where noted. Never invent data: empty arrays when nothing exists.

## Health
`GET /healthz` → `{ ok: true, db: boolean, rpc: boolean, block: number|null }`

## Markets (live Chainlink reads on Robinhood Chain, cached 15 s)
`GET /v1/markets` → `{ asOfBlock: number|null, markets: Market[] }`
```
Market = { id, label, base, kind: "CRYPTO"|"EQUITY"|"ETF", launch: "stage2"|"after-checks"|"gated",
  feed: { id, description, address } | null,
  index: string|null,          // e.g. "45011.17" (feed answer / 1e8), null if feed missing or read failed
  updatedAt: number|null,      // unix seconds of latest round
  ageSec: number|null,
  state: "OPEN"|"CLOSE_ONLY"|"HALTED"|"GATED",  // derived: GATED if no feed; CLOSE_ONLY if age > maxAgeOpenSec or (EQUITY/ETF and stock oraclePaused()==true); else OPEN
  stateReason: string|null,
  change24h: string|null,      // percent, from stored oracle_rounds if ≥24h history exists, else null
  note?: string }
```
`GET /v1/markets/:id` → `Market`
`GET /v1/markets/:id/candles?tf=5m|1h` → `{ candles: {t:number,o:string,h:string,l:string,c:string}[] }` built ONLY from oracle rounds the api has stored (poller every 60 s writes new rounds to `oracle_rounds`). May be short or empty early; that's honest.

## Proof (live on-chain verification)
`GET /v1/proof` → `{ checkedAt: number, block: number|null, chainId: number|null,
  tokens: { symbol, address, expectedDecimals, decimals:number|null, totalSupply:string|null, codeSize:number|null, ok:boolean, vId, enabled }[],
  feeds: { id, address, description:string|null, decimals:number|null, answer:string|null, updatedAt:number|null, ok:boolean }[],
  uniswap: { name, address, codeSize:number|null, ok:boolean }[],
  denylist: { address, what, why, codeSize:number|null }[],
  contracts: { name, address|null, status: "not-deployed" }[] }`  (cached 5 min)

## Spot
`GET /v1/spot/tokens` → `{ tokens: TokenEntry[] }` (from config; enabled only)

## Auth (SIWE, EIP-4361)
`GET /v1/auth/nonce` → `{ nonce }`
`POST /v1/auth/verify` body `{ message, signature }` → sets httpOnly cookie `sq_session` (SameSite=None; Secure, since web and api are different origins) and returns `{ address, handle }`
`GET /v1/auth/me` → `{ address, handle } | 401`
`POST /v1/auth/logout`
`POST /v1/me/handle` body `{ handle }` (3 to 20 chars a-z0-9_) → `{ handle }`
Requests from web use `credentials: "include"`. CORS origin = `WEB_ORIGIN` env.

## Gangs (rooms): Postgres
`GET /v1/gangs` → `{ gangs: { id, name, slug, owner, visibility, memberCount, messageCount, createdAt, lastMessageAt }[] }`
`POST /v1/gangs` (auth) body `{ name, visibility: "PUBLIC" }` → gang
`GET /v1/gangs/:id` → `{ gang, members: {address, handle, role}[], messages: Message[] (last 100), calls: [] }`
`POST /v1/gangs/:id/join` (auth)
`Message = { id, gangId, author: { address, handle }, body, createdAt, kind: "chat"|"system" }`
Moderation: server-side filter rejects scam patterns (seed phrase, "send me", "dm for", non-allow-listed links rendered as text). Rate 1 msg/s burst 5.

## Calls / leaderboard / vault (contracts not deployed yet)
`GET /v1/calls?gangId=` → `{ calls: [], contractsDeployed: false }`
`GET /v1/leaderboard?window=7d` → `{ rows: [], contractsDeployed: false, formula: string }`
`GET /v1/vault` → `{ contractsDeployed: false }`

## AI panel
`POST /v1/ai/panel` body `{ marketId, side:"long"|"short", leverage:number, sizeUsd:number }` →
`{ status: "offline" }` when no `AI_PROVIDERS`/keys configured, else `{ status:"ok", inputs:{index,ageSec,...}, answers: { provider, model, stance, confidence, thesis[], risks[], invalidation }[] }`

## Voice
`POST /v1/voice/parse` body `{ transcript }` → `{ ok:true, ticket } | { ok:false, reason:"clarify"|"no-match", transcript }` (deterministic grammar from `@squawk/voice-grammar`)

## WebSocket `/ws`
Client → `{ t:"join", gangId }`, `{ t:"leave", gangId }`, `{ t:"msg", gangId, body }` (requires session cookie), `{ t:"ping" }`
Server → `{ t:"hello", address|null }`, `{ t:"msg", message: Message }`, `{ t:"presence", gangId, count }`, `{ t:"prices", markets: {id,index,updatedAt,state}[] }` (broadcast every 15 s to all), `{ t:"error", code, message }`
