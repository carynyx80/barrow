// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {MockERC20, MockAggregator, MockPoolManager, MockStockToken} from "./mocks/Mocks.sol";
import {SquawkRegistry} from "../src/core/SquawkRegistry.sol";
import {SquawkAccount} from "../src/core/SquawkAccount.sol";
import {SquawkAccountFactory} from "../src/core/SquawkAccountFactory.sol";
import {SquawkCalls} from "../src/core/SquawkCalls.sol";
import {SquawkFeeRouter} from "../src/core/SquawkFeeRouter.sol";
import {SquawkRouter, SwapRequest} from "../src/spot/SquawkRouter.sol";
import {SquawkHook} from "../src/spot/SquawkHook.sol";
import {SquawkOracle} from "../src/perps/SquawkOracle.sol";
import {SequencerHeartbeat} from "../src/perps/SequencerHeartbeat.sol";
import {SquawkPerps} from "../src/perps/SquawkPerps.sol";
import {SquawkVault} from "../src/perps/SquawkVault.sol";
import {SquawkSessionManager} from "../src/agents/SquawkSessionManager.sol";
import {ISquawkCallsView, ISquawkVault, ISquawkFeeRouter, ISquawkAccountFactory} from "../src/interfaces/ISquawk.sol";
import {IPoolManager, PoolKey, Currency, IHooks} from "../src/interfaces/IV4.sol";

