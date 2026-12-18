# Squawk contracts (Foundry)

Solidity 0.8.26 · optimizer 10,000 runs · `evm_version = cancun` · `via_ir = true` (stack depth in `SquawkPerps`).
Not used by the live off-chain engine; nothing here has been deployed.

## Layout

| Path | Contract | What it does |
|---|---|---|
| `src/core/SquawkRegistry.sol` | Registry | Constant deny list (6 addresses from `packages/config/src/denylist.ts`), `addToken` (decimals + `extcodehash` checks), `addPool` (allow-listed tokens, known hooks only, no native), `addMarket` (feed `decimals()==8`, bounded params). Guardian may pause / close-only / halt; only governor re-opens. |
| `src/core/SquawkAccount.sol` | Account | EIP-1167 clone, owner set once. Typed functions only, **no `execute`**. `withdraw` → owner only, to owner; `withdrawTo` owner-only direct call. `swap` via router with output hard-wired to the account. Perp open/reduce/close/addMargin, copy/fade (spot + perp), call posting. Exact-amount approvals reset to 0 after each call. |
| `src/core/SquawkAccountFactory.sol` | Factory | CREATE2 clones, `predict(owner, salt)`, `isAccount`. No power after creation. |
| `src/core/SquawkCalls.sol` | Calls | `post` only from factory accounts; `registerCopy` enforces window (`copyWindowSec` 180, bounds 60 to 600, not retroactive), `minCopyUsd` ($10, 1 to 100), self-copy block by account **and** owner match, `maxCallsPerHour` (12). Perps reports reduces → `callerExitedEarly` within `callerMinHoldSec` (600). On-chain Gang ownership for the Gang fee share. |
| `src/core/SquawkFeeRouter.sol` | Fee router | Buckets PERP/SPOT/COPY with §10.2 splits (sum 10,000, bounded, frozen until next epoch). Buyback/staker shares escrowed until sinks are set. Caller share held `callerPayoutDelay` (24 h), forfeited to treasury on early exit or guardian void. `balance == liabilities` per token. |
| `src/spot/SquawkRouter.sol` | Router | `PoolManager.unlock` + `unlockCallback`, exact-input, ≤ 3 hops, router fee (10 bps; 0 on Squawk-hook pools), copy fee on spot copies, deadline, allow-listed pools, usable tokens, oracle-deviation guard, `minOut`. Input settled from payer → PoolManager, output `take`n → payer. Holds nothing. |
| `src/spot/SquawkHook.sol` | Hook | Flags `BEFORE_INITIALIZE | BEFORE_SWAP | AFTER_SWAP | AFTER_SWAP_RETURNS_DELTA` (= `0x20C4`), validated against its own address. Registry-approved keys only; attribution via transient storage; fee via `afterSwapReturnDelta` taken to the fee router. |
| `src/perps/VammMath.sol` | Library | §7.2 exactly: `B0=D/P`, `k=D²/P`, `quote=k/(B−Δ)−k/B`, mark, skew + premium bounds (skew-reducing always passes), funding rate clamp, PnL at index, funding owed, maintenance, liquidation. Rounding documented per function (against the trader). |
| `src/perps/SquawkPerps.sol` | Perps | Isolated margin per position, entry = vAMM fill, equity/liquidation at index, profit cap = 9 × margin reserved in vault at open, `minHoldSec` (60) profit clamp, cumulative funding index, OI caps, USDG peg check, liquidation at index paying `min(liqFee, equity⁺)`. Payouts only to the position's account. |
| `src/perps/SquawkVault.sol` | Vault | sqLP shares over USDG, deposit cap, request → cooldown (24 h) → claim at claim-time NAV, limited to unreserved assets; `reserve ≤ maxUtilisation × assets`. |
| `src/perps/SquawkOracle.sol` | Oracle | `answer > 0`, `updatedAt != 0`, `updatedAt ≤ now`, `answeredInRound ≥ roundId`, per-feed `maxAgeOpen` / `maxAgeClose`, stock `oraclePaused()` (fails closed). No admin price. |
| `src/perps/SequencerHeartbeat.sol` | Heartbeat | Permissionless `beat()`; gap > `gapSec` (180) ⇒ resume; `graceSec` (3600) of no new risk / no liquidations; closes allowed. |
| `src/agents/SquawkSessionManager.sol` | Sessions | §9.3 `Session` struct; `grant/revoke/revokeAll` (nonce bump); typed `openPerp/reduce/close/copy/fade/swap/addMarginFromAccount` only; maxOrderUsd, leverage, market allow-list, scopes, expiry ≤ 30 d, orders/hour, slippage (vAMM premium / forced oracle guard), daily loss = realised + fees + unrealised. No function moves tokens anywhere. |
| `src/gov/SquawkGovernor.sol` | Governor-lite | Owner (Safe) + 48 h timelock (bounds 24 h to 14 d). Every governed contract checks its own parameter bounds. |
| `src/gov/Guardian.sol` | Guardian | Pause-only: halt / close-only markets, pause tokens, remove pools, pause hook fees, void flagged caller payouts. |
| `src/interfaces/IV4.sol` | v4 subset | **Minimal local, ABI-compatible Uniswap v4 types** (`PoolKey`, `Currency`, `BalanceDelta`, `SwapParams`, `IPoolManager` subset, hook flags) so the build is self-contained; no v4-core/periphery dependency. Compatibility must be proven by fork tests (below). |

