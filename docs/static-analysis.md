# Static analysis (spec §12)

Date: 2026-12-17. Scope: `contracts/src/**` (tests, scripts and `lib/` filtered out).

## Slither 0.11.6 — run

```bash
python3 -m venv .venv && .venv/bin/pip install slither-analyzer     # 0.11.6 from PyPI
cd contracts
slither . --filter-paths 'lib/|test/|script/' --exclude-informational --exclude-optimization \
  --json slither.json
```
Result: 39 contracts, 76 detectors, **144 results** (High 2, Medium 41, Low 101; informational/optimisation excluded).
Raw text output: [`docs/evidence/slither-0.11.6.txt`](evidence/slither-0.11.6.txt).
Note: crytic-compile runs `forge clean` first, which wipes `contracts/out` — rebuild afterwards.

### High
| Detector | Location | Assessment |
|---|---|---|
| arbitrary-send-erc20 | `BarrowRouter.unlockCallback` → `safeTransferFrom(payer, poolManager, paidIn)` | **False positive, justified.** `unlockCallback` reverts unless `msg.sender == poolManager`, and the PoolManager only calls back the contract that called `unlock` (v4 `unlock` calls `IUnlockCallback(msg.sender)`). The router calls `unlock` only from `swap()` with `payer = msg.sender`. A third party calling `PoolManager.unlock` gets the callback on *its own* contract, never the router's. Covered by `Router.t.sol::test_unlockCallbackOnlyPoolManager`; the fork test confirms the real PoolManager calls back the unlocker. |
| uninitialized-state | `BarrowSessionManager._openPositions` | **False positive.** Written through a storage pointer (`uint256[] storage ids = _openPositions[sid]; ids.push(id)` in `_track`); Slither does not follow the alias. |

### Medium
| Detector | Count | Assessment |
|---|---|---|
| unused-return | 19 | Intentional: `(p, ) = oracle.price(...)` drops `updatedAt` (staleness is already enforced inside `price`); `registry.pools()` second field (`minLiquidity`) not needed in `beforeInitialize`; `poolManager.settle()` return equals the amount we just transferred; session manager ignores the call id / out it doesn't need. No action. |
| incorrect-equality | 11 | Strict `== 0` checks on supply/amount/timestamps (`SequencerHeartbeat.beat` first-beat, vault first deposit, `amount == 0` early returns, position-exists checks). None compares a manipulable balance for equality. No action. |
| reentrancy-no-eth | 5 | `BarrowSessionManager` writes `_track` after calling the user's own `BarrowAccount` (trusted factory clone, no callbacks to untrusted code); `BarrowPerps.liquidate/addMargin` and `BarrowVault.deposit` call USDG (`safeTransferFrom`) / the vault before updating state. USDG is a fixed, allow-listed token (no hooks/ERC-777); the vault is Barrow's own. **Accepted, flagged for the auditor**: re-ordering to strict checks-effects-interactions in `addMargin` and `vault.deposit` is cheap and should be done before caps rise. |
| uninitialized-local | 5 | Accumulators that rely on zero default (`distributed`, `sum`, `copyFee`, `copyFeeUsdg`, `paidIn`). Intentional. |
| divide-before-multiply | 1 | `VammMath.fundingRate`: `premium = (m−p)·WAD/p; rate = premium·k/WAD`. Precision loss ≤ 1 wei of a WAD-scaled premium; the exact rounding is locked by the cross-language KAT vectors (`test/kat/Kat.t.sol`), so changing it would break parity with `perps-ref`. Accepted. |

### Low (101)
calls-loop (18: registry/oracle reads inside bounded loops ≤ 3 hops / per-session open-position list), reentrancy-events (30) and
reentrancy-benign (7) (events after external calls to trusted Barrow contracts / tokens), timestamp (26: every window
deliberately uses `block.timestamp`, spec §2.1), missing-zero-check (14: governor-only setters; owner Safe + 48 h
timelock), events-maths (4) / events-access (2): parameter setters without events — **should add events** for
`setFees`, `setWiring`, `setGovernor` before audit (indexer visibility); tracked in `docs/audit-scope.md`.

## Aderyn — not run
`npm i @cyfrin/aderyn` did not produce a binary in this sandbox (the npm package downloads a release binary at install
time; that step did not complete), and a Rust toolchain build was not attempted. **Not run; to do before audit.**

## forge coverage — not run here
`forge coverage` with `via_ir = true` needs `--ir-minimum` and was not run in this pass. The §12 target (≥ 95 % lines on
`src/core|spot|perps|agents`) is **unmeasured**.
