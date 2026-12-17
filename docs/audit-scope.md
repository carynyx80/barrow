# Audit scope (draft for the owner; spec §22 P8, V24)

Prepared 2026-12-17. Firm, budget and dates: **not chosen** (V24, owner). Bug-bounty platform: not chosen.

## Repository and build
- Path: `contracts/` · Solidity 0.8.26 · `via_ir = true` · optimizer 10,000 runs · `evm_version = cancun`
  (Robinhood Chain supports PUSH0 / TSTORE / MCOPY, verified V1; BLOBBASEFEE is not supported and is not used).
- No external Solidity dependencies besides `forge-std` (tests). Uniswap v4 types are a local ABI-compatible subset
  (`src/interfaces/IV4.sol`); compatibility is proven by fork tests against the real PoolManager.
- Build/test: `forge build && forge test`; fork: `FORK=1 forge test --match-path 'test/fork/*'` (archive RPC).

## In scope — stage 1 (spot + social) — audit first
| File | nSLOC | Notes |
|---|---|---|
| `src/core/SquawkRegistry.sol` | 218 | constant deny list, token/pool/market listing with code-hash and decimals checks |
| `src/core/SquawkAccount.sol` | 198 | EIP-1167 clone; typed API only; custody boundary (§4.3 A1–A3) |
| `src/core/SquawkAccountFactory.sol` | 37 | CREATE2 clones |
| `src/core/SquawkCalls.sol` | 181 | call posting, copy window, self-copy block, rate limit |
| `src/core/SquawkFeeRouter.sol` | 208 | bucket splits, escrow, caller payout delay / forfeit / void, conservation |
| `src/spot/SquawkRouter.sol` | 167 | `unlock` / `unlockCallback`, multi-hop, fees, oracle-deviation guard |
| `src/spot/SquawkHook.sol` | 134 | v4 hook (flags 0x20C4), transient attribution, afterSwapReturnDelta fee |
| `src/perps/SquawkOracle.sol` | 32 | used by stage 1 for the spot oracle guard |
| `src/gov/*` | 147 | governor-lite timelock, guardian (pause-only), `Governed` base |
| `src/lib/*`, `src/interfaces/*` | 234 | FullMath, SafeTransfer, Clones, v4 subset |
| `script/Deploy.s.sol` | — | deploy order, hook mining, governor handover, codehash pins |

## In scope — stage 2/3 (second engagement, before perps or agents ship)
`src/perps/SquawkPerps.sol` (407), `src/perps/VammMath.sol` (102), `src/perps/SquawkVault.sol` (141),
`src/perps/SequencerHeartbeat.sol` (38), `src/agents/SquawkSessionManager.sol` (255). Cross-language KATs
(`packages/perps-ref`, `packages/perps-math`) are reference material for the vAMM math.

Total in-tree nSLOC ≈ 2,500.

## Invariants the auditor should try to break
1. Only the account owner can move tokens out of a `SquawkAccount`; session manager / router / hook / guardian never can (A1–A3).
2. Router and hook hold zero balance between transactions; router output goes only to `msg.sender`.
3. Fee router: `balanceOf(token) ≥ liabilities[token]`; bucket splits sum exactly; caller payouts only after delay and
   only if not forfeited/voided.
4. Copy after `windowEnds` always reverts; self-copy (same account or same owner) always reverts.
5. Deny-listed tokens can never be listed or routed; listing requires matching `extcodehash` and decimals.
6. No function sets a price; every price is a feed read passing staleness/sign/round checks.
7. Guardian can pause / close-only / halt / void, never move funds or re-open.
8. Perps: profit capped at 9× margin and reserved at open; vault `reserve ≤ maxUtilisation × assets`; liquidation at
   index only; funding conservation.
9. Session keys: cannot exceed size / leverage / market / daily-loss / expiry scopes; revoke effective next block.

## Known issues / design choices to disclose up front
- Slither triage in `docs/static-analysis.md` (2 High false positives; CEI re-ordering suggested in
  `SquawkPerps.addMargin` and `SquawkVault.deposit`; missing events on several governor setters).
- Vault NAV = USDG balance (unrealised trader PnL not marked into NAV) — documented simplification.
- cbBTC collateral not implemented.
- Spot oracle guard compares input *net of* router/copy fees with output *net of* the hook fee — so the hook fee counts
  against the band but router/copy fees do not.
- Router rejects native ETH pools; deepest ETH/USDG liquidity on 4663 is native (V8).
- Feed max ages from 7-day sampling (V10); deviation thresholds unverified (V14 blocked here).
- Hook fee is taken in the unspecified currency (output for exact-in) — USDG only when USDG is the output.

## Out of scope
Uniswap v4 core/periphery (PoolManager and StateView bytecode match canonical source, V6), Chainlink feeds, token
contracts (USDG, cbBTC, WETH, stock tokens), off-chain services (`apps/*`, MCP, keeper) — separate web/API review.

## Deliverables requested
Report with severity, fix review, and a public report URL to set `brand.audit.reportUrl` (removes the "Unaudited" badge).
