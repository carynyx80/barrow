# Squawk off-chain engine — API contract (v2)

Squawk now runs **off-chain and custodial**: users deposit USDG on Robinhood Chain to the company wallet; balances, positions, calls, copies/fades, fees and payouts live in Postgres; prices are live Chainlink index reads. Company wallet: `0x54d6a3c2ced47946cd7659c9adc28e6239370d16` (env `COMPANY_WALLET`, also in `@squawk/config` as `companyWallet`). All money values are **strings of USDG with 6 decimals stored as integer micro-USDG (numeric) in DB**; API returns decimal strings like "12.345678". Prices are decimal strings.

Everything in docs/api-contract.md still applies (markets, proof, auth, gangs, ws, ai, voice) except where replaced below. All write endpoints require the SIWE session cookie (`credentials: "include"`) unless an API key is used (`Authorization: Bearer sqk_...`, trade-only scope).

## Account
`GET /v1/account` → `{ address, handle, balance, held, equity, unrealizedPnl, deposits: Deposit[], withdrawals: Withdrawal[] }`
- `balance` = free USDG; `held` = margin in open positions + pending withdrawals.
`Deposit = { id, txHash, amount, status: "pending"|"credited", confirmations, createdAt }`
`Withdrawal = { id, amount, to, status: "queued"|"paid"|"rejected", txHash|null, createdAt, paidAt|null }`

## Deposits (chain watcher in api)
`GET /v1/deposit-info` → `{ companyWallet, token: { symbol:"USDG", address, decimals:6 }, chainId: 4663, minDeposit:"1", confirmations: number, note }`
- The api polls USDG `Transfer(from, to=companyWallet)` logs; credits `from`'s account (created if needed) after N confirmations (env `DEPOSIT_CONFIRMATIONS`, default 20). Idempotent by (txHash, logIndex). Deny-listed / non-USDG tokens never credited.
`POST /v1/deposits/notify` body `{ txHash }` (auth) → hint to scan that tx immediately; returns the Deposit.

## Withdrawals (no server key)
`POST /v1/withdrawals` body `{ amount }` (auth) → Withdrawal (queued). Pays to the signed-in address only. Amount moves from balance to held. Min 1 USDG.
`DELETE /v1/withdrawals/:id` (auth, only while queued) → cancel, funds return.
Admin (SIWE address == COMPANY_WALLET):
`GET /v1/admin/withdrawals?status=queued` → `{ withdrawals: (Withdrawal & { owner })[] }`
`POST /v1/admin/withdrawals/:id/paid` body `{ txHash }` → server verifies on-chain a USDG Transfer from companyWallet to the withdrawal's `to` of exactly `amount` in that tx (not used before) → status paid.
`POST /v1/admin/withdrawals/:id/reject` body `{ reason }` → funds returned.
`GET /v1/admin/overview` → `{ reserves, liabilities, freeReserves, reservedProfit, openInterest:{marketId,long,short}[], fees:{bucket,amount}[], users:number }`

## Reserves (public)
`GET /v1/reserves` → `{ companyWallet, reservesUsdg (live balanceOf), liabilities (Σ balances + held + Σ unrealized positive PnL capped), freeReserves, reservedProfit, block, checkedAt }`

## Perps (off-chain engine, math = @squawk/perps-math, spec §7.2)
Markets with launch "stage2" or "after-checks" whose state is OPEN can open; CLOSE_ONLY markets can only close; GATED never.
`POST /v1/orders` body `{ marketId, side:"long"|"short", marginUsd, leverage, maxSlippageBps?, callId?, kind?:"copy"|"fade", postToGangId? }` → `{ position, fill, fee, call? }`
 - Checks: balance ≥ margin; leverage ≤ base max for kind (CRYPTO 10, EQUITY/ETF 3); skew/premium bounds; reserved profit (9× margin after fee) must fit in freeReserves × 0.8; per-market OI caps vs reserves; feed fresh for open.
 - Fee: open fee bps (crypto 6, equity 10) + copy/fade fee 10 bps when callId present; fees split per §10.2 COPY bucket: caller 45% credited to caller's balance, gang owner 10%, rest house.
 - `postToGangId` → creates a Call (3:00 window) and broadcasts `{t:"call", call}` on WS to that gang and to `floor`.
`POST /v1/positions/:id/close` body `{ fraction?: number (0<f≤1, default 1) }` → `{ position, pnl, fee }` — PnL at index P (never mark); `minHoldSec` 60 clamp: closes within 60 s keep losses only; profit capped at reservedProfit.
`POST /v1/positions/:id/margin` body `{ amount }` → add margin.
`GET /v1/positions?status=open|closed` → `{ positions: Position[] }`
`Position = { id, marketId, side, size, entry, margin, leverage, notional, liqPrice, pnl (at index now), fundingOwed, openedAt, closedAt|null, status: "open"|"closed"|"liquidated", callId|null, kind: "own"|"copy"|"fade", realizedPnl|null }`
- Engine loop (in api): every 15 s funding accrual (premium-based) and liquidation scan at index; liquidations close at index, fee 50 bps to house; events on WS `{t:"position", position}` to the owner.

## Spot (synthetic, off-chain)
Spot is a 1× long with no liquidation on any market with a feed: `POST /v1/orders` with `{ ..., leverage: 1, spot: true }`. UI labels it "Synthetic — settles in USDG, you don't own the token".

