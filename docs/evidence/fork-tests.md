# Evidence — fork tests against Robinhood Chain (4663)

- Date: 2026-12-17. Pinned block **140,237,646** (same block as the V8 pool inventory).
- RPC: `https://robinhood.drpc.org` (archive). The public RPC prunes state after ≈ 6–8k blocks, so a pinned fork against it
  stops working minutes after pinning (V1). Override with `RPC_4663` / `FORK_BLOCK`.
- File: `contracts/test/fork/Fork4663.t.sol`. Skipped (reported as `[SKIP]`) unless `FORK=1`.
- Command: `cd contracts && FORK=1 forge test --match-path 'test/fork/*' -vv`

```
Ran 11 tests for test/fork/Fork4663.t.sol:Fork4663Test
[PASS] test_fork_denyListOnRealImpostors() (gas: 47258738)
[PASS] test_fork_deployRefusesPerpsWithoutSignoff() (gas: 23936582)
[PASS] test_fork_deployWholeSystem() (gas: 47149907)
[PASS] test_fork_hookPoolInitialiseAndSwap() (gas: 49055444)
  Squawk hook pool: WETH out for 1,000 USDG: 0.706021291475362058
  Squawk hook pool: hook fee (WETH) to fee router: 0.002124437185984038
[PASS] test_fork_hookPoolOracleGuardRejects() (gas: 48744410)
[PASS] test_fork_oracleGuardsOnRealFeedShape() (gas: 337117)
[PASS] test_fork_oracleRealFeeds() (gas: 504804)
[PASS] test_fork_realTokenFacts() (gas: 37165)
[PASS] test_fork_swapExistingUsdgPool() (gas: 47747799)
  existing WETH/USDG pool: WETH out for 100 USDG: 0.070677064306020156
[PASS] test_fork_swapUsdgToStockToken() (gas: 48072456)
  SPY/USDG pool: SPY out for 200 USDG: 0.282867175106128691
  SPY/USDG pool: USDG back after round trip: 198.205867
[PASS] test_fork_timelockRoundTrip() (gas: 47158805)
Suite result: ok. 11 passed; 0 failed; 0 skipped; finished in 408.85ms (107.41ms CPU time)
Ran 1 test suite in 411.97ms (408.85ms CPU time): 11 tests passed, 0 failed, 0 skipped (11 total tests)
```

## What each test proves (on real 4663 state)

| Test | Proves |
|---|---|
| `realTokenFacts` | USDG 6 dp, cbBTC 8 dp, WETH 18 dp; USDG / cbBTC / TSLA code hashes equal the V2/V3/V12 records |
| `deployWholeSystem` | `script/Deploy.s.sol` `deployWith()` (the code `run()` executes after reading env; anvil key 0) deploys all 14 contracts; hook mined through the CREATE2 proxy with low bits `0x20C4`; every governed contract handed to the 48 h timelock; USDG/WETH registered against live code hashes + feed decimals; **no perps market** without the legal sign-off |
| `denyListOnRealImpostors` | the real impostor WBTC, empty cbBTC and GME look-alike are rejected with `Denied`; a wrong code hash for real cbBTC is rejected; the right one passes |
| `deployRefusesPerpsWithoutSignoff` | the script reverts `Deploy: docs/legal-signoff.md missing` when perps are enabled and the sign-off file is absent (skips itself once the owner adds the file) |
| `timelockRoundTrip` | queue → `NotReady` before 48 h → execute after 48 h on the deployed governor |
| `oracleRealFeeds` | BTC, CBBTC, ETH, USDG, TSLA, NVDA feeds through `SquawkOracle`: 8 dp, `price()` = answer × 1e10, passes at `maxAge = age+1`, reverts `OracleStale` at `age−1`; live stock tokens `oraclePaused() == false`; a token without `oraclePaused()` fails closed |
| `oracleGuardsOnRealFeedShape` | zero / negative / future `updatedAt` / `updatedAt == 0` / incomplete round on the real BTC proxy (mocked return) revert with the exact error; mocked `oraclePaused() = true` on real TSLA → `StockOraclePaused` |
| `hookPoolInitialiseAndSwap` | **V9 end-to-end on the real PoolManager**: `initialize` reverts before registry approval (beforeInitialize), succeeds after at the live ETH/USD price; full-range liquidity added; USDG→WETH from a `SquawkAccount` with a 1 % oracle band; output lands in the account; hook fee = 30 bps of gross output in the unspecified currency, credited to the fee router (`liabilities == balance`); `SwapAttributed` names the account; reverse swap WETH→USDG with 0 router fee; router and hook hold 0 of both tokens |
| `hookPoolOracleGuardRejects` | a 1 bps oracle band rejects with `OracleDeviation` on the real path |
| `swapExistingUsdgPool` | the V8 WETH/USDG pool (fee 200, tick spacing 4): the locally built `PoolKey` hashes to the on-chain PoolId `0x84bd…d0b6`; $100 USDG → 0.07068 WETH through `SquawkRouter`; router fee exactly 10 bps (0.1 USDG) to the fee router; router holds nothing |
| `swapUsdgToStockToken` | the V8 SPY/USDG pool (3000/60, PoolId `0xfe2a…26cd`): SPY registered by address + fingerprint code hash with its feed; 200 USDG → 0.28287 SPY → 198.21 USDG back; 1.5 % oracle band passes both ways |

## Limits (not proven here)
- The hook-pool test uses liquidity the test itself adds (≈ $3.75M/side, full range); it proves ABI and accounting
  compatibility with the real PoolManager, not market depth. Seeding a real Squawk pool is a treasury decision (§24).
- `_asTimelock()` pranks as the timelock for `addPool` / `addToken` instead of waiting 48 h, because a 48 h warp makes
  the real feeds stale. The timelock path itself is proven in `timelockRoundTrip`.
- No perps flow on the fork (perps stay off without `docs/legal-signoff.md`).
- Fork tests ran against an archive RPC snapshot; they are not a testnet or mainnet transaction.
