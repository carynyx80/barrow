# Oracle failure matrix (spec §12)

Every row: the condition, what Barrow does (market state / which actions pass), the contract check that enforces it,
and the test that fails if it breaks. Unit tests use mock feeds (`contracts/test/unit/Oracle.t.sol`); fork tests use the
real 4663 feeds and stock tokens (`contracts/test/fork/Fork4663.t.sol`, run with `FORK=1`).

| # | Condition | Opens (new risk) | Closes / reduces | Liquidations | Spot oracle-guarded swap | Enforced in | Test(s) |
|---|---|---|---|---|---|---|---|
| O1 | Fresh feed (age ≤ maxAgeOpen) | allowed | allowed | allowed | allowed | `BarrowOracle.price` | `unit::test_freshFeedReadsScaled`; `fork::test_fork_oracleRealFeeds` (6 real feeds, answer × 1e10) |
| O2 | Stale for opens (maxAgeOpen < age ≤ maxAgeClose) | **revert `OracleStale`** | allowed | allowed (uses close age) | revert if age > token `maxAgeSec` | `price(feed, maxAgeOpenSec)` in `BarrowPerps.open`; close/liq use `maxAgeCloseSec` | `unit::test_row_stale_openRevertsCloseUsesCloseAge`; `fork::test_fork_oracleRealFeeds` (`age−1` reverts on real feeds) |
| O3 | Stale beyond close age | revert | **revert** (market effectively frozen until the feed updates) | revert | revert | same | `unit::test_row_staleBeyondCloseAge_closeReverts`; `unit::testFuzz_staleAlwaysReverts` |
| O4 | Answer = 0 | revert `OracleNonPositive` | revert | revert | revert | `answer <= 0` | `unit::test_row_zero`; `fork::test_fork_oracleGuardsOnRealFeedShape` (real BTC proxy, mocked return) |
| O5 | Answer < 0 | revert `OracleNonPositive` | revert | revert | revert | same | `unit::test_row_negative`; `fork::test_fork_oracleGuardsOnRealFeedShape` |
| O6 | `updatedAt` in the future | revert `OracleFutureUpdate` | revert | revert | revert | `upd > block.timestamp` | `unit::test_row_futureUpdatedAt`; `fork::test_fork_oracleGuardsOnRealFeedShape` |
| O7 | `updatedAt == 0` (never updated) | revert `OracleNeverUpdated` | revert | revert | revert | `upd == 0` | `fork::test_fork_oracleGuardsOnRealFeedShape` (real BTC proxy, mocked `updatedAt = 0`) |
| O8 | Incomplete round (`answeredInRound < roundId`) | revert `OracleIncompleteRound` | revert | revert | revert | `answeredInRound != 0 && < roundId` | `unit::test_row_incompleteRound`; `fork::test_fork_oracleGuardsOnRealFeedShape` |
| O9 | Stock `oraclePaused() == true` (corporate action) | **revert `StockOraclePaused`** | allowed (close-only) | allowed | n/a (spot uses the feed only) | `BarrowOracle.requireStockLive` in opens | `unit::test_row_stockOraclePaused_closeOnly`; `fork::test_fork_oracleGuardsOnRealFeedShape` (real TSLA, mocked pause) |
| O10 | Stock token lacks `oraclePaused()` / call reverts | treated as **paused** (fail closed) | allowed | allowed | n/a | `stockPaused` try/catch → true | `fork::test_fork_oracleRealFeeds` (`stockPaused(USDG) == true`) |
| O11 | USDG depeg > `usdgDepegBps` (50) | **revert `UsdgDepeg`** | allowed | allowed | n/a | `BarrowPerps._checkUsdgPeg` | `unit::test_row_usdgDepeg` (−60 bps reverts, −40 bps passes) |
| O12 | cbBTC depeg vs BTC/USD | n/a | n/a | n/a | n/a | **not built**: cbBTC collateral is not implemented (perps take USDG only) | none; a gap, required before cbBTC collateral ships |
| O13 | Sequencer gap > `gapSec` (180 s) then grace (`graceSec` 3600) | **revert `SequencerGrace`** during grace | allowed | **revert `SequencerGrace`** during grace | not gated | `SequencerHeartbeat` + `BarrowPerps` | `unit::test_row_heartbeatGapThenGrace` |
| O14 | Market HALTED (guardian) | revert | **revert `MarketHalted`** | revert | n/a | `BarrowRegistry.MarketState` | `unit::test_row_haltedMarket` |
| O15 | Market CLOSE_ONLY (guardian) | **revert `MarketNotOpen`** | allowed | allowed | n/a | same | `unit::test_row_haltedMarket`; guardian cannot re-open (governor only) |
| O16 | Spot swap price worse than feed ratio by > `maxOracleDevBps` | n/a | n/a | n/a | **revert `OracleDeviation`** | `BarrowRouter._oracleCheck` | `unit/Router.t.sol::test_oracleDeviationGuard`; `fork::test_fork_hookPoolOracleGuardRejects` (real PoolManager) |
| O17 | Feed decimals ≠ 8 at listing | listing reverts `FeedDecimalsNot8` | n/a | n/a | n/a | `BarrowRegistry.addToken/addMarket` | `fork::test_fork_deployWholeSystem` (all listed feeds read live as 8 dp) |
| O18 | No sequencer uptime feed on 4663 (V11) | n/a | n/a | n/a | n/a | design: O13 replaces it | V11 entry in `docs/verification-log.md` |

## Per-feed max ages (V10, 2026-12-17)
Observed maximum gap between rounds over 7 days (a lower bound on the heartbeat):
BTC 7.8 h · cbBTC 7.8 h · ETH 8.8 h · WBTC 11.9 h · USDG/USDC/USDT 24.0 h · stock/ETF feeds 48 to 57 h over the weekend
and **up to 15.6 h (SPY) / 18.3 h (AAPL) on weekday nights**.

Values in `contracts/script/Deploy.s.sol` after this review: WETH token 10 h, USDG token 26 h, BTC/ETH markets open 10 h /
close 12 h (perps off). Unit tests keep their own mock values (3 h / 6 h); they test the mechanism, not the numbers.
`packages/config/src/feeds.ts` still lists 3 h for BTC/ETH/WBTC opens and must be aligned by its owner.
