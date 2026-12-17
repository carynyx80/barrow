# Squawk

**Hear the call. Make the trade.** A self-custodial social trading floor on Robinhood Chain (chain 4663): Gangs where every trade becomes a live call you can Copy or Fade inside three minutes, perps priced off live Chainlink index feeds, voice orders, an AI consensus panel and agent session keys that can trade but never withdraw.

Squawk is an independent project, not affiliated with Robinhood or any issuer. Unaudited. Not advice.

## Layout
```
contracts/            Foundry — registry, account + factory, calls, fee router, router, hook, oracle, perps vAMM, vault, session keys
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
- Not deployed: Squawk contracts. Every trade/copy/fade button says so. Mainnet deploy needs an audit, the V-checks in the spec, and `docs/legal-signoff.md`.

## Dev
```
pnpm install
pnpm --filter @squawk/api dev        # needs DATABASE_URL for gangs/chat
pnpm --filter @squawk/web dev
cd contracts && forge test
node scripts/check-banned.mjs
```
