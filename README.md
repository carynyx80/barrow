# Barrow

**Hear the call. Make the trade.** A social trading floor on Robinhood Chain (chain 4663): Gangs where every trade becomes a live call you can Copy or Fade inside three minutes, perps priced off live Chainlink index feeds, voice orders, an AI consensus panel and agent keys that can trade but never withdraw.

Barrow is an independent project, not affiliated with Robinhood or any issuer. Not advice.

## Layout
```
contracts/            Foundry: registry, account + factory, calls, fee router, router, hook, oracle, perps vAMM, vault, session keys
packages/config       verified addresses (tokens, feeds, Uniswap v4), markets, deny list, params, brand
packages/perps-math   bigint vAMM / liquidation / profit-cap math (twin of the Solidity)
packages/perps-ref    integer Python reference + KAT vectors
packages/voice-grammar deterministic voice-order grammar
apps/api              Fastify REST /v1 + WebSocket realtime + oracle poller (Railway)
apps/web              Next.js app (Railway)
docs/                 api contract, verification notes, screenshots
```

## Status
- Live: web + api on Railway, live Chainlink index reads from Robinhood Chain, /proof live verification, Gangs with real-time chat (SIWE sign-in), voice grammar, AI panel (offline until provider keys are set).
- Trading: an off-chain ledger run by Barrow. Users deposit USDG on Robinhood Chain to the company wallet `0x54d6a3c2ced47946cd7659c9adc28e6239370d16` and it is credited to their balance. Trades, copies and fades settle on Barrow's books at Chainlink index prices. Small withdrawals are paid automatically from a payout wallet; larger ones are reviewed and paid from `/admin`.
- The Solidity contracts in `contracts/` are not deployed and the live product does not use them.

## Dev
```
pnpm install
pnpm --filter @squawk/api dev        # needs DATABASE_URL for gangs/chat
pnpm --filter @squawk/web dev
cd contracts && forge test
node scripts/check-banned.mjs
```
