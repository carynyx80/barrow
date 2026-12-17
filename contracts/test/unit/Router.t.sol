// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkRouter, SwapRequest} from "../../src/spot/SquawkRouter.sol";
import {SquawkHook} from "../../src/spot/SquawkHook.sol";
import {SquawkRegistry} from "../../src/core/SquawkRegistry.sol";
import {PoolKey, Currency, IHooks, HookFlags} from "../../src/interfaces/IV4.sol";
import {MockERC20} from "../mocks/Mocks.sol";
import {ISquawkFeeRouter} from "../../src/interfaces/ISquawk.sol";

contract RouterTest is Base {
    function _wethFor(uint256 usdgIn) internal view returns (uint256) {
        return _usdgIsToken0() ? usdgIn * (uint256(1e12) * 1e18 / 3000) / 1e18 : usdgIn * 1e18 / 3000e6;
    }

    function test_swapExternalPoolChargesRouterFee() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 3_000e6);
        uint256 w0 = weth.balanceOf(address(aliceAcct));
        vm.prank(alice);
        (uint256 out,) = aliceAcct.swap(r, false);
        // 10 bps router fee on input, rest swapped 1:3000
        assertEq(out, _wethFor(3_000e6 - 3e6));
        assertEq(weth.balanceOf(address(aliceAcct)), w0 + out);
        assertEq(usdg.balanceOf(address(router)), 0);
        assertEq(weth.balanceOf(address(router)), 0);
        assertEq(feeRouter.liabilities(address(usdg)), 3e6);
        assertEq(usdg.allowance(address(aliceAcct), address(router)), 0);
    }

    function test_swapSquawkPoolHookFeeNoRouterFee() public {
        SwapRequest memory r = _buyWeth(wethUsdgHook, 3_000e6);
        vm.prank(alice);
        (uint256 out,) = aliceAcct.swap(r, false);
        uint256 gross = _wethFor(3_000e6);
        uint256 fee = gross * 30 / 10_000;
        assertEq(out, gross - fee);
        assertEq(feeRouter.liabilities(address(weth)), fee); // hook fee on the unspecified (output) side
        assertEq(feeRouter.liabilities(address(usdg)), 0);
        assertEq(weth.balanceOf(address(hook)), 0); // hook holds nothing
    }

    function test_hookPausedFees() public {
        vm.prank(guardian);
        hook.setFeesPaused(true);
        vm.prank(alice);
        (uint256 out,) = aliceAcct.swap(_buyWeth(wethUsdgHook, 3_000e6), false);
        assertEq(out, _wethFor(3_000e6));
    }

    function test_deadline() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 1e6);
        r.deadline = uint64(vm.getBlockTimestamp() - 1);
        vm.prank(alice);
        vm.expectRevert(SquawkRouter.Expired.selector);
        aliceAcct.swap(r, false);
    }

    function test_minOut() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 1e6);
        r.minOut = type(uint128).max;
        vm.prank(alice);
        vm.expectPartialRevert(SquawkRouter.InsufficientOutput.selector);
        aliceAcct.swap(r, false);
    }

    function test_rejectsNonAllowListedPool() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 1e6);
        r.path[0].fee = 100;
        vm.prank(alice);
        vm.expectRevert(SquawkRouter.PoolNotAllowed.selector);
        aliceAcct.swap(r, false);
    }

    function test_registryRejectsDeniedTokenPool() public {
        address denied = 0xd3FCec4E6C6bF5D7369A912Dd52AB810F9b266d1;
        (address a, address b) = denied < address(usdg) ? (denied, address(usdg)) : (address(usdg), denied);
        PoolKey memory k = PoolKey(Currency.wrap(a), Currency.wrap(b), 500, 10, IHooks(address(0)));
        vm.expectRevert(abi.encodeWithSelector(SquawkRegistry.Denied.selector, denied));
        registry.addPool(k, 0);
    }

    function test_pausedTokenRejected() public {
        vm.prank(guardian);
        registry.setTokenPaused(address(weth), true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SquawkRouter.TokenNotUsable.selector, address(weth)));
        aliceAcct.swap(_buyWeth(wethUsdg, 1e6), false);
    }

    function test_oracleDeviationGuard() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 3_000e6);
        r.maxOracleDevBps = 150;
        vm.prank(alice);
        aliceAcct.swap(r, false); // pool at oracle price: passes
        ethFeed.set(2_900e8, vm.getBlockTimestamp()); // pool now 3.4 % worse than oracle
        r = _buyWeth(wethUsdg, 3_000e6);
        r.maxOracleDevBps = 150;
        vm.prank(alice);
        vm.expectPartialRevert(SquawkRouter.OracleDeviation.selector);
        aliceAcct.swap(r, false);
    }

    function test_swapAndPostCall() public {
        SwapRequest memory r = _buyWeth(wethUsdg, 3_000e6);
        vm.prank(alice);
        (, bytes32 callId) = aliceAcct.swap(r, true);
        assertEq(calls.getCall(callId).venue, 0);
        assertEq(calls.getCall(callId).callerSizeUsd, 3_000e18);
    }

    function test_copySpotChargesCopyFee() public {
        vm.prank(alice);
        (, bytes32 callId) = aliceAcct.swap(_buyWeth(wethUsdg, 3_000e6), true);
        SwapRequest memory r = _buyWeth(wethUsdg, 1_000e6);
        r.callId = callId;
        uint256 l0 = feeRouter.liabilities(address(usdg));
        vm.prank(bob);
        bobAcct.copySpot(callId, false, r);
        assertEq(feeRouter.liabilities(address(usdg)) - l0, 1e6 + 1e6); // router 10 bps + copy 10 bps
    }

    function test_unlockCallbackOnlyPoolManager() public {
        vm.expectRevert(SquawkRouter.NotPoolManager.selector);
        router.unlockCallback("");
    }

    function test_hookAddressFlags() public view {
        assertEq(uint160(address(hook)) & HookFlags.ALL_HOOK_MASK, hook.FLAGS());
        assertEq(hook.FLAGS(), 0x20C4);
    }

    function test_hookRejectsBadAddress() public {
        vm.expectRevert(SquawkHook.BadHookAddress.selector);
        new SquawkHook(gov, guardian, pm, registry, ISquawkFeeRouter(address(feeRouter)));
    }

    function test_hookInitializeOnlyApprovedPools() public {
        pm.initialize(wethUsdgHook, 1 << 96);
        PoolKey memory k = wethUsdgHook;
        k.fee = 100;
        vm.expectRevert(SquawkHook.PoolNotApproved.selector);
        pm.initialize(k, 1 << 96);
    }

    function test_hookOnlyPoolManager() public {
        vm.expectRevert(SquawkHook.NotPoolManager.selector);
        hook.beforeInitialize(address(0), wethUsdgHook, 0);
    }

    function test_twoHopPath() public {
        MockERC20 tok = new MockERC20("T", "T", 18);
        registry.addToken(address(tok), 18, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, address(tok).codehash);
        (address a, address b) = address(tok) < address(weth) ? (address(tok), address(weth)) : (address(weth), address(tok));
        PoolKey memory k2 = PoolKey(Currency.wrap(a), Currency.wrap(b), 500, 10, IHooks(address(0)));
        registry.addPool(k2, 0);
        tok.mint(address(pm), 1e30);
        PoolKey[] memory path = new PoolKey[](2);
        path[0] = wethUsdg;
        path[1] = k2;
        bool[] memory z = new bool[](2);
        z[0] = _usdgIsToken0();
        z[1] = address(weth) == a;
        SwapRequest memory r = SwapRequest(path, z, 3_000e6, 1, uint64(vm.getBlockTimestamp() + 60), 0, 0, 0);
        vm.prank(alice);
        (uint256 out,) = aliceAcct.swap(r, false);
        assertEq(tok.balanceOf(address(aliceAcct)), out);
        assertGt(out, 0);
    }
}
