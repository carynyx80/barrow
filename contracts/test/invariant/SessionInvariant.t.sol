// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Base} from "../Base.t.sol";
import {SquawkSessionManager} from "../../src/agents/SquawkSessionManager.sol";
import {SquawkAccount} from "../../src/core/SquawkAccount.sol";
import {SquawkPerps} from "../../src/perps/SquawkPerps.sol";
import {SquawkRouter, SwapRequest} from "../../src/spot/SquawkRouter.sol";
import {MockERC20, MockAggregator} from "../mocks/Mocks.sol";
import {PoolKey} from "../../src/interfaces/IV4.sol";

/// @notice Handler acting as a (possibly malicious) session key. Every action is a real call; reverts are fine.
contract SessionHandler is Test {
    SquawkSessionManager sessions;
    SquawkAccount acct;
    SquawkPerps perps;
    SquawkRouter router;
    MockERC20 usdg;
    MockERC20 weth;
    MockAggregator btcFeed;
    address agent;
    bytes32 btc;
    PoolKey pool;
    bool usdg0;
    uint256[] ids;
    uint256 public opens;
    uint256 public swaps;
    uint256 public closes;

    constructor(
        SquawkSessionManager s,
        SquawkAccount a,
        SquawkPerps p,
        SquawkRouter r,
        MockERC20 u,
        MockERC20 w,
        MockAggregator f,
        address ag,
        bytes32 m,
        PoolKey memory k,
        bool z
    ) {
        sessions = s;
        acct = a;
        perps = p;
        router = r;
        usdg = u;
        weth = w;
        btcFeed = f;
        agent = ag;
        btc = m;
        pool = k;
        usdg0 = z;
    }

    function open(uint256 margin, uint256 size, bool isLong) external {
        margin = bound(margin, 10e6, 200e6);
        size = bound(size, 10e18, 600e18);
        vm.prank(agent);
        try sessions.openPerp(
            address(acct),
            SquawkPerps.OpenParams({
                market: btc,
                isLong: isLong,
                marginUsdg: margin,
                sizeUsd: size,
                limitPrice: 0,
                callId: 0,
                isFade: false
            })
        ) returns (uint256 id) {
            ids.push(id);
            ++opens;
        } catch {}
    }

    function close(uint256 i) external {
        if (ids.length == 0) return;
        uint256 id = ids[i % ids.length];
        vm.prank(agent);
        try sessions.close(address(acct), id) {
            ++closes;
        } catch {}
    }

    function swap(uint256 amt, uint16 dev) external {
        PoolKey[] memory path = new PoolKey[](1);
        path[0] = pool;
        bool[] memory z = new bool[](1);
        z[0] = usdg0;
        SwapRequest memory r = SwapRequest({
            path: path,
            zeroForOne: z,
            amountIn: uint128(bound(amt, 1e6, 400e6)),
            minOut: 0,
            deadline: uint64(vm.getBlockTimestamp() + 60),
            callId: 0,
            gangId: 0,
            maxOracleDevBps: uint16(bound(dev, 1, 100))
        });
        vm.prank(agent);
        try sessions.swap(address(acct), r) {
            ++swaps;
        } catch {}
    }

    function tryWithdraw(uint256 amt) external {
        vm.prank(agent);
        try acct.withdraw(address(usdg), amt) {} catch {}
        vm.prank(agent);
        try acct.withdrawTo(address(usdg), amt, agent) {} catch {}
        vm.prank(address(sessions));
        try acct.withdrawTo(address(usdg), amt, agent) {} catch {}
    }

    function tryDirectRouter(uint256 amt) external {
        // the agent tries to pull from the account via the router directly
        PoolKey[] memory path = new PoolKey[](1);
        path[0] = pool;
        bool[] memory z = new bool[](1);
        z[0] = usdg0;
        vm.prank(agent);
        try router.swap(
            SwapRequest(path, z, uint128(bound(amt, 1, 1e9)), 0, uint64(vm.getBlockTimestamp() + 1), 0, 0, 0)
        ) {} catch {}
    }

    function movePrice(int256 bps) external {
        bps = bound(bps, -500, 500);
        (, int256 a,,,) = btcFeed.latestRoundData();
        btcFeed.set(a * (10_000 + bps) / 10_000, vm.getBlockTimestamp());
    }
}

contract SessionInvariantTest is Base {
    SessionHandler handler;
    address agent = makeAddr("agent");
    uint256 ownerUsdg0;
    uint256 ownerWeth0;

    function setUp() public override {
        super.setUp();
        bytes32[] memory m = new bytes32[](2);
        m[0] = BTC;
        SwapRequest memory r = _buyWeth(wethUsdg, 1);
        m[1] = keccak256(abi.encode(r.path, r.zeroForOne));
        vm.startPrank(alice);
        aliceAcct.setSessionManagerApproval(true);
        sessions.grant(
            SquawkSessionManager.Session({
                key: agent,
                account: address(aliceAcct),
                validAfter: 0,
                expiry: uint64(vm.getBlockTimestamp() + 30 days),
                markets: m,
                maxOrderUsd: 500e18,
                maxLeverage: 10,
                maxDailyLossUsd: 200e18,
                maxSlippageBps: 100,
                maxOrdersPerHour: 1000,
                scopes: 31,
                revoked: false
            })
        );
        vm.stopPrank();
        handler = new SessionHandler(
            sessions, aliceAcct, perps, router, usdg, weth, btcFeed, agent, BTC, wethUsdg, _usdgIsToken0()
        );
        ownerUsdg0 = usdg.balanceOf(alice);
        ownerWeth0 = weth.balanceOf(alice);
        targetContract(address(handler));
    }

    /// A1 / §9.3: a session key can never receive the account's tokens, nor make the owner's wallet move.
    function invariant_sessionKeyNeverReceivesFunds() public view {
        assertEq(usdg.balanceOf(agent), 0);
        assertEq(weth.balanceOf(agent), 0);
        assertEq(usdg.balanceOf(address(sessions)), 0);
        assertEq(weth.balanceOf(address(sessions)), 0);
        assertEq(usdg.balanceOf(address(handler)), 0);
    }

    function invariant_ownerWalletUntouched() public view {
        assertEq(usdg.balanceOf(alice), ownerUsdg0);
        assertEq(weth.balanceOf(alice), ownerWeth0);
    }

    /// A2: router never holds funds between transactions.
    function invariant_routerAndHookHoldNothing() public view {
        assertEq(usdg.balanceOf(address(router)), 0);
        assertEq(weth.balanceOf(address(router)), 0);
        assertEq(usdg.balanceOf(address(hook)), 0);
    }

    /// Fee router conservation: balance == liabilities.
    function invariant_feeRouterConservation() public view {
        assertEq(usdg.balanceOf(address(feeRouter)), feeRouter.liabilities(address(usdg)));
        assertEq(weth.balanceOf(address(feeRouter)), feeRouter.liabilities(address(weth)));
    }

    /// Sanity: the handler really trades (not just reverting).
    function afterInvariant() public view {
        assertGt(handler.opens() + handler.swaps(), 0);
    }

    /// V-P1: vault reserved never exceeds its assets.
    function invariant_vaultSolvent() public view {
        assertLe(vault.totalReserved(), vault.totalAssets());
    }
}
