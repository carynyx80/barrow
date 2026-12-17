// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {SquawkRegistry} from "../core/SquawkRegistry.sol";
import {SquawkOracle} from "../perps/SquawkOracle.sol";
import {SafeTransfer} from "../lib/SafeTransfer.sol";
import {FullMath} from "../lib/FullMath.sol";
import {ISquawkFeeRouter, ISquawkCallsView} from "../interfaces/ISquawk.sol";
import {
    IPoolManager,
    IUnlockCallback,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLib,
    Currency,
    HookFlags
} from "../interfaces/IV4.sol";

/// @notice Squawk swap request (spec §6.2). Exact-input, up to 3 hops.
struct SwapRequest {
    PoolKey[] path;
    bool[] zeroForOne;
    uint128 amountIn;
    uint128 minOut;
    uint64 deadline;
    bytes32 callId;
    bytes32 gangId;
    uint16 maxOracleDevBps; // 0 = no oracle check (then minOut from a fresh quote is the guard)
}

/// @title SquawkRouter — PoolManager.unlock + unlockCallback swap path (spec §6.2).
/// @notice Pulls input only from `msg.sender` (the payer) and sends output only to `msg.sender`.
/// Holds no funds between transactions. Rejects denied/non-allow-listed tokens, non-allow-listed pools,
/// expired deadlines and native ETH.
contract SquawkRouter is Governed, IUnlockCallback {
    using SafeTransfer for address;
    using FullMath for uint256;
    using BalanceDeltaLib for BalanceDelta;

    uint256 internal constant BPS = 10_000;

    IPoolManager public immutable poolManager;
    SquawkRegistry public immutable registry;
    SquawkOracle public immutable oracle;
    ISquawkFeeRouter public feeRouter;
    ISquawkCallsView public calls;
    address public squawkHook;

    uint16 public routerFeeBps = 10;
    uint16 public copyFeeBps = 10;

    event SwapRouted(
        address indexed payer,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 routerFee,
        uint256 copyFee,
        bytes32 indexed callId,
        bytes32 indexed gangId
    );

    error NotPoolManager();
    error Expired();
    error BadPath();
    error PoolNotAllowed();
    error TokenNotUsable(address token);
    error InsufficientOutput(uint256 out, uint256 minOut);
    error OracleDeviation(uint256 valueIn, uint256 valueOut);
    error ZeroAmount();

    constructor(
        address governor_,
        address guardian_,
        IPoolManager pm,
        SquawkRegistry registry_,
        SquawkOracle oracle_
    ) Governed(governor_, guardian_) {
        poolManager = pm;
        registry = registry_;
        oracle = oracle_;
    }

    function setWiring(ISquawkFeeRouter feeRouter_, ISquawkCallsView calls_, address hook_) external onlyGovernor {
        feeRouter = feeRouter_;
        calls = calls_;
        squawkHook = hook_;
    }

    function setFees(uint16 routerFee, uint16 copyFee) external onlyGovernor {
        _bound(routerFee, 0, 30);
        _bound(copyFee, 0, 25);
        routerFeeBps = routerFee;
        copyFeeBps = copyFee;
    }

    function _in(PoolKey calldata k, bool zfo) internal pure returns (address) {
        return Currency.unwrap(zfo ? k.currency0 : k.currency1);
    }

    function _out(PoolKey calldata k, bool zfo) internal pure returns (address) {
        return Currency.unwrap(zfo ? k.currency1 : k.currency0);
    }

    function _usable(address t) internal view {
        if (t == address(0) || !registry.isTokenUsable(t)) revert TokenNotUsable(t);
    }

    function swap(SwapRequest calldata r) external returns (uint256 amountOut) {
        if (block.timestamp > r.deadline) revert Expired();
        uint256 n = r.path.length;
        if (n == 0 || n > 3 || r.zeroForOne.length != n) revert BadPath();
        if (r.amountIn == 0) revert ZeroAmount();
        for (uint256 i; i < n; ++i) {
            if (!registry.isPoolAllowed(r.path[i])) revert PoolNotAllowed();
            _usable(Currency.unwrap(r.path[i].currency0));
            _usable(Currency.unwrap(r.path[i].currency1));
            if (i > 0 && _out(r.path[i - 1], r.zeroForOne[i - 1]) != _in(r.path[i], r.zeroForOne[i])) revert BadPath();
        }
        address tokenIn = _in(r.path[0], r.zeroForOne[0]);
        address tokenOut = _out(r.path[n - 1], r.zeroForOne[n - 1]);

        // fees on input, before the first hop (fees rounded up)
        uint256 routerFee =
            address(r.path[0].hooks) == squawkHook ? 0 : uint256(r.amountIn).mulDivUp(routerFeeBps, BPS);
        uint256 copyFee;
        if (r.callId != bytes32(0) && calls.hasCopied(r.callId, msg.sender)) {
            copyFee = uint256(r.amountIn).mulDivUp(copyFeeBps, BPS);
        }
        if (routerFee + copyFee >= r.amountIn) revert ZeroAmount();
        if (routerFee != 0) {
            tokenIn.safeTransferFrom(msg.sender, address(feeRouter), routerFee);
            feeRouter.credit(1, tokenIn, routerFee, r.callId, false);
        }
        if (copyFee != 0) {
            tokenIn.safeTransferFrom(msg.sender, address(feeRouter), copyFee);
            feeRouter.credit(2, tokenIn, copyFee, r.callId, false);
        }
        uint256 amt = r.amountIn - routerFee - copyFee;

        amountOut = abi.decode(
            poolManager.unlock(abi.encode(msg.sender, r.path, r.zeroForOne, amt, r.callId, r.gangId)), (uint256)
        );
        if (amountOut < r.minOut) revert InsufficientOutput(amountOut, r.minOut);
        if (r.maxOracleDevBps != 0) _oracleCheck(tokenIn, tokenOut, amt, amountOut, r.maxOracleDevBps);
        emit SwapRouted(msg.sender, tokenIn, tokenOut, r.amountIn, amountOut, routerFee, copyFee, r.callId, r.gangId);
    }

    /// @dev Reverts if the effective price is worse than the feed ratio by more than `devBps`.
    /// Requires feeds on both legs when a deviation bound is requested.
    function _oracleCheck(address tIn, address tOut, uint256 amtIn, uint256 amtOut, uint16 devBps) internal view {
        SquawkRegistry.TokenInfo memory a = registry.tokenInfo(tIn);
        SquawkRegistry.TokenInfo memory b = registry.tokenInfo(tOut);
        if (a.feed == address(0) || b.feed == address(0)) revert OracleDeviation(0, 0);
        (uint256 pIn,) = oracle.price(a.feed, a.maxAgeSec);
        (uint256 pOut,) = oracle.price(b.feed, b.maxAgeSec);
        uint256 vIn = amtIn.mulDiv(pIn, 10 ** a.decimals);
        uint256 vOut = amtOut.mulDiv(pOut, 10 ** b.decimals);
        if (vOut * BPS < vIn * (BPS - devBps)) revert OracleDeviation(vIn, vOut);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (address payer, PoolKey[] memory path, bool[] memory zfo, uint256 amt, bytes32 callId, bytes32 gangId) =
            abi.decode(data, (address, PoolKey[], bool[], uint256, bytes32, bytes32));
        bytes memory hookData = abi.encode(callId, gangId, payer);
        uint256 paidIn;
        for (uint256 i; i < path.length; ++i) {
            BalanceDelta d = poolManager.swap(
                path[i],
                SwapParams({
                    zeroForOne: zfo[i],
                    amountSpecified: -int256(amt),
                    sqrtPriceLimitX96: zfo[i] ? HookFlags.MIN_SQRT_PRICE + 1 : HookFlags.MAX_SQRT_PRICE - 1
                }),
                hookData
            );
            int128 inD = zfo[i] ? d.amount0() : d.amount1();
            int128 outD = zfo[i] ? d.amount1() : d.amount0();
            if (i == 0) paidIn = uint256(uint128(-inD));
            amt = uint256(uint128(outD));
        }
        // settle input from the payer straight into the PoolManager; take output straight to the payer
        Currency cin = zfo[0] ? path[0].currency0 : path[0].currency1;
        PoolKey memory last = path[path.length - 1];
        Currency cout = zfo[path.length - 1] ? last.currency1 : last.currency0;
        poolManager.sync(cin);
        Currency.unwrap(cin).safeTransferFrom(payer, address(poolManager), paidIn);
        poolManager.settle();
        poolManager.take(cout, payer, amt);
        return abi.encode(amt);
    }
}