## Calls / Copy / Fade (off-chain, server-enforced)
`GET /v1/calls?gangId=&status=open|all` → `{ calls: Call[] }`; `GET /v1/calls/:id` → `{ call, copies: {owner, handle, kind, sizeUsd, fill, createdAt}[] }`
`Call = { id, gangId, caller:{address,handle}, marketId, side, leverage, sizeBucket, callerFill, indexAtPost, indexNow, postedAt, windowEnds, copies, fades, callerExitedEarly, status:"open"|"closed" }`
Copy = POST /v1/orders with `callId` + `kind:"copy"` (same side) / `"fade"` (opposite). Server enforces: now ≤ windowEnds; copier ≠ caller; sizeUsd(notional) ≥ $10; max 12 calls/hour per caller; caller closing within 600 s → `callerExitedEarly` true and caller payouts for that call forfeited (escrowed 24h then released if not flagged).

## Leaderboard
`GET /v1/leaderboard?window=7d|30d` → `{ rows: { rank, address, handle, calls, copiedVolume, hitRate1h, copierMedianPnlPct, earnings }[], formula }` computed from DB only.

## Agent API keys (replaces on-chain session keys)
`POST /v1/api-keys` body `{ label, maxOrderUsd, maxLeverage, maxDailyLossUsd, markets?: string[], expiresInDays ≤ 30 }` → `{ key (shown once), id, ... }`; `GET /v1/api-keys`; `DELETE /v1/api-keys/:id`. Keys can call POST /v1/orders, close, GET account/positions/calls only. **Never withdrawals, api-keys or chat.**

## WS additions
Server → `{t:"call", call}`, `{t:"call-update", call}`, `{t:"position", position}` (owner only), `{t:"balance", balance, held}` (owner only), `{t:"deposit", deposit}` (owner only).

## Implementation notes and changes (api v2.1 — read these; they refine the sections above)
1. **Close price:** `POST /v1/positions/:id/close` settles at the **vAMM exit fill** (re-pegged to the index, so a round trip at an unchanged index costs only fees). Unrealised `pnl`, equity and liquidations use the index. Close response = `{ position, pnl, fee, funding, payout, exitPrice }`.
2. **Order response:** `{ position, fill: { price, index, markAfter, premiumBpsAfter }, fee: { open, copy, total }, call? }`. Fees are taken out of `marginUsd` (position margin = marginUsd − fees). Min margin 1 USDG. `maxSlippageBps` default 100 (|fill − index|). `spot: true` requires `side:"long"`, `leverage:1`, no callId/postToGangId.
3. **Position** adds `spot, owner, reservedProfit, closePrice, viaApiKey`. Closed positions keep `size`/`margin` as they were at the final close; partial closes reduce them. `GET /v1/positions?status=open|closed|all`.
4. **Copy fee split:** caller 45 % goes to a 24 h **escrow**, then is released to the caller's balance (or forfeited to the house if `callerExitedEarly`); gang owner 10 % (house if the gang has no owner, e.g. The Floor); rest house.
5. **OI caps:** per market per side ≤ 25 % (crypto) / 8 % (equity, ETF) / 5 % (SILVER, OIL) of `freeReserves`; per account per market ≤ 2 % of `freeReserves`. Reserved profit (9 × margin after fees) must fit in 80 % of `freeReserves`; otherwise `400 house-reserves` "House reserves too low…".
6. **Funding:** rate/hour = premium ÷ 8, capped ±10 bps/h, accrued every 15 s into a per-market index, settled at close; liquidation equity includes it.
7. **Withdrawals:** owner cancel sets status `"rejected"` with `reason: "Cancelled by owner"` (no new status). Withdrawal may carry `reason`. Admin paid-verify errors: `400 not-verified` (with reason), `409 tx-used`, `409 not-queued`.
8. **Deposits:** status may also be `"orphaned"` (log no longer in its receipt at credit time; never credited). The watcher scans only confirmed blocks; `/v1/deposits/notify` records pending ones immediately and they are re-verified before crediting. `GET /v1/deposit-info` adds `watcher: { lastScanAt, cursor, ok }`.
9. **Calls:** `Call` adds `sizeUsd` (exact notional). `GET /v1/calls` without `gangId` lists calls from PUBLIC gangs only; `status=all` includes closed windows; response adds `rules`. `GET /v1/gangs/:id` now returns the gang's last 20 calls. WS: send `{ t:"join", gangId:"floor" }` to receive `call`/`call-update` from all PUBLIC gangs.
10. **Admin overview** adds `reservesSource`, `houseFlows` (house ledger by kind), `reconciliation { ok, ledgerTotal, mismatches }`; `fees` buckets are `PERP (open, close, liquidation)`, `COPY`, `CALLER_ESCROWED`, `CALLER_RELEASED`, `CALLER_FORFEITED`.
11. **Reserves** adds `source: "override (non-production)"` when `HOUSE_RESERVES_OVERRIDE_USDG` is used (ignored when `NODE_ENV=production`).
12. **API keys:** `maxLeverage` ≤ 10; at most 10 active keys; 60 requests/min and 30 orders/hour per key; `POST /v1/positions/:id/margin`, deposits notify, withdrawals and api-keys routes reject keys with `403 key-scope`. Errors: `key-scope`, `key-daily-loss`, `bad-key`, `key-revoked`, `key-expired`.
13. **Leaderboard row:** `{ rank, address, handle, calls, copiedVolume, hitRate1h (0–1 or null), copierMedianPnlPct (or null), earnings }`, ranked by copied volume.
14. `GET /healthz` adds `mode: "offchain-custodial"` and `deposits { lastScanAt, cursor, error }`. `GET /v1/vault` → `{ contractsDeployed:false, mode:"offchain", reserves:"/v1/reserves" }`. CORS allows `DELETE` and the `authorization` header.
