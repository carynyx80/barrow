// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {Deploy} from "../../script/Deploy.s.sol";
import {SquawkRegistry} from "../../src/core/SquawkRegistry.sol";
import {SquawkAccount} from "../../src/core/SquawkAccount.sol";
import {SquawkRouter, SwapRequest} from "../../src/spot/SquawkRouter.sol";
import {SquawkHook} from "../../src/spot/SquawkHook.sol";
import {SquawkOracle} from "../../src/perps/SquawkOracle.sol";
import {SquawkGovernor} from "../../src/gov/SquawkGovernor.sol";
import {IAggregatorV3, IStockToken} from "../../src/interfaces/IChainlink.sol";
import {IERC20Metadata} from "../../src/interfaces/IERC20.sol";
import {
    IPoolManager, PoolKey, Currency, IHooks, BalanceDelta, BalanceDeltaLib, HookFlags, PoolIdLib
} from "../../src/interfaces/IV4.sol";

// ---- v4-core pieces not in the minimal local interface (ABI-identical to v4-core) ----
struct ModifyLiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

interface IPoolManagerFull {
    function initialize(PoolKey memory key, uint160 sqrtPriceX96) external returns (int24 tick);
    function modifyLiquidity(PoolKey memory key, ModifyLiquidityParams memory params, bytes calldata hookData)
        external
        returns (BalanceDelta callerDelta, BalanceDelta feesAccrued);
    function unlock(bytes calldata data) external returns (bytes memory);
    function sync(Currency currency) external;
    function settle() external payable returns (uint256);
    function take(Currency currency, address to, uint256 amount) external;
}

interface IStateView {
    function getSlot0(bytes32 poolId)
        external
        view
        returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee);
    function getLiquidity(bytes32 poolId) external view returns (uint128);
}

interface IERC20T {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function approve(address, uint256) external returns (bool);
}

/// @dev Test-only LP: adds full-range liquidity to a pool on the real PoolManager (flash accounting).
contract ForkLiquidityHelper {
    using BalanceDeltaLib for BalanceDelta;

    IPoolManagerFull immutable pm;

    constructor(IPoolManagerFull pm_) {
        pm = pm_;
    }

    function add(PoolKey memory key, int24 lo, int24 hi, int256 liq) external {
        pm.unlock(abi.encode(key, lo, hi, liq));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm), "pm");
        (PoolKey memory key, int24 lo, int24 hi, int256 liq) = abi.decode(data, (PoolKey, int24, int24, int256));
        (BalanceDelta d,) = pm.modifyLiquidity(key, ModifyLiquidityParams(lo, hi, liq, bytes32(0)), "");
        _pay(key.currency0, d.amount0());
        _pay(key.currency1, d.amount1());
        return "";
    }

    function _pay(Currency c, int128 amt) internal {
        if (amt >= 0) return;
        pm.sync(c);
        IERC20T(Currency.unwrap(c)).transfer(address(pm), uint256(uint128(-amt)));
        pm.settle();
    }
}

