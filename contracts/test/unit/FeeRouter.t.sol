// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkFeeRouter} from "../../src/core/SquawkFeeRouter.sol";

contract FeeRouterTest is Base {
    address notif = makeAddr("notifier");

    function setUp() public override {
        super.setUp();
        feeRouter.setNotifier(notif, true);
    }

    function _push(uint8 bucket, uint256 amt, bytes32 callId, bool fade) internal {
        usdg.mint(address(feeRouter), amt);
        vm.prank(notif);
        feeRouter.credit(bucket, address(usdg), amt, callId, fade);
    }

    function test_defaultSplitsSumTo10000() public view {
        for (uint8 b; b < 3; ++b) {
            uint16[7] memory s = feeRouter.splits(b);
            uint256 sum;
            for (uint256 i; i < 7; ++i) {
                sum += s[i];
            }
            assertEq(sum, 10_000);
        }
        uint16[7] memory perp = feeRouter.splits(0);
        assertEq(perp[2], 5500);
        uint16[7] memory cp = feeRouter.splits(2);
        assertEq(cp[0], 4500);
    }

    function test_onlyNotifier() public {
        vm.expectRevert(SquawkFeeRouter.NotNotifier.selector);
        feeRouter.credit(0, address(usdg), 1, bytes32(0), false);
    }

    function test_creditRequiresFunds() public {
        vm.prank(notif);
        vm.expectRevert(SquawkFeeRouter.Underfunded.selector);
        feeRouter.credit(0, address(usdg), 1e6, bytes32(0), false);
    }

    function testFuzz_conservation(uint256 a, uint256 b, uint256 c) public {
        a = bound(a, 0, 1e15);
        b = bound(b, 0, 1e15);
        c = bound(c, 0, 1e15);
        uint256 base = usdg.balanceOf(address(feeRouter));
        _push(0, a, bytes32(0), false);
        _push(1, b, bytes32(0), false);
        _push(2, c, bytes32(0), false);
        uint256 total = feeRouter.owed(address(vault), address(usdg)) + feeRouter.owed(insurance, address(usdg))
            + feeRouter.owed(treasury, address(usdg)) + feeRouter.escrow(4, address(usdg))
            + feeRouter.escrow(5, address(usdg));
        assertEq(total, a + b + c);
        assertEq(feeRouter.liabilities(address(usdg)), a + b + c + base);
        assertEq(usdg.balanceOf(address(feeRouter)), feeRouter.liabilities(address(usdg)));
    }

    function test_perpBucketExactSplit() public {
        _push(0, 1_000_001, bytes32(0), false);
        assertEq(feeRouter.owed(address(vault), address(usdg)), 550_000);
        assertEq(feeRouter.owed(insurance, address(usdg)), 100_000);
        assertEq(feeRouter.escrow(4, address(usdg)), 150_000); // buyback escrow ($SQUAWK unset)
        assertEq(feeRouter.escrow(5, address(usdg)), 100_000);
        assertEq(feeRouter.owed(treasury, address(usdg)), 100_001); // remainder dust → treasury
    }

    function test_escrowReleasedWhenSinkSet() public {
        _push(1, 1_000_000, bytes32(0), false);
        address bb = makeAddr("buyback");
        feeRouter.setBuyback(bb);
        feeRouter.releaseEscrow(4, address(usdg));
        feeRouter.claim(bb, address(usdg));
        assertEq(usdg.balanceOf(bb), 400_000);
    }

    function _call() internal returns (bytes32 callId) {
        vm.prank(alice);
        calls.createGang(keccak256("g"));
        vm.prank(alice);
        (, callId) = aliceAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), true, keccak256("g"));
    }

    function test_copyBucketCallerAndGang() public {
        bytes32 callId = _call();
        _push(2, 1_000_000, callId, false);
        (uint128 amt,) = feeRouter.pendingCaller(callId, address(usdg));
        assertEq(amt, 450_000);
        assertEq(feeRouter.owed(alice, address(usdg)), 100_000); // gang owner
        vm.expectRevert(SquawkFeeRouter.NotUnlocked.selector);
        feeRouter.releaseCaller(callId, address(usdg));
        _advance(601); // past callerMinHoldSec; caller still holding
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        uint256 before = usdg.balanceOf(address(aliceAcct));
        feeRouter.releaseCaller(callId, address(usdg));
        assertEq(usdg.balanceOf(address(aliceAcct)), before + 450_000); // paid to the caller's account
    }

    function test_callerForfeitsOnEarlyExit() public {
        bytes32 callId = _call();
        _push(2, 1_000_000, callId, false);
        _advance(100);
        vm.prank(alice);
        aliceAcct.perpClose(1);
        assertTrue(calls.callerExitedEarly(callId));
        vm.warp(vm.getBlockTimestamp() + 25 hours);
        uint256 t = feeRouter.owed(treasury, address(usdg));
        feeRouter.releaseCaller(callId, address(usdg));
        assertEq(feeRouter.owed(treasury, address(usdg)), t + 450_000);
    }

    function test_guardianVoidSendsToTreasury() public {
        bytes32 callId = _call();
        _push(2, 1_000_000, callId, false);
        vm.prank(guardian);
        feeRouter.voidCaller(callId);
        vm.warp(vm.getBlockTimestamp() + 25 hours);
        uint256 t = feeRouter.owed(treasury, address(usdg));
        feeRouter.releaseCaller(callId, address(usdg));
        assertEq(feeRouter.owed(treasury, address(usdg)), t + 450_000);
    }

    function test_fadePaysCallerToggle() public {
        bytes32 callId = _call();
        feeRouter.setFadePaysCaller(false);
        uint256 t = feeRouter.owed(treasury, address(usdg));
        _push(2, 1_000_000, callId, true);
        (uint128 amt,) = feeRouter.pendingCaller(callId, address(usdg));
        assertEq(amt, 0);
        assertEq(feeRouter.owed(treasury, address(usdg)), t + 450_000 + 150_000);
    }

    function test_splitsQueuedFrozenUntilNextEpoch() public {
        uint16[7] memory s = [uint16(0), 0, 6000, 1000, 1000, 1000, 1000];
        feeRouter.queueSplits(0, s);
        assertEq(feeRouter.splits(0)[2], 5500);
        vm.warp(feeRouter.pendingSplitsFrom());
        assertEq(feeRouter.splits(0)[2], 6000);
    }

    function test_badSplitsRejected() public {
        uint16[7] memory s = [uint16(0), 0, 6000, 1000, 1000, 1000, 999];
        vm.expectRevert(SquawkFeeRouter.BadSplits.selector);
        feeRouter.queueSplits(0, s);
    }
}