abstract contract Base is Test {
    bytes32 constant BTC = keccak256("BTC-USD");
    bytes32 constant TSLA = keccak256("TSLA-USD");
    int256 constant BTC_ANSWER = 4501117000000; // 45,011.17 (8 dec)

    address gov = address(this);
    address guardian = makeAddr("guardian");
    address treasury = makeAddr("treasury");
    address insurance = makeAddr("insurance");
    address lp = makeAddr("lp");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address keeper = makeAddr("keeper");

    MockERC20 usdg;
    MockERC20 weth;
    MockStockToken tsla;
    MockAggregator btcFeed;
    MockAggregator ethFeed;
    MockAggregator usdgFeed;
    MockAggregator tslaFeed;
    MockPoolManager pm;

    SquawkRegistry registry;
    SquawkOracle oracle;
    SequencerHeartbeat heartbeat;
    SquawkVault vault;
    SquawkAccountFactory factory;
    SquawkCalls calls;
    SquawkPerps perps;
    SquawkFeeRouter feeRouter;
    SquawkRouter router;
    SquawkHook hook;
    SquawkSessionManager sessions;

    SquawkAccount aliceAcct;
    SquawkAccount bobAcct;
    PoolKey wethUsdg; // external pool (no hook)
    PoolKey wethUsdgHook; // Squawk pool

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usdg = new MockERC20("Global Dollar", "USDG", 6);
        weth = new MockERC20("Wrapped Ether", "WETH", 18);
        tsla = new MockStockToken();
        btcFeed = new MockAggregator(BTC_ANSWER);
        ethFeed = new MockAggregator(3000e8);
        usdgFeed = new MockAggregator(1e8);
        tslaFeed = new MockAggregator(250e8);
        pm = new MockPoolManager();

        registry = new SquawkRegistry(gov, guardian);
        oracle = new SquawkOracle();
        heartbeat = new SequencerHeartbeat(gov, guardian);
        vault = new SquawkVault(gov, guardian, address(usdg));
        factory = new SquawkAccountFactory();
        calls = new SquawkCalls(gov, guardian, ISquawkAccountFactory(address(factory)));
        perps = new SquawkPerps(
            gov,
            guardian,
            registry,
            oracle,
            heartbeat,
            ISquawkVault(address(vault)),
            address(usdg),
            ISquawkAccountFactory(address(factory))
        );
        feeRouter =
            new SquawkFeeRouter(gov, guardian, ISquawkCallsView(address(calls)), address(vault), insurance, treasury);
        router = new SquawkRouter(gov, guardian, IPoolManager(address(pm)), registry, oracle);
        address hookAddr = address(uint160(0x5157 << 144) | uint160(0x20C4)); // flags 0x20C4 in low 14 bits
        deployCodeTo(
            "SquawkHook.sol:SquawkHook",
            abi.encode(gov, guardian, IPoolManager(address(pm)), registry, ISquawkFeeRouter(address(feeRouter))),
            hookAddr
        );
        hook = SquawkHook(hookAddr);
        sessions = new SquawkSessionManager(gov, guardian, perps, calls, registry, oracle);
        SquawkAccount impl = new SquawkAccount(
            registry, router, perps, calls, oracle, address(sessions), address(factory), address(usdg)
        );
        factory.initImplementation(address(impl));

        // wiring
        perps.setWiring(ISquawkFeeRouter(address(feeRouter)), address(calls));
        calls.setPerps(address(perps));
        vault.setPerps(address(perps));
        feeRouter.setNotifier(address(perps), true);
        feeRouter.setNotifier(address(router), true);
        feeRouter.setNotifier(address(hook), true);
        router.setWiring(ISquawkFeeRouter(address(feeRouter)), ISquawkCallsView(address(calls)), address(hook));

        // registry
        registry.addToken(
            address(usdg), 6, address(usdgFeed), 26 hours, SquawkRegistry.TokenRole.COLLATERAL, 50_000, address(usdg).codehash
        );
        registry.addToken(
            address(weth), 18, address(ethFeed), 3 hours, SquawkRegistry.TokenRole.SPOT, 0, address(weth).codehash
        );
        registry.addMarket(BTC, address(btcFeed), SquawkRegistry.MarketKind.CRYPTO, address(0), btcParams());
        registry.addMarket(TSLA, address(tslaFeed), SquawkRegistry.MarketKind.EQUITY, address(tsla), eqParams());

        // pools
        registry.setHookAllowed(address(hook), true);
        (Currency c0, Currency c1) = address(usdg) < address(weth)
            ? (Currency.wrap(address(usdg)), Currency.wrap(address(weth)))
            : (Currency.wrap(address(weth)), Currency.wrap(address(usdg)));
        wethUsdg = PoolKey(c0, c1, 500, 10, IHooks(address(0)));
        wethUsdgHook = PoolKey(c0, c1, 3000, 60, IHooks(address(hook)));
        registry.addPool(wethUsdg, 0);
        registry.addPool(wethUsdgHook, 0);
        // price 3000 USDG per WETH: set rate in zeroForOne direction
        uint256 r;
        if (address(usdg) < address(weth)) {
            // usdg(6) -> weth(18): 1 USDG raw unit (1e-6) buys 1e12/3000 wei
            r = uint256(1e12) * 1e18 / 3000;
        } else {
            // weth -> usdg: 1 wei buys 3000e6/1e18 raw
            r = 3000e6;
        }
        pm.setRate(wethUsdg, r);
        pm.setRate(wethUsdgHook, r);
        usdg.mint(address(pm), 10_000_000e6);
        weth.mint(address(pm), 10_000e18);

        // LP
        usdg.mint(lp, 400_000e6);
        vm.startPrank(lp);
        usdg.approve(address(vault), type(uint256).max);
        vault.deposit(400_000e6, lp);
        vm.stopPrank();

        aliceAcct = _account(alice, 20_000e6);
        bobAcct = _account(bob, 20_000e6);
    }

    function btcParams() internal pure returns (SquawkRegistry.MarketParams memory) {
        return SquawkRegistry.MarketParams({
            depthUsd: 40_000_000e18,
            maxSkewBps: 200,
            maxPremiumBps: 300,
            openFeeBps: 6,
            mmrBps: 250,
            maxLeverage: 10,
            oiCapBps: 2500,
            maxAgeOpenSec: 3 hours,
            maxAgeCloseSec: 6 hours
        });
    }

    function eqParams() internal pure returns (SquawkRegistry.MarketParams memory) {
        return SquawkRegistry.MarketParams({
            depthUsd: 4_000_000e18,
            maxSkewBps: 200,
            maxPremiumBps: 300,
            openFeeBps: 10,
            mmrBps: 1000,
            maxLeverage: 3,
            oiCapBps: 800,
            maxAgeOpenSec: 2 hours,
            maxAgeCloseSec: 4 days
        });
    }

    function _account(address owner, uint256 fund) internal returns (SquawkAccount a) {
        a = SquawkAccount(factory.create(owner, 0));
        usdg.mint(owner, fund);
        vm.startPrank(owner);
        usdg.approve(address(a), type(uint256).max);
        a.deposit(address(usdg), fund);
        vm.stopPrank();
    }

    /// @dev Advance time while the keeper keeps the heartbeat and feeds fresh.
    function _advance(uint256 dt) internal {
        // track time locally: under via-ir `block.timestamp` may be cached within one test function
        uint256 t = vm.getBlockTimestamp();
        uint256 end = t + dt;
        while (t < end) {
            t += end - t > 60 ? 60 : end - t;
            vm.warp(t);
            heartbeat.beat();
        }
        _refreshFeeds();
    }

    function _refreshFeeds() internal {
        btcFeed.set(btcFeed.answer(), block.timestamp);
        ethFeed.set(ethFeed.answer(), block.timestamp);
        usdgFeed.set(usdgFeed.answer(), block.timestamp);
        tslaFeed.set(tslaFeed.answer(), block.timestamp);
    }

    function _setBtc(int256 a) internal {
        btcFeed.set(a, block.timestamp);
    }

    function _open(SquawkAccount acct, address owner, bool isLong, uint256 marginUsdg, uint256 sizeUsd)
        internal
        returns (uint256 id)
    {
        vm.prank(owner);
        (id,) = acct.perpOpen(_op(BTC, isLong, marginUsdg, sizeUsd), false, bytes32(0));
    }

    function _op(bytes32 m, bool isLong, uint256 marginUsdg, uint256 sizeUsd)
        internal
        pure
        returns (SquawkPerps.OpenParams memory)
    {
        return SquawkPerps.OpenParams({
            market: m,
            isLong: isLong,
            marginUsdg: marginUsdg,
            sizeUsd: sizeUsd,
            limitPrice: 0,
            callId: bytes32(0),
            isFade: false
        });
    }

    function _usdgIsToken0() internal view returns (bool) {
        return address(usdg) < address(weth);
    }

    /// @dev single-hop USDG -> WETH request
    function _buyWeth(PoolKey memory key, uint128 amountIn) internal view returns (SwapRequest memory r) {
        PoolKey[] memory path = new PoolKey[](1);
        path[0] = key;
        bool[] memory z = new bool[](1);
        z[0] = _usdgIsToken0();
        r = SwapRequest({
            path: path,
            zeroForOne: z,
            amountIn: amountIn,
            minOut: 0,
            deadline: uint64(block.timestamp + 60),
            callId: bytes32(0),
            gangId: bytes32(0),
            maxOracleDevBps: 0
        });
    }
}
