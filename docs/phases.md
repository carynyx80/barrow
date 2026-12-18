# Build phases — honest status (spec §22), 2026-12-17

Legend: ✅ done with evidence · 🟡 partly done · ❌ not done. "Evidence" points at a file or a test; where there is none,
the item is not claimed. This page covers the whole repo; items owned by other workstreams (apps/*, packages/mcp*) are
reported from what is in the tree and its README, not re-tested here.

## P0 — repo, CI, verification scripts — 🟡
- ✅ Monorepo (pnpm workspaces), Foundry project.
- ✅ CI `.github/workflows/ci.yml`: install, typecheck, vitest (`pnpm -r test`), banned-words, no-mock/dummy grep on
  `apps/*/src`, forge build + non-fork tests + gas-snapshot check, gitleaks, mainnet legal-gate guard job. **Not yet run
  on GitHub** (no push from this workstream).
- ❌ Bundle check for `E2E_WALLET` code in the production bundle (§0.3) — not in CI yet.
- ✅ `scripts/verify/*` for V1, V2–V5, V6 (+ canonical bytecode diff), V8, V10/V11/V13, V12, V14 →
  `docs/verification-log.md` + `docs/verification.json`. 🟡 V14 not verified (directory host blocked here), V2/V3
  issuer docs not verified, testnet not probed.

## P1 — core contracts, KATs, fork tests — 🟡 (code + fork proven; nothing deployed)
- ✅ Registry + constant deny list, account + factory, router, hook, calls, fee router (`contracts/src`), 120 unit / fuzz /
  invariant tests + KATs green.
- ✅ Fork tests at block 140,237,646 (11/11 green): real feeds through `BarrowOracle`, real token facts, whole system
  deployed by `script/Deploy.s.sol`, **hook mined (0x20C4) and deployed through the CREATE2 proxy, pool initialised
  and swapped on the real PoolManager**, real swaps through V8 pools (WETH/USDG 200/4, SPY/USDG 3000/60) from a
  `BarrowAccount`. Evidence: `docs/evidence/fork-tests.md`.
- ✅ Deploy dry-run (simulation only): `docs/evidence/deploy-simulation.md`.
- ✅ Gas snapshot committed (`contracts/.gas-snapshot`, unit + fuzz with fixed seed; CI checks ±10 %).
- ❌ Testnet (46630) deployment and testnet swap — not done (testnet RPC unreachable from this sandbox).

## P2 — web shell, api, indexer, realtime — 🟡 (other workstream)
- Per the root README: web + api run on Railway; live feed reads, /proof, Gangs chat with SIWE. Pages exist for
  /spot, /gangs, /portfolio, /proof and others (`apps/web/src/app`).
- ❌ Trades cannot execute: Barrow contracts are not deployed (the UI says so).
- ❌ **Stage 1 DoD not met**: needs a testnet swap from a BarrowAccount, copy within/after window on testnet,
  Lighthouse scores, the no-fabrication manual review list.

## P3 — perps contracts — 🟡
- ✅ Oracle + `SequencerHeartbeat`, perps vAMM (`VammMath`, `BarrowPerps`), vault, profit-cap reserve, KATs vs Python,
  oracle failure matrix (`docs/oracle-matrix.md`), invariant suite (vault solvency, conservation).
- ❌ cbBTC collateral (haircut + depeg guard, matrix row O12) not built — USDG only.
- ❌ Insurance fund contract beyond the fee-router bucket; V25 stress backtest; vault solvency at 10M runs (CI runs
  128 × 64).

## P4 — keeper, /trade, /vault, streams, leaderboard — ❌ / 🟡
- Pages exist in `apps/web`; keeper service not found in this tree; streams not built (legal-gated);
  **Stage 2 DoD not met** (no legal sign-off, no streams, no liquidation e2e).

## P5 — voice + consensus panel — 🟡 (other workstream)
- `packages/voice-grammar` with tests; AI panel in `apps/api/src/ai.ts` (offline until provider keys are set, per README).
  STT provider (V17) not verified.

## P6 — sessions, MCP, /agents — 🟡
- ✅ `BarrowSessionManager` + invariant "session key never receives funds".
- 🟡 MCP packages exist (`packages/mcp-local`, `packages/mcp-tools`) — other workstream.
- ❌ KMS-held hosted key (V19), real-client MCP connection record — **Stage 3 DoD not met**.

## P7 — $BARROW side — ❌
Blocked on V22 (token address, decimals, burn, pool) — owner decision.

## P8 — hardening — 🟡
- ✅ Slither 0.11.6 run, findings triaged (`docs/static-analysis.md`); no true-positive High.
- ✅ Threat model review 1 (`docs/threat-model.md`); audit scope draft (`docs/audit-scope.md`).
- ❌ Aderyn not run; `forge coverage` not measured; 7-day testnet soak not done; audit not engaged (V24).

## Gates that stay closed
- Mainnet deploy: needs audit, V14 re-run from an unrestricted network, V26 signers, and for perps / copy fees /
  streams `docs/legal-signoff.md` written by the owner. CI enforces the last one.