## Build and test

```bash
# toolchain (once): foundry binaries from github.com/foundry-rs/foundry releases into ~/.foundry/bin
# solc 0.8.26: foundry.toml sets offline = true; if svm cannot download, place the static binary at
#   ~/.svm/0.8.26/solc-0.8.26  (github.com/ethereum/solidity/releases/download/v0.8.26/solc-static-linux)
cd contracts
git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std   # lib/ is gitignored
forge build
forge test
# regenerate cross-language KAT vectors (Python 3, integers only)
python3 ../packages/perps-ref/gen_kat.py
```

Tests (`test/`): 120 passing: unit, fuzz (512 runs) and invariant (128 × 64) suites.

- `unit/VammMath.t.sol`: vAMM properties + fuzz (round-trip dust, convexity, rounding symmetry, funding clamp).
- `kat/Kat.t.sol`: consumes `packages/perps-ref/kat/*.json` via `vm.parseJson`, matches Python to the wei: 20 vAMM fills (BTC P = 45,011.17, D = $40M, S ∈ {±0.0199·B0, ±$1M, 0}, Δ ∈ {+$10, +$1k, +$100k, −$100k}), 12 round trips, funding (3 interactions / 8 h), liquidation flip price per kind and side (exact wei), profit cap.
- `unit/Perps.t.sol`: profit cap pays exactly 9 × margin, minHold clamp, liquidation at index, vAMM moves cannot liquidate, skew/premium bounds, leverage, utilisation, funding, USDG conservation fuzz.
- `unit/Calls.t.sol`: copy after `windowEnds` always reverts (fuzz), self-copy (same account / same owner) reverts, min size, rate limit, caller-exited-early.
- `unit/Account.t.sol`: withdraw by non-owner reverts (fuzz), session manager cannot withdraw, no `execute`, CREATE2 prediction.
- `unit/FeeRouter.t.sol`: split conservation fuzz, exact bucket splits, escrow, caller delay / forfeit / void, epoch-frozen splits.
- `unit/Oracle.t.sol`: failure matrix: stale (open vs close age), zero, negative, future, incomplete round, paused stock oracle, USDG depeg, heartbeat gap + grace, halted / close-only.
- `unit/Router.t.sol`: router fee, hook fee on unspecified side, deadline, minOut, allow-lists, deny list, paused token, oracle guard, 2-hop, hook address flags.
- `unit/Session.t.sol`, `invariant/SessionInvariant.t.sol`: session limits; invariants: the session key never receives funds, owner wallet untouched, router/hook hold nothing, fee-router conservation, vault solvency.

Mocks (ERC20, Chainlink aggregator, stock token, flash-accounting PoolManager) live only in `test/mocks/`.

