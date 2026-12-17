// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkAccount} from "../../src/core/SquawkAccount.sol";
import {SquawkCalls} from "../../src/core/SquawkCalls.sol";

contract CallsTest is Base {
    bytes32 constant GANG = keccak256("gang-1");

    function _post() internal returns (uint256 id, bytes32 callId) {
        vm.prank(alice);
        (id, callId) = aliceAcct.perpOpen(_op(BTC, true, 1_000e6, 5_000e18), true, GANG);
    }

    function test_postOnlyFromAccounts() public {
        SquawkCalls.PostParams memory p;
        vm.expectRevert(SquawkCalls.NotAccount.selector);
        calls.post(p);
    }

    function test_postRecordsCall() public {
        (uint256 id, bytes32 callId) = _post();
        SquawkCalls.Call memory c = calls.getCall(callId);
        assertEq(c.callerAccount, address(aliceAcct));
        assertEq(c.market, BTC);
        assertEq(c.side, 0);
        assertEq(c.windowEnds, block.timestamp + 180);
        assertEq(calls.callOfPosition(id), callId);
        assertEq(callId, keccak256(abi.encode(block.chainid, address(aliceAcct), uint256(0))));
    }

    function test_copyWithinWindow() public {
        (, bytes32 callId) = _post();
        _advance(179);
        vm.prank(bob);
        uint256 pid = bobAcct.copyPerp(callId, false, 1_000e18, 200e6, 0);
        assertTrue(perps.position(pid).isLong);
        assertEq(calls.getCall(callId).copies, 1);
        vm.prank(bob);
        uint256 fid = bobAcct.copyPerp(callId, true, 1_000e18, 200e6, 0);
        assertFalse(perps.position(fid).isLong);
        assertEq(calls.getCall(callId).fades, 1);
    }

    function testFuzz_copyAfterWindowReverts(uint256 dt) public {
        (, bytes32 callId) = _post();
        dt = bound(dt, 181, 3 days);
        vm.warp(vm.getBlockTimestamp() + dt);
        vm.prank(bob);
        vm.expectRevert(SquawkCalls.WindowClosed.selector);
        bobAcct.copyPerp(callId, false, 1_000e18, 200e6, 0);
    }

    function test_selfCopyRevertsSameAccount() public {
        (, bytes32 callId) = _post();
        vm.prank(alice);
        vm.expectRevert(SquawkCalls.SelfCopy.selector);
        aliceAcct.copyPerp(callId, false, 1_000e18, 200e6, 0);
    }

    function test_selfCopyRevertsSameOwnerOtherAccount() public {
        (, bytes32 callId) = _post();
        SquawkAccount alt = SquawkAccount(factory.create(alice, 1));
        usdg.mint(address(alt), 1_000e6);
        vm.prank(alice);
        vm.expectRevert(SquawkCalls.SelfCopy.selector);
        alt.copyPerp(callId, true, 1_000e18, 200e6, 0);
    }

    function test_minCopyUsd() public {
        (, bytes32 callId) = _post();
        vm.prank(bob);
        vm.expectRevert(SquawkCalls.BelowMinCopy.selector);
        bobAcct.copyPerp(callId, false, 9.99e18, 200e6, 0);
    }

    function test_maxCallsPerHour() public {
        for (uint256 i; i < 12; ++i) {
            vm.prank(alice);
            aliceAcct.perpOpen(_op(BTC, i % 2 == 0, 100e6, 500e18), true, GANG);
        }
        vm.prank(alice);
        vm.expectRevert(SquawkCalls.RateLimited.selector);
        aliceAcct.perpOpen(_op(BTC, true, 100e6, 500e18), true, GANG);
    }

    function test_callerExitedEarlyFlag() public {
        (uint256 id, bytes32 callId) = _post();
        _advance(120);
        vm.prank(alice);
        aliceAcct.perpClose(id);
        assertTrue(calls.callerExitedEarly(callId));
    }

    function test_callerHoldingPastMinHoldNotFlagged() public {
        (uint256 id, bytes32 callId) = _post();
        _advance(601);
        vm.prank(alice);
        aliceAcct.perpClose(id);
        assertFalse(calls.callerExitedEarly(callId));
    }

    function test_paramsBounded() public {
        vm.expectRevert();
        calls.setParams(59, 10, 12, 600);
        vm.expectRevert();
        calls.setParams(601, 10, 12, 600);
        calls.setParams(600, 10, 12, 600);
        assertEq(calls.copyWindowSec(), 600);
    }

    function test_copyWindowNotExtendedRetroactively() public {
        (, bytes32 callId) = _post();
        calls.setParams(600, 10, 12, 600);
        assertEq(calls.getCall(callId).windowEnds, block.timestamp + 180);
    }
}
