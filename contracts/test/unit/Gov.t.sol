// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkGovernor} from "../../src/gov/SquawkGovernor.sol";
import {Guardian, IFeeVoid} from "../../src/gov/Guardian.sol";
import {Governed} from "../../src/gov/Governed.sol";
import {SquawkRegistry} from "../../src/core/SquawkRegistry.sol";
import {SquawkVault} from "../../src/perps/SquawkVault.sol";
import {MockERC20, MockAggregator} from "../mocks/Mocks.sol";

contract GovTest is Base {
    function test_timelockFlow() public {
        address safe = makeAddr("safe");
        SquawkGovernor g = new SquawkGovernor(safe, 48 hours);
        calls.setGovernor(address(g));
        bytes memory data = abi.encodeCall(calls.setParams, (300, 10, 12, 600));
        vm.prank(safe);
        g.queue(address(calls), data, bytes32(0));
        vm.prank(safe);
        vm.expectRevert(SquawkGovernor.NotReady.selector);
        g.execute(address(calls), data, bytes32(0));
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.prank(safe);
        g.execute(address(calls), data, bytes32(0));
        assertEq(calls.copyWindowSec(), 300);
        // out-of-bounds value still rejected by the target even through the timelock
        bytes memory bad = abi.encodeCall(calls.setParams, (900, 10, 12, 600));
        vm.prank(safe);
        g.queue(address(calls), bad, bytes32(uint256(1)));
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.prank(safe);
        vm.expectPartialRevert(SquawkGovernor.CallFailed.selector);
        g.execute(address(calls), bad, bytes32(uint256(1)));
    }

    function test_timelockOnlyOwner() public {
        SquawkGovernor g = new SquawkGovernor(alice, 48 hours);
        vm.expectRevert(SquawkGovernor.NotOwner.selector);
        g.queue(address(1), "", 0);
        vm.expectRevert(SquawkGovernor.BadDelay.selector);
        new SquawkGovernor(alice, 1 hours);
    }

    function test_guardianPauseOnly() public {
        address gOwner = makeAddr("gOwner");
        Guardian gd = new Guardian(gOwner);
        registry.setGuardian(address(gd));
        feeRouter.setGuardian(address(gd));
        vm.prank(gOwner);
        gd.haltMarket(registry, BTC);
        assertEq(uint8(registry.market(BTC).state), uint8(SquawkRegistry.MarketState.HALTED));
        vm.prank(gOwner);
        gd.pauseToken(registry, address(weth));
        assertTrue(registry.tokenInfo(address(weth)).paused);
        vm.prank(gOwner);
        gd.voidCallerPayout(IFeeVoid(address(feeRouter)), bytes32(uint256(1)));
        assertTrue(feeRouter.voided(bytes32(uint256(1))));
        // guardian cannot unpause or change params
        vm.prank(address(gd));
        vm.expectRevert(Governed.NotGovernor.selector);
        registry.setTokenPaused(address(weth), false);
        vm.prank(address(gd));
        vm.expectRevert(Governed.NotGovernor.selector);
        registry.setMarketParams(BTC, btcParams());
    }

    function test_registryDenyListConstant() public view {
        address[6] memory l = registry.denyList();
        for (uint256 i; i < 6; ++i) {
            assertTrue(registry.isDenied(l[i]));
        }
        assertFalse(registry.isDenied(address(usdg)));
    }

    function test_addTokenChecks() public {
        MockERC20 t = new MockERC20("X", "X", 8);
        vm.expectRevert(SquawkRegistry.DecimalsMismatch.selector);
        registry.addToken(address(t), 18, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, address(t).codehash);
        vm.expectRevert(SquawkRegistry.CodehashMismatch.selector);
        registry.addToken(address(t), 8, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, bytes32(uint256(1)));
        address denied = 0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101;
        vm.expectRevert(abi.encodeWithSelector(SquawkRegistry.Denied.selector, denied));
        registry.addToken(denied, 18, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(Governed.NotGovernor.selector);
        registry.addToken(address(t), 8, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, address(t).codehash);
        registry.addToken(address(t), 8, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, address(t).codehash);
        assertTrue(registry.isTokenUsable(address(t)));
        assertTrue(registry.codehashMatches(address(t)));
    }

    function test_addMarketChecks() public {
        MockAggregator f = new MockAggregator(1e8);
        f.setDecimals(18);
        vm.expectRevert(SquawkRegistry.FeedDecimalsNot8.selector);
        registry.addMarket(keccak256("ETH-USD"), address(f), SquawkRegistry.MarketKind.CRYPTO, address(0), btcParams());
        f.setDecimals(8);
        SquawkRegistry.MarketParams memory p = btcParams();
        p.maxLeverage = 26;
        vm.expectRevert(SquawkRegistry.BadParams.selector);
        registry.addMarket(keccak256("ETH-USD"), address(f), SquawkRegistry.MarketKind.CRYPTO, address(0), p);
        p = eqParams();
        p.maxLeverage = 6; // equity hard bound 5×
        vm.expectRevert(SquawkRegistry.BadParams.selector);
        registry.addMarket(keccak256("NVDA-USD"), address(f), SquawkRegistry.MarketKind.EQUITY, address(0), p);
        vm.expectRevert(SquawkRegistry.MarketExists.selector);
        registry.addMarket(BTC, address(f), SquawkRegistry.MarketKind.CRYPTO, address(0), btcParams());
    }

    function test_hookMustBeAllowListedForPool() public {
        registry.setHookAllowed(address(hook), false);
        vm.expectPartialRevert(SquawkRegistry.UnknownHook.selector);
        registry.addPool(wethUsdgHook, 0);
    }

    function test_vaultRequestCooldownClaim() public {
        uint256 shares = vault.balanceOf(lp);
        vm.prank(lp);
        vault.requestRedeem(shares / 2);
        vm.prank(lp);
        vm.expectRevert(SquawkVault.Cooldown.selector);
        vault.claim(lp);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        vm.prank(lp);
        uint256 got = vault.claim(lp);
        assertApproxEqAbs(got, 200_000e6, 1);
        assertEq(usdg.balanceOf(lp), got);
    }

    function test_vaultClaimLimitedToFreeAssets() public {
        _open(aliceAcct, alice, true, 5_000e6, 40_000e18); // reserves 9× margin
        uint256 shares = vault.balanceOf(lp);
        vm.prank(lp);
        vault.requestRedeem(shares);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        vm.prank(lp);
        vm.expectRevert(SquawkVault.Insufficient.selector);
        vault.claim(lp);
    }

    function test_vaultDepositCap() public {
        usdg.mint(bob, 200_000e6);
        vm.startPrank(bob);
        usdg.approve(address(vault), type(uint256).max);
        vm.expectRevert(SquawkVault.CapExceeded.selector);
        vault.deposit(100_001e6, bob);
        vm.stopPrank();
    }
}