### Fork tests (Robinhood Chain 4663, pinned block 140,237,646)

```bash
FORK=1 forge test --match-path 'test/fork/*' -vv        # RPC_4663 / FORK_BLOCK override; default archive RPC
```
`test/fork/Fork4663.t.sol` (11 tests, `[SKIP]` without `FORK=1`): real feeds through `SquawkOracle`, real token
decimals / code hashes, the whole system deployed by `Deploy.deployWith`, hook mined (0x20C4) through the CREATE2
proxy, a Squawk-hook pool initialised + swapped on the real PoolManager, and real swaps through live V8 pools
(WETH/USDG 200/4, SPY/USDG 3000/60) from a `SquawkAccount`. The public RPC prunes state after ~10 to 15 min, so the default
fork RPC is an archive endpoint. Evidence: `docs/evidence/fork-tests.md`.

### Gas snapshot
`.gas-snapshot` (unit + fuzz, fixed seed): `forge snapshot --fuzz-seed 0x5157 --no-match-path 'test/{invariant,fork}/*'`;
CI runs the same with `--check --tolerance 10`.

## Deploy (not run)

`script/Deploy.s.sol` reads `DEPLOYER_PRIVATE_KEY` with `vm.envUint` (never printed), deploys everything, mines the hook
CREATE2 salt, wires it, registers USDG/WETH (and BTC/ETH markets only with `PERPS_ENABLED=true`), hands every contract to
the 48 h timelock, and writes `deployments/4663.json` **only when broadcasting** (dry runs and fork tests just log). It
refuses any chain other than 4663, a PoolManager whose code hash differs from the V6 record, and `PERPS_ENABLED=true`
without `docs/legal-signoff.md`. Dry run: `docs/evidence/deploy-simulation.md` (simulated addresses only).
**No broadcast has been done.**

### Hook address mining
v4 encodes hook permissions in the low 14 bits of the hook address. `SquawkHook` reverts in its constructor unless
`address & 0x3FFF == 0x20C4`. The deploy script brute-forces a salt for the deterministic CREATE2 deployer
`0x4e59…956C` ([VERIFY] that it exists on 4663) over the exact init code (constructor args included). Tests use
`deployCodeTo` at a flag-carrying address instead.

## Not done yet (honest list)

- **Static analysis and coverage.** Slither/Aderyn not run; `forge coverage` and gas snapshots not committed.
- **Fork tests** against 4663 (real USDG, PoolManager, feeds, a real v4 swap, hook mined + pool initialised) need an RPC
  and were not run; the local v4 interfaces are unproven against the live PoolManager until then (V8/V9).
- V-items still open: V9 (hook permissions on the live PoolManager), V10 (per-feed `maxAge` sampling; current values
  are placeholders from `feeds.ts`), V11 (no sequencer uptime feed), V12 (stock token `oraclePaused()` selector; the
  oracle fails closed if it is absent), V22 ($SQUAWK), V23 (legal), V26 (Safe signers).
- Simplifications vs spec: collateral is USDG only (cbBTC/USDC weights, depeg guard, cbBTC conversion not built);
  vault NAV = USDG balance (no unrealised-PnL / accrued-fee terms); borrow fee not charged; `SquawkInsurance`
  not built (bad debt is absorbed by the vault and emitted as `BadDebt`); EIP-712 session grants and Permit2 deposits
  not built; `SquawkTiers`/`SquawkStaking`/`BuybackBurner` not built (tier-0 caps hard-bounded in the session manager);
  spot caller-exit detection (sell within 600 s) not built (perps only); market-hours schedule enforced off-chain only;
  daily-loss KAT and collateral/fee KATs not generated; router supports exact-input only.
- Heartbeat: a reverted risk action also reverts its own `beat()`, so the keeper's standalone `beat()` is what records a
  resume; until then opens/liquidations after a gap simply revert (fail-closed).
- Closes are never bound-rejected (they always get a vAMM fill); a pathological skew can still hit `VammDepthExhausted`.
