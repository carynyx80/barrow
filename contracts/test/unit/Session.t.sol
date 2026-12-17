// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkSessionManager} from "../../src/agents/SquawkSessionManager.sol";
import {SquawkAccount} from "../../src/core/SquawkAccount.sol";
import {SquawkPerps} from "../../src/perps/SquawkPerps.sol";
import {SwapRequest} from "../../src/spot/SquawkRouter.sol";

contract SessionTest is Base {
    address agent = makeAddr("agent");

    function _session(uint8 scopes) internal view returns (SquawkSessionManager.Session memory s) {
        bytes32[] memory m = new bytes32[](2);
        m[0] = BTC;
        SwapRequest memory r = _buyWeth(wethUsdg, 1);
        m[1] = keccak256(abi.encode(r.path, r.zeroForOne));
        s = SquawkSessionManager.Session({
            key: agent,
            account: address(aliceAcct),
            validAfter: 0,
            expiry: uint64(vm.getBlockTimestamp() + 7 days),
            markets: m,
            maxOrderUsd: 500e18,
            maxLeverage: 5,
            maxDailyLossUsd: 50e18,
            maxSlippageBps: 100,
            maxOrdersPerHour: 10,
            scopes: scopes,
            revoked: false
        });
    }

    function _grant(uint8 scopes) internal {
        vm.startPrank(alice);
        aliceAcct.setSessionManagerApproval(true);
        sessions.grant(_session(scopes));
        vm.stopPrank();
    }

    function test_grantOnlyOwner() public {
        vm.prank(bob);
        vm.expectRevert(SquawkSessionManager.NotAccountOwner.selector);
        sessions.grant(_session(31));
    }

    function test_grantBounds() public {
        SquawkSessionManager.Session memory s = _session(31);
        s.expiry = uint64(vm.getBlockTimestamp() + 31 days);
        vm.prank(alice);
        vm.expectRevert(SquawkSessionManager.BadSession.selector);
        sessions.grant(s);
        s = _session(31);
        s.maxOrderUsd = 501e18; // above tier-0 cap
        vm.prank(alice);
        vm.expectRevert(SquawkSessionManager.BadSession.selector);
        sessions.grant(s);
    }

    function test_agentOpensAndClosesWithinLimits() public {
        _grant(31);
        vm.prank(agent);
        uint256 id = sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
        assertEq(perps.position(id).account, address(aliceAcct));
        _advance(61);
        vm.prank(agent);
        sessions.close(address(aliceAcct), id);
        assertEq(perps.position(id).size, 0);
    }

    function test_limits() public {
        _grant(31);
        vm.startPrank(agent);
        vm.expectRevert(SquawkSessionManager.OrderTooLarge.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 200e6, 501e18));
        vm.expectRevert(SquawkSessionManager.LeverageTooHigh.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 50e6, 300e18));
        vm.expectRevert(SquawkSessionManager.MarketDenied.selector);
        sessions.openPerp(address(aliceAcct), _op(TSLA, true, 100e6, 200e18));
        vm.stopPrank();
    }

    function test_scopes() public {
        _grant(4); // PERP_CLOSE only
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.ScopeDenied.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
    }

    function test_expiryAndRevoke() public {
        _grant(31);
        vm.prank(alice);
        sessions.revoke(address(aliceAcct), agent);
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.SessionInactive.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
        _grant(31);
        vm.prank(alice);
        sessions.revokeAll(address(aliceAcct));
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.SessionInactive.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
        _grant(31);
        vm.warp(vm.getBlockTimestamp() + 7 days + 1);
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.SessionInactive.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
    }

    function test_masterSwitchOff() public {
        _grant(31);
        vm.prank(alice);
        aliceAcct.setSessionManagerApproval(false);
        vm.prank(agent);
        vm.expectRevert(SquawkAccount.NotAuthorised.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 400e18));
    }

    function test_dailyLossCapBlocksRiskButNotClose() public {
        _grant(31);
        vm.prank(agent);
        uint256 id = sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 450e18));
        _advance(61);
        _setBtc(BTC_ANSWER * 85 / 100); // −15 % on $450 ≈ −$67 unrealised > $50 cap
        assertGe(sessions.dailyLoss(address(aliceAcct), agent), 50e18);
        vm.prank(agent);
        vm.expectPartialRevert(SquawkSessionManager.DailyLossCap.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 100e18));
        vm.prank(agent);
        sessions.close(address(aliceAcct), id); // closing always allowed
        assertGe(sessions.dailyLoss(address(aliceAcct), agent), 50e18); // now realised
    }

    function test_rateLimit() public {
        SquawkSessionManager.Session memory s = _session(31);
        s.maxOrdersPerHour = 1;
        vm.startPrank(alice);
        aliceAcct.setSessionManagerApproval(true);
        sessions.grant(s);
        vm.stopPrank();
        vm.prank(agent);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 100e18));
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.RateLimited.selector);
        sessions.openPerp(address(aliceAcct), _op(BTC, true, 100e6, 100e18));
    }

    function test_sessionSwapForcesOracleGuard() public {
        _grant(31);
        SwapRequest memory r = _buyWeth(wethUsdg, 100e6);
        vm.prank(agent);
        vm.expectRevert(SquawkSessionManager.SlippageTooHigh.selector);
        sessions.swap(address(aliceAcct), r);
        r.maxOracleDevBps = 50;
        uint256 w0 = weth.balanceOf(address(aliceAcct));
        vm.prank(agent);
        uint256 out = sessions.swap(address(aliceAcct), r);
        assertEq(weth.balanceOf(address(aliceAcct)), w0 + out);
        assertEq(weth.balanceOf(agent), 0);
    }

    function test_sessionCopy() public {
        vm.prank(bob);
        (, bytes32 callId) = bobAcct.perpOpen(_op(BTC, false, 1_000e6, 5_000e18), true, bytes32(0));
        _grant(31);
        vm.prank(agent);
        uint256 id = sessions.copy(address(aliceAcct), callId, 200e18, 100e6, 0);
        assertFalse(perps.position(id).isLong);
        vm.prank(agent);
        uint256 id2 = sessions.fade(address(aliceAcct), callId, 200e18, 100e6, 0);
        assertTrue(perps.position(id2).isLong);
    }

    function test_noWithdrawSelectorOnManager() public {
        (bool ok,) = address(sessions).call(
            abi.encodeWithSignature("withdraw(address,address,uint256)", address(aliceAcct), address(usdg), 1)
        );
        assertFalse(ok);
    }
}
