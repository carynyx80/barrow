// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkPerps} from "../../src/perps/SquawkPerps.sol";
import {SquawkVault} from "../../src/perps/SquawkVault.sol";
import {VammMath} from "../../src/perps/VammMath.sol";
import {SquawkRegistry} from "../../src/core/SquawkRegistry.sol";

contract PerpsTest is Base {
    function test_openRecordsFillAndReserve() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        SquawkPerps.Position memory p = perps.position(id);
        assertEq(p.account, address(aliceAcct));
        assertGt(p.entry, 45_011.17e18); // long pays above index
        assertEq(p.reservedUsdg, p.marginUsdg * 9);
        assertEq(vault.totalReserved(), p.reservedUsdg);
        (int256 skew,,,,) = perps.marketState(BTC);
        assertEq(skew, int256(p.size));
    }

    function test_roundTripAtUnchangedIndexCostsOnlyFees() public {
        uint256 bal0 = usdg.balanceOf(address(aliceAcct));
        uint256 vault0 = usdg.balanceOf(address(vault));
        uint256 fr0 = usdg.balanceOf(address(feeRouter));
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        _advance(61);
        vm.prank(alice);
        SquawkPerps.CloseResult memory r = aliceAcct.perpClose(id);
        uint256 lost = bal0 - usdg.balanceOf(address(aliceAcct));
        uint256 fees = usdg.balanceOf(address(feeRouter)) - fr0;
        // trader loses fees plus at most 1 raw USDG of rounding dust (to the vault) and funding
        assertGe(lost, fees);
        assertLe(lost, fees + 1 + (r.fundingUsd > 0 ? uint256(r.fundingUsd) / 1e12 + 1 : 0));
        assertEq(usdg.balanceOf(address(vault)) + usdg.balanceOf(address(feeRouter)) + usdg.balanceOf(address(aliceAcct)),
            vault0 + fr0 + bal0);
        assertEq(vault.totalReserved(), 0);
    }

    /// Profit cap: a win beyond 9× margin pays exactly 9× margin (plus margin back, minus the close fee).
    function test_profitCapPaysExactly9xMargin() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 9_000e18);
        SquawkPerps.Position memory p = perps.position(id);
        _advance(120);
        _setBtc(BTC_ANSWER * 3); // +200 %: raw PnL ≈ 18× margin
        uint256 bal0 = usdg.balanceOf(address(aliceAcct));
        vm.prank(alice);
        SquawkPerps.CloseResult memory r = aliceAcct.perpClose(id);
        assertEq(r.pnlUsd, int256(p.marginUsdg * 9 * 1e12));
        uint256 gross = (p.marginUsdg * 1e12 + p.marginUsdg * 9 * 1e12 - uint256(r.fundingUsd)) / 1e12;
        assertEq(r.payoutUsdg, gross - r.feeUsdg);
        assertEq(usdg.balanceOf(address(aliceAcct)), bal0 + r.payoutUsdg);
    }

    function test_minHoldClampsProfit() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        _advance(30);
        _setBtc(BTC_ANSWER * 11 / 10);
        vm.prank(alice);
        SquawkPerps.CloseResult memory r = aliceAcct.perpClose(id);
        assertEq(r.pnlUsd, 0);
    }

    function test_minHoldKeepsLosses() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        _advance(30);
        _setBtc(BTC_ANSWER * 9 / 10);
        vm.prank(alice);
        SquawkPerps.CloseResult memory r = aliceAcct.perpClose(id);
        assertLt(r.pnlUsd, 0);
    }

    function test_leverageBound() public {
        vm.prank(alice);
        vm.expectRevert(SquawkPerps.Leverage.selector);
        aliceAcct.perpOpen(_op(BTC, true, 100e6, 1_000e18 + 1e18), false, bytes32(0));
    }

    function test_skewBoundRejectsButReducingPasses() public {
        // shallow depth so the bounds bind at small size: D = $1M ⇒ 300 bps premium at ≈ $14.8k notional
        SquawkRegistry.MarketParams memory mp = btcParams();
        mp.depthUsd = 1_000_000e18;
        registry.setMarketParams(BTC, mp);
        vm.prank(alice);
        vm.expectPartialRevert(SquawkPerps.BoundsRejected.selector);
        aliceAcct.perpOpen(_op(BTC, true, 3_000e6, 20_000e18), false, bytes32(0));
        // build short skew within bounds, then push beyond with another short → rejected
        _open(aliceAcct, alice, false, 2_000e6, 14_000e18);
        vm.prank(bob);
        vm.expectPartialRevert(SquawkPerps.BoundsRejected.selector);
        bobAcct.perpOpen(_op(BTC, false, 1_000e6, 5_000e18), false, bytes32(0));
        // a skew-reducing long always passes and gets the price improvement (fill below index)
        uint256 id = _open(bobAcct, bob, true, 1_000e6, 5_000e18);
        assertLt(perps.position(id).entry, 45_011.17e18);
    }

    function test_liquidationAtIndex() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 9_000e18);
        _advance(120);
        assertFalse(perps.isLiquidatable(id));
        vm.expectRevert(SquawkPerps.NotLiquidatable.selector);
        perps.liquidate(id);
        _setBtc(BTC_ANSWER * 910 / 1000); // −9 % at 9× → equity < 2.5 % maintenance
        assertTrue(perps.isLiquidatable(id));
        uint256 v0 = usdg.balanceOf(address(vault));
        vm.prank(keeper);
        uint256 fee = perps.liquidate(id);
        assertGt(fee, 0);
        assertEq(usdg.balanceOf(keeper), fee);
        assertGt(usdg.balanceOf(address(vault)), v0);
        assertEq(perps.position(id).size, 0);
        assertEq(vault.totalReserved(), 0);
        (int256 skew,,,,) = perps.marketState(BTC);
        assertEq(skew, 0);
    }

    function test_vammMoveCannotLiquidate() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 9_000e18);
        // others push the vAMM hard against alice (shorts); index unchanged
        _open(bobAcct, bob, false, 10_000e6, 90_000e18);
        assertFalse(perps.isLiquidatable(id));
    }

    function test_reduceHalf() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        SquawkPerps.Position memory p = perps.position(id);
        _advance(61);
        vm.prank(alice);
        aliceAcct.perpReduce(id, p.size / 2);
        SquawkPerps.Position memory q = perps.position(id);
        assertEq(q.size, p.size - p.size / 2);
        assertEq(q.marginUsdg, p.marginUsdg - p.marginUsdg * (p.size / 2) / p.size);
    }

    function test_onlyOwnerAccountCanClose() public {
        uint256 id = _open(aliceAcct, alice, true, 1_000e6, 5_000e18);
        vm.prank(bob);
        vm.expectRevert(SquawkPerps.NotPositionOwner.selector);
        bobAcct.perpClose(id);
        vm.expectRevert(SquawkPerps.NotPositionOwner.selector);
        perps.close(id);
    }

    function test_onlyAccountsCanOpen() public {
        vm.expectRevert(SquawkPerps.NotAccount.selector);
        perps.open(_op(BTC, true, 1_000e6, 5_000e18));
    }

    function test_fundingAccruesToHeavySide() public {
        uint256 id = _open(aliceAcct, alice, true, 2_000e6, 18_000e18);
        _advance(8 hours);
        perps.pokeFunding(BTC);
        (,,, int256 cum,) = perps.marketState(BTC);
        assertGt(cum, 0); // longs pay
        vm.prank(alice);
        SquawkPerps.CloseResult memory r = aliceAcct.perpClose(id);
        assertGt(r.fundingUsd, 0);
    }

    function test_utilisationCap() public {
        vault.setParams(500_000e6, 1000, 1 days); // 10 % util
        // reserve = 9 × margin; $400k × 10 % = $40k → margin ≈ $4.45k max
        vm.prank(alice);
        vm.expectRevert(SquawkVault.Utilisation.selector);
        aliceAcct.perpOpen(_op(BTC, true, 5_000e6, 40_000e18), false, bytes32(0));
    }

    function testFuzz_openCloseConservesUsdg(uint256 margin, uint256 lev, bool isLong, int256 moveBps) public {
        margin = bound(margin, 20e6, 5_000e6);
        lev = bound(lev, 1, 9);
        moveBps = bound(moveBps, -800, 800);
        uint256 total0 = usdg.balanceOf(address(vault)) + usdg.balanceOf(address(feeRouter))
            + usdg.balanceOf(address(aliceAcct)) + usdg.balanceOf(address(perps)) + usdg.balanceOf(keeper);
        uint256 id = _open(aliceAcct, alice, isLong, margin, margin * 1e12 * lev * 9 / 10);
        _advance(90);
        _setBtc(BTC_ANSWER * (10_000 + moveBps) / 10_000);
        if (perps.isLiquidatable(id)) {
            vm.prank(keeper);
            perps.liquidate(id);
        } else {
            vm.prank(alice);
            aliceAcct.perpClose(id);
        }
        uint256 total1 = usdg.balanceOf(address(vault)) + usdg.balanceOf(address(feeRouter))
            + usdg.balanceOf(address(aliceAcct)) + usdg.balanceOf(address(perps)) + usdg.balanceOf(keeper);
        assertEq(total1, total0);
        assertEq(usdg.balanceOf(address(perps)), 0); // perps holds nothing once flat
        assertGe(vault.freeAssets(), 0);
    }
}
