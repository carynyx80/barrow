// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkOracle} from "../../src/perps/SquawkOracle.sol";
import {SquawkPerps} from "../../src/perps/SquawkPerps.sol";
import {SquawkRegistry} from "../../src/core/SquawkRegistry.sol";
import {SequencerHeartbeat} from "../../src/perps/SequencerHeartbeat.sol";

/// @notice Oracle failure matrix (spec §12): stale, zero, negative, future updatedAt, incomplete round,
/// paused stock oracle, USDG depeg, heartbeat gap + grace → expected behaviour per row.
contract OracleMatrixTest is Base {
    function _openBtc() internal returns (uint256 id) {
        return _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
    }

    function test_freshFeedReadsScaled() public view {
        (uint256 p,) = oracle.price(address(btcFeed), 3 hours);
        assertEq(p, 45_011.17e18);
    }

    function test_row_stale_openRevertsCloseUsesCloseAge() public {
        uint256 id = _openBtc();
        uint256 t = vm.getBlockTimestamp();
        _advance(4 hours);
        btcFeed.set(BTC_ANSWER, t); // 4 h old: > maxAgeOpen (3 h), < maxAgeClose (6 h)
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleStale.selector, address(btcFeed), 4 hours, 3 hours));
        bobAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), false, bytes32(0));
        vm.prank(alice);
        aliceAcct.perpClose(id); // close still allowed
    }

    function test_row_staleBeyondCloseAge_closeReverts() public {
        uint256 id = _openBtc();
        uint256 t = vm.getBlockTimestamp();
        _advance(7 hours);
        btcFeed.set(BTC_ANSWER, t);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleStale.selector, address(btcFeed), 7 hours, 6 hours));
        aliceAcct.perpClose(id);
    }

    function test_row_zero() public {
        btcFeed.set(0, vm.getBlockTimestamp());
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleNonPositive.selector, address(btcFeed), int256(0)));
        oracle.price(address(btcFeed), 3 hours);
    }

    function test_row_negative() public {
        btcFeed.set(-1, vm.getBlockTimestamp());
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleNonPositive.selector, address(btcFeed), int256(-1)));
        oracle.price(address(btcFeed), 3 hours);
        vm.prank(alice);
        vm.expectRevert();
        aliceAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), false, bytes32(0));
    }

    function test_row_futureUpdatedAt() public {
        uint256 fut = vm.getBlockTimestamp() + 1;
        btcFeed.set(BTC_ANSWER, fut);
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleFutureUpdate.selector, address(btcFeed), fut));
        oracle.price(address(btcFeed), 3 hours);
    }

    function test_row_incompleteRound() public {
        btcFeed.setRounds(5, 4);
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleIncompleteRound.selector, address(btcFeed)));
        oracle.price(address(btcFeed), 3 hours);
    }

    function testFuzz_staleAlwaysReverts(uint256 age) public {
        age = bound(age, 3 hours + 1, 365 days);
        uint256 now_ = vm.getBlockTimestamp();
        vm.warp(now_ + age);
        btcFeed.set(BTC_ANSWER, now_);
        vm.expectRevert();
        oracle.price(address(btcFeed), 3 hours);
    }

    function test_row_stockOraclePaused_closeOnly() public {
        tsla.setOraclePaused(false);
        vm.prank(alice);
        (uint256 id,) = aliceAcct.perpOpen(_op(TSLA, true, 1_000e6, 2_000e18), false, bytes32(0));
        tsla.setOraclePaused(true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.StockOraclePaused.selector, address(tsla)));
        bobAcct.perpOpen(_op(TSLA, true, 1_000e6, 2_000e18), false, bytes32(0));
        vm.prank(alice);
        aliceAcct.perpClose(id);
    }

    function test_row_usdgDepeg() public {
        usdgFeed.set(0.994e8, vm.getBlockTimestamp()); // −60 bps
        vm.prank(alice);
        vm.expectRevert(SquawkPerps.UsdgDepeg.selector);
        aliceAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), false, bytes32(0));
        usdgFeed.set(0.996e8, vm.getBlockTimestamp()); // −40 bps: ok
        _openBtc();
    }

    function test_row_heartbeatGapThenGrace() public {
        uint256 id = _openBtc();
        uint256 t = vm.getBlockTimestamp() + 600; // sequencer down 10 min, no beats
        vm.warp(t);
        _refreshFeeds();
        vm.prank(bob);
        vm.expectRevert(SquawkPerps.SequencerGrace.selector);
        bobAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), false, bytes32(0));
        // the failed open rolled its own beat back; the keeper's standalone beat() records the resume
        vm.prank(keeper);
        heartbeat.beat();
        assertTrue(heartbeat.inGrace());
        // liquidations blocked during grace even if underwater
        _setBtc(30_000e8);
        vm.expectRevert(SquawkPerps.SequencerGrace.selector);
        perps.liquidate(id);
        // closes allowed
        vm.prank(alice);
        aliceAcct.perpClose(id);
        // after grace: risk allowed again
        _advance(3601);
        _open(bobAcct, bob, true, 1_000e6, 5_000e18);
    }

    function test_row_haltedMarket() public {
        uint256 id = _openBtc();
        vm.prank(guardian);
        registry.setMarketState(BTC, SquawkRegistry.MarketState.HALTED);
        vm.prank(alice);
        vm.expectRevert(SquawkPerps.MarketHalted.selector);
        aliceAcct.perpClose(id);
        vm.prank(guardian);
        vm.expectRevert(); // guardian cannot re-open
        registry.setMarketState(BTC, SquawkRegistry.MarketState.OPEN);
        registry.setMarketState(BTC, SquawkRegistry.MarketState.CLOSE_ONLY);
        vm.prank(bob);
        vm.expectRevert(SquawkPerps.MarketNotOpen.selector);
        bobAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), false, bytes32(0));
        vm.prank(alice);
        aliceAcct.perpClose(id);
    }

    function test_heartbeatParamsBounded() public {
        vm.expectRevert();
        heartbeat.setParams(10, 3600);
        heartbeat.setParams(180, 3600);
    }
}