/// @title Fork tests against Robinhood Chain (4663) at a pinned block.
/// @notice Skipped unless FORK=1. The public RPC prunes state after ~2 h of blocks, so the default fork RPC is an
/// archive endpoint; override with RPC_4663 and FORK_BLOCK.
///   FORK=1 forge test --match-path 'test/fork/*' -vv
contract Fork4663Test is Test {
    using BalanceDeltaLib for BalanceDelta;
    using PoolIdLib for PoolKey;

    // pinned block: chosen 2026-12-17 right after the V8 pool inventory (docs/verification.json)
    uint256 constant FORK_BLOCK = 140_237_646; // V8 pin block

    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant CBBTC = 0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4;
    address constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address constant PM = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address constant STATE_VIEW = 0xF3334192D15450CdD385c8B70e03f9A6bD9E673b;
    address constant TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;

    address constant FEED_BTC = 0xa2c5184bF03d373Dc9dE4876eb4Bce595B460251;
    address constant FEED_CBBTC = 0x0009cD492adf8167f9eEBf1293556A673530a21a;
    address constant FEED_ETH = 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9;
    address constant FEED_USDG = 0x61B7e5650328764B076A108EFF5fa7282a1B9aD2;
    address constant FEED_TSLA = 0x4A1166a659A55625345e9515b32adECea5547C38;
    address constant FEED_NVDA = 0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15;

    // anvil default account #0 — throwaway, public; used only inside the fork
    uint256 constant ANVIL_PK0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;

    bool forking;
    Deploy.D d;
    address govOwner = makeAddr("govOwner");
    address guardianOwner = makeAddr("guardianOwner");
    address treasury = makeAddr("treasury");
    address insurance = makeAddr("insurance");
    address alice = makeAddr("alice");

    function setUp() public {
        forking = vm.envOr("FORK", uint256(0)) == 1;
        if (!forking) return;
        string memory url = vm.envOr("RPC_4663", string("https://robinhood.drpc.org"));
        vm.createSelectFork(url, vm.envOr("FORK_BLOCK", FORK_BLOCK));
        assertEq(block.chainid, 4663, "not Robinhood Chain");
    }

    modifier forkOnly() {
        if (!forking) {
            vm.skip(true);
            return;
        }
        _;
    }

    // ------------------------------------------------------------------ deploy (script/Deploy.s.sol, unmodified flow)
    function _cfg(bool perps) internal view returns (Deploy.Config memory) {
        return Deploy.Config({
            pk: ANVIL_PK0,
            govOwner: govOwner,
            guardianOwner: guardianOwner,
            treasury: treasury,
            insurance: insurance,
            perpsEnabled: perps
        });
    }

    /// @dev Runs `Deploy.deployWith` — the same code `forge script` runs after reading env (no env mutation here,
    /// so tests stay independent when forge runs them in parallel).
    function _deploy() internal {
        Deploy script = new Deploy();
        d = script.deployWith(_cfg(false));
    }

    /// @dev Stand-in for an executed timelock proposal (the queue → 48 h → execute path is proven separately in
    /// test_timelockRoundTrip; warping 48 h here would make the real feeds stale for the swap's oracle guard).
    function _asTimelock() internal {
        vm.prank(address(d.governor));
    }

    function test_fork_realTokenFacts() public forkOnly {
        assertEq(IERC20Metadata(USDG).decimals(), 6, "USDG decimals");
        assertEq(IERC20Metadata(CBBTC).decimals(), 8, "cbBTC decimals");
        assertEq(IERC20Metadata(WETH).decimals(), 18, "WETH decimals");
        // V2/V3 code hashes recorded in docs/verification.json
        assertEq(USDG.codehash, 0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6, "USDG codehash");
        assertEq(CBBTC.codehash, 0xce09c534882f533bcf57f4ef68fadfdaf69527975f4e332c9646b12e0268c320, "cbBTC codehash");
        // V12 stock-token fingerprint
        assertEq(TSLA.codehash, 0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630, "TSLA codehash");
        assertEq(TSLA.code.length, 283);
    }

    function test_fork_deployWholeSystem() public forkOnly {
        _deploy();
        // hook mined with exactly the 0x20C4 permission bits and deployed via the deterministic CREATE2 proxy
        assertEq(uint160(address(d.hook)) & HookFlags.ALL_HOOK_MASK, uint160(0x20C4), "hook flags");
        assertGt(address(d.hook).code.length, 0);
        // everything handed to the timelock
        assertEq(d.registry.governor(), address(d.governor));
        assertEq(d.router.governor(), address(d.governor));
        assertEq(d.hook.governor(), address(d.governor));
        assertEq(d.perps.governor(), address(d.governor));
        assertEq(d.governor.owner(), govOwner);
        assertEq(d.guardian.owner(), guardianOwner);
        // real tokens registered with live codehash + decimals checks
        assertTrue(d.registry.isTokenUsable(USDG));
        assertTrue(d.registry.isTokenUsable(WETH));
        assertTrue(d.registry.allowedHooks(address(d.hook)));
        assertEq(d.registry.marketCount(), 0, "perps markets must stay off without sign-off");
        assertEq(address(d.router.poolManager()), PM);
    }

    /// §0.10: the script itself refuses PERPS_ENABLED=true while docs/legal-signoff.md is absent.
    function test_fork_deployRefusesPerpsWithoutSignoff() public forkOnly {
        if (vm.exists("../docs/legal-signoff.md")) {
            vm.skip(true);
            return;
        }
        Deploy script = new Deploy();
        vm.expectRevert(bytes("Deploy: docs/legal-signoff.md missing"));
        script.deployWith(_cfg(true));
    }

    function test_fork_denyListOnRealImpostors() public forkOnly {
        _deploy();
        address[3] memory bad = [
            0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101, // 18-dec "WBTC"
            0xd3FCec4E6C6bF5D7369A912Dd52AB810F9b266d1, // empty cbBTC
            0x1c8a973a8788C4A57371BEd1611830a83FD580F4 // GME look-alike
        ];
        for (uint256 i; i < bad.length; ++i) {
            _asTimelock();
            vm.expectRevert(abi.encodeWithSelector(SquawkRegistry.Denied.selector, bad[i]));
            d.registry.addToken(bad[i], 18, address(0), 0, SquawkRegistry.TokenRole.SPOT, 0, bad[i].codehash);
        }
        // a wrong codehash for a real token is rejected
        _asTimelock();
        vm.expectRevert(SquawkRegistry.CodehashMismatch.selector);
        d.registry.addToken(CBBTC, 8, FEED_CBBTC, 10 hours, SquawkRegistry.TokenRole.COLLATERAL, 0, bytes32(uint256(1)));
        // and the right one passes (cbBTC + CBBTC/USD feed, decimals 8 checked live)
        _asTimelock();
        d.registry.addToken(CBBTC, 8, FEED_CBBTC, 10 hours, SquawkRegistry.TokenRole.COLLATERAL, 250_000, CBBTC.codehash);
        assertTrue(d.registry.isTokenUsable(CBBTC));
    }

    function test_fork_timelockRoundTrip() public forkOnly {
        _deploy();
        bytes memory data = abi.encodeCall(SquawkRegistry.setTokenPaused, (WETH, true));
        vm.prank(govOwner);
        d.governor.queue(address(d.registry), data, bytes32(0));
        vm.prank(govOwner);
        vm.expectRevert(SquawkGovernor.NotReady.selector);
        d.governor.execute(address(d.registry), data, bytes32(0));
        vm.warp(block.timestamp + 48 hours);
        vm.prank(govOwner);
        d.governor.execute(address(d.registry), data, bytes32(0));
        assertFalse(d.registry.isTokenUsable(WETH));
    }

    // ------------------------------------------------------------------ oracle on real feeds
    function _checkFeed(SquawkOracle o, address feed) internal {
        assertEq(IAggregatorV3(feed).decimals(), 8, "feed decimals");
        (, int256 answer,, uint256 upd,) = IAggregatorV3(feed).latestRoundData();
        uint256 age = block.timestamp - upd;
        (uint256 p18, uint256 u) = o.price(feed, age + 1);
        assertEq(p18, uint256(answer) * 1e10);
        assertEq(u, upd);
        if (age > 0) {
            vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleStale.selector, feed, age, age - 1));
            o.price(feed, age - 1);
        }
    }

    function test_fork_oracleRealFeeds() public forkOnly {
        SquawkOracle o = new SquawkOracle();
        address[6] memory feeds = [FEED_BTC, FEED_CBBTC, FEED_ETH, FEED_USDG, FEED_TSLA, FEED_NVDA];
        for (uint256 i; i < feeds.length; ++i) {
            _checkFeed(o, feeds[i]);
        }
        // live stock tokens report oraclePaused() == false; a token without the view fails closed
        assertFalse(o.stockPaused(TSLA));
        assertFalse(o.stockPaused(NVDA));
        o.requireStockLive(TSLA);
        assertTrue(o.stockPaused(USDG), "missing oraclePaused() must fail closed");
    }

    function test_fork_oracleGuardsOnRealFeedShape() public forkOnly {
        SquawkOracle o = new SquawkOracle();
        (uint80 rid,,,,) = IAggregatorV3(FEED_BTC).latestRoundData();
        // zero answer
        vm.mockCall(
            FEED_BTC,
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(rid, int256(0), block.timestamp, block.timestamp, rid)
        );
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleNonPositive.selector, FEED_BTC, int256(0)));
        o.price(FEED_BTC, 1 days);
        // negative
        vm.mockCall(
            FEED_BTC,
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(rid, int256(-1), block.timestamp, block.timestamp, rid)
        );
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleNonPositive.selector, FEED_BTC, int256(-1)));
        o.price(FEED_BTC, 1 days);
        // future updatedAt
        vm.mockCall(
            FEED_BTC,
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(rid, int256(1), block.timestamp, block.timestamp + 1, rid)
        );
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleFutureUpdate.selector, FEED_BTC, block.timestamp + 1));
        o.price(FEED_BTC, 1 days);
        // never updated (updatedAt == 0)
        vm.mockCall(
            FEED_BTC,
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(rid, int256(1), uint256(0), uint256(0), rid)
        );
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleNeverUpdated.selector, FEED_BTC));
        o.price(FEED_BTC, 1 days);
        // incomplete round (answeredInRound < roundId)
        vm.mockCall(
            FEED_BTC,
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(rid, int256(1), block.timestamp, block.timestamp, rid - 1)
        );
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.OracleIncompleteRound.selector, FEED_BTC));
        o.price(FEED_BTC, 1 days);
        vm.clearMockedCalls();
        // paused stock oracle on the real TSLA token
        vm.mockCall(TSLA, abi.encodeWithSelector(IStockToken.oraclePaused.selector), abi.encode(true));
        vm.expectRevert(abi.encodeWithSelector(SquawkOracle.StockOraclePaused.selector, TSLA));
        o.requireStockLive(TSLA);
    }

    // ------------------------------------------------------------------ swaps through the real PoolManager
    function _account(address owner) internal returns (SquawkAccount a) {
        a = SquawkAccount(d.factory.create(owner, 0));
    }

    function _fund(SquawkAccount a, address owner, address token, uint256 amt) internal {
        deal(token, owner, amt);
        vm.startPrank(owner);
        IERC20T(token).approve(address(a), amt);
        a.deposit(token, amt);
        vm.stopPrank();
    }

    function _req(PoolKey memory key, bool zfo, uint128 amountIn, uint16 devBps)
        internal
        view
        returns (SwapRequest memory r)
    {
        PoolKey[] memory path = new PoolKey[](1);
        path[0] = key;
        bool[] memory z = new bool[](1);
        z[0] = zfo;
        r = SwapRequest({
            path: path,
            zeroForOne: z,
            amountIn: amountIn,
            minOut: 1,
            deadline: uint64(block.timestamp + 60),
            callId: bytes32(0),
            gangId: bytes32(0),
            maxOracleDevBps: devBps
        });
    }

    function _sqrt(uint256 x) internal pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x;
        uint256 y = (x >> 1) + 1;
        while (y < z) {
            z = y;
            y = (x / y + y) >> 1;
        }
    }

    /// @dev sqrtPriceX96 for WETH(currency0, 18 dp) / USDG(currency1, 6 dp) at the live ETH/USD answer.
    function _sqrtPriceAtFeed() internal view returns (uint160) {
        (, int256 eth,,,) = IAggregatorV3(FEED_ETH).latestRoundData();
        // raw ratio = eth/1e8 * 1e6 / 1e18 = eth / 1e20 ; sqrtPriceX96 = sqrt(ratio * 2^192)
        return uint160(_sqrt(uint256(eth) * (uint256(1) << 192) / 1e20));
    }

    /// Squawk-seeded pool: SquawkHook (mined, flags 0x20C4) on the real PoolManager — initialise, add liquidity,
    /// swap both directions from a SquawkAccount, hook fee lands in the fee router, nothing stays in router/hook.
    function test_fork_hookPoolInitialiseAndSwap() public forkOnly {
        _deploy();
        require(WETH < USDG, "ordering assumption");
        PoolKey memory key = PoolKey(Currency.wrap(WETH), Currency.wrap(USDG), 3000, 60, IHooks(address(d.hook)));

        uint160 sqrtP = _sqrtPriceAtFeed();
        // not approved yet → beforeInitialize rejects (the PoolManager wraps hook reverts)
        vm.expectRevert();
        IPoolManagerFull(PM).initialize(key, sqrtP);

        _asTimelock();
        d.registry.addPool(key, 0);
        IPoolManagerFull(PM).initialize(key, sqrtP);
        (uint160 sp,,,) = IStateView(STATE_VIEW).getSlot0(key.toId());
        assertEq(sp, sqrtP);

        ForkLiquidityHelper lp = new ForkLiquidityHelper(IPoolManagerFull(PM));
        deal(WETH, address(lp), 5_000e18);
        deal(USDG, address(lp), 10_000_000e6);
        lp.add(key, -887_220, 887_220, 1e17); // ≈ $3.75M per side in range
        assertGt(IStateView(STATE_VIEW).getLiquidity(key.toId()), 0);

        SquawkAccount acct = _account(alice);
        _fund(acct, alice, USDG, 10_000e6);
        uint256 frBefore = IERC20T(WETH).balanceOf(address(d.feeRouter));

        vm.recordLogs();
        vm.prank(alice);
        (uint256 outWeth,) = acct.swap(_req(key, false, 1_000e6, 100), false); // USDG → WETH, 1% oracle band
        assertGt(outWeth, 0);
        assertEq(IERC20T(WETH).balanceOf(address(acct)), outWeth, "output to the account");
        assertEq(IERC20T(USDG).balanceOf(address(acct)), 9_000e6, "exact input pulled");
        uint256 hookFee = IERC20T(WETH).balanceOf(address(d.feeRouter)) - frBefore;
        assertGt(hookFee, 0, "hook fee taken in the unspecified (output) currency");
        emit log_named_decimal_uint("Squawk hook pool: WETH out for 1,000 USDG", outWeth, 18);
        emit log_named_decimal_uint("Squawk hook pool: hook fee (WETH) to fee router", hookFee, 18);
        // fee = 30 bps of the gross output (before the hook's cut)
        assertApproxEqRel(hookFee * 10_000, (outWeth + hookFee) * 30, 1e15);
        assertEq(d.feeRouter.liabilities(WETH), IERC20T(WETH).balanceOf(address(d.feeRouter)));

        bool attributed;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(d.hook) && logs[i].topics[0] == SquawkHook.SwapAttributed.selector) {
                attributed = true;
                assertEq(address(uint160(uint256(logs[i].topics[2]))), address(acct), "attribution account");
            }
        }
        assertTrue(attributed, "SwapAttributed emitted");

        // reverse: WETH → USDG; router fee is 0 on Squawk-hook pools
        vm.prank(alice);
        (uint256 outUsdg,) = acct.swap(_req(key, true, uint128(outWeth), 100), false);
        assertGt(outUsdg, 0);
        assertEq(IERC20T(WETH).balanceOf(address(acct)), 0);

        // router and hook hold nothing
        assertEq(IERC20T(USDG).balanceOf(address(d.router)), 0);
        assertEq(IERC20T(WETH).balanceOf(address(d.router)), 0);
        assertEq(IERC20T(USDG).balanceOf(address(d.hook)), 0);
        assertEq(IERC20T(WETH).balanceOf(address(d.hook)), 0);
    }

    /// Oracle-deviation guard on the real path: a 0-bps band must reject (fees + price impact make the effective
    /// price worse than the feed ratio).
    function test_fork_hookPoolOracleGuardRejects() public forkOnly {
        _deploy();
        PoolKey memory key = PoolKey(Currency.wrap(WETH), Currency.wrap(USDG), 3000, 60, IHooks(address(d.hook)));
        _asTimelock();
        d.registry.addPool(key, 0);
        IPoolManagerFull(PM).initialize(key, _sqrtPriceAtFeed());
        ForkLiquidityHelper lp = new ForkLiquidityHelper(IPoolManagerFull(PM));
        deal(WETH, address(lp), 5_000e18);
        deal(USDG, address(lp), 10_000_000e6);
        lp.add(key, -887_220, 887_220, 1e17); // ≈ $3.75M per side in range
        SquawkAccount acct = _account(alice);
        _fund(acct, alice, USDG, 10_000e6);
        vm.prank(alice);
        vm.expectPartialRevert(SquawkRouter.OracleDeviation.selector);
        acct.swap(_req(key, false, 1_000e6, 1), false);
    }

    // ------------------------------------------------------------------ existing third-party pool (V8)
    // Deepest hookless WETH/USDG pool in the V8 inventory at the pinned block (docs/verification.json):
    // poolId 0x84bd4e2d…cad0b6, fee 200 (0.02 %), tickSpacing 4, ≈ $160k in-range virtual depth, +28 bps vs feeds.
    // (Deeper ETH/USDG pools use native ETH, which SquawkRouter rejects by design.)
    uint24 constant EXT_FEE = 200;
    int24 constant EXT_TICK_SPACING = 4;
    bytes32 constant EXT_POOL_ID = 0x84bd4e2d8be11aeb0afc1195b38f587b61e90068548f1063fdbe448fb8cad0b6;

    function test_fork_swapExistingUsdgPool() public forkOnly {
        _deploy();
        PoolKey memory key = PoolKey(Currency.wrap(WETH), Currency.wrap(USDG), EXT_FEE, EXT_TICK_SPACING, IHooks(address(0)));
        assertEq(key.toId(), EXT_POOL_ID, "PoolKey reproduces the on-chain PoolId");
        assertGt(IStateView(STATE_VIEW).getLiquidity(key.toId()), 0, "pool liquid at pinned block");
        _asTimelock();
        d.registry.addPool(key, 0);

        SquawkAccount acct = _account(alice);
        _fund(acct, alice, USDG, 1_000e6);
        uint256 fr = IERC20T(USDG).balanceOf(address(d.feeRouter));
        vm.prank(alice);
        (uint256 outWeth,) = acct.swap(_req(key, false, 100e6, 150), false); // $100, 1.5% oracle band
        emit log_named_decimal_uint("existing WETH/USDG pool: WETH out for 100 USDG", outWeth, 18);
        assertGt(outWeth, 0);
        assertEq(IERC20T(WETH).balanceOf(address(acct)), outWeth);
        assertEq(IERC20T(USDG).balanceOf(address(d.feeRouter)) - fr, 100_000, "10 bps router fee on third-party pool");
        assertEq(IERC20T(USDG).balanceOf(address(d.router)), 0);
        assertEq(IERC20T(WETH).balanceOf(address(d.router)), 0);
    }

    // Deepest hookless stock pool in V8: SPY/USDG, poolId 0xfe2a80bb…26cd, fee 3000, tickSpacing 60, +13 bps vs feeds.
    address constant SPY = 0x117cc2133c37B721F49dE2A7a74833232B3B4C0C;
    address constant FEED_SPY = 0x319724394D3A0e3669269846abE664Cd621f9f6A;
    bytes32 constant SPY_POOL_ID = 0xfe2a80bb5618fd14984b92ca6d45bf5ba67443ddb1435e28b2e48df2fc1526cd;

    function test_fork_swapUsdgToStockToken() public forkOnly {
        _deploy();
        require(SPY < USDG, "ordering assumption");
        PoolKey memory key = PoolKey(Currency.wrap(SPY), Currency.wrap(USDG), 3000, 60, IHooks(address(0)));
        assertEq(key.toId(), SPY_POOL_ID, "PoolKey reproduces the on-chain PoolId");
        // stock token registered by address + fingerprint codehash; feed resolved by address (decimals 8 checked)
        _asTimelock();
        d.registry.addToken(SPY, 18, FEED_SPY, 4 days, SquawkRegistry.TokenRole.STOCK, 0, SPY.codehash);
        _asTimelock();
        d.registry.addPool(key, 0);
        SquawkAccount acct = _account(alice);
        _fund(acct, alice, USDG, 1_000e6);
        vm.prank(alice);
        (uint256 outSpy,) = acct.swap(_req(key, false, 200e6, 150), false); // USDG → SPY, 1.5 % band
        emit log_named_decimal_uint("SPY/USDG pool: SPY out for 200 USDG", outSpy, 18);
        assertGt(outSpy, 0);
        assertEq(IERC20T(SPY).balanceOf(address(acct)), outSpy);
        // and back
        vm.prank(alice);
        (uint256 outUsdg,) = acct.swap(_req(key, true, uint128(outSpy), 150), false);
        emit log_named_decimal_uint("SPY/USDG pool: USDG back after round trip", outUsdg, 6);
        assertGt(outUsdg, 190e6, "round trip loses only fees + impact");
        assertEq(IERC20T(SPY).balanceOf(address(d.router)), 0);
        assertEq(IERC20T(USDG).balanceOf(address(d.router)), 0);
    }
}
