// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Governed} from "../gov/Governed.sol";
import {SquawkRegistry} from "../core/SquawkRegistry.sol";
import {FullMath} from "../lib/FullMath.sol";
import {ISquawkFeeRouter} from "../interfaces/ISquawk.sol";
import {
    IPoolManager,
    PoolKey,
    SwapParams,
    BalanceDelta,
    BalanceDeltaLib,
    BeforeSwapDelta,
    Currency,
    HookFlags,
    PoolIdLib
} from "../interfaces/IV4.sol";

/// @title SquawkHook — v4 hook for Squawk-seeded pools (spec §6.3, permissions V9).
/// @notice Permissions: beforeInitialize (registry-approved keys only), beforeSwap (read attribution hookData),
/// afterSwap (emit attribution), afterSwapReturnDelta (fee on the unspecified side, taken to SquawkFeeRouter).
/// The hook address must carry exactly these flag bits: it is mined with CREATE2 at deploy time
/// (see README "Hook address mining"). Holds no balances between transactions.
/// Note: with afterSwapReturnDelta the fee is in the *unspecified* currency (output for exact-input swaps);
/// it equals the quote asset (USDG) whenever USDG is the output leg.
contract SquawkHook is Governed {
    using FullMath for uint256;
    using BalanceDeltaLib for BalanceDelta;
    using PoolIdLib for PoolKey;

    uint160 public constant FLAGS = HookFlags.BEFORE_INITIALIZE | HookFlags.BEFORE_SWAP | HookFlags.AFTER_SWAP
        | HookFlags.AFTER_SWAP_RETURNS_DELTA;

    // transient slots for attribution between beforeSwap and afterSwap
    bytes32 internal constant T_CALL = keccak256("squawk.hook.callId");
    bytes32 internal constant T_GANG = keccak256("squawk.hook.gangId");
    bytes32 internal constant T_ACCT = keccak256("squawk.hook.account");

    IPoolManager public immutable poolManager;
    SquawkRegistry public immutable registry;
    ISquawkFeeRouter public immutable feeRouter;

    uint16 public hookFeeBps = 30;
    bool public feesPaused;

    event SwapAttributed(
        bytes32 indexed poolId,
        address indexed account,
        bytes32 indexed callId,
        bytes32 gangId,
        int128 amount0,
        int128 amount1,
        address feeToken,
        uint256 fee
    );
    event HookFeeSet(uint16 bps);
    event HookFeesPaused(bool paused);

    error NotPoolManager();
    error BadHookAddress();
    error PoolNotApproved();

    constructor(
        address governor_,
        address guardian_,
        IPoolManager pm,
        SquawkRegistry registry_,
        ISquawkFeeRouter feeRouter_
    ) Governed(governor_, guardian_) {
        if (uint160(address(this)) & HookFlags.ALL_HOOK_MASK != FLAGS) revert BadHookAddress();
        poolManager = pm;
        registry = registry_;
        feeRouter = feeRouter_;
    }

    modifier onlyPM() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    function setHookFeeBps(uint16 bps) external onlyGovernor {
        _bound(bps, 0, 100);
        hookFeeBps = bps;
        emit HookFeeSet(bps);
    }

    /// @notice Guardian may pause hook fees; only the governor un-pauses.
    function setFeesPaused(bool p) external {
        if (p) {
            if (msg.sender != guardian && msg.sender != governor) revert NotGuardian();
        } else if (msg.sender != governor) {
            revert NotGovernor();
        }
        feesPaused = p;
        emit HookFeesPaused(p);
    }

    function beforeInitialize(address, PoolKey calldata key, uint160) external view onlyPM returns (bytes4) {
        (bool allowed,) = registry.pools(key.toId());
        if (!allowed) revert PoolNotApproved();
        return this.beforeInitialize.selector;
    }

    function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata hookData)
        external
        onlyPM
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        bytes32 c;
        bytes32 g;
        bytes32 a;
        if (hookData.length >= 96) (c, g, a) = abi.decode(hookData, (bytes32, bytes32, bytes32));
        bytes32 tc = T_CALL;
        bytes32 tg = T_GANG;
        bytes32 ta = T_ACCT;
        assembly {
            tstore(tc, c)
            tstore(tg, g)
            tstore(ta, a)
        }
        return (this.beforeSwap.selector, BeforeSwapDelta.wrap(0), 0);
    }

    function afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        external
        onlyPM
        returns (bytes4, int128)
    {
        bool exactIn = params.amountSpecified < 0;
        // unspecified currency: output for exact-in, input for exact-out
        bool unspecIs1 = exactIn == params.zeroForOne;
        Currency cur = unspecIs1 ? key.currency1 : key.currency0;
        int128 raw = unspecIs1 ? delta.amount1() : delta.amount0();
        uint256 amt = raw < 0 ? uint256(uint128(-raw)) : uint256(uint128(raw));
        uint256 fee = feesPaused ? 0 : amt.mulDiv(hookFeeBps, 10_000);

        bytes32 c;
        bytes32 g;
        bytes32 a;
        bytes32 tc = T_CALL;
        bytes32 tg = T_GANG;
        bytes32 ta = T_ACCT;
        assembly {
            c := tload(tc)
            g := tload(tg)
            a := tload(ta)
            tstore(tc, 0)
            tstore(tg, 0)
            tstore(ta, 0)
        }
        if (fee != 0) {
            poolManager.take(cur, address(feeRouter), fee);
            feeRouter.credit(1, Currency.unwrap(cur), fee, c, false);
        }
        emit SwapAttributed(
            key.toId(), address(uint160(uint256(a))), c, g, delta.amount0(), delta.amount1(), Currency.unwrap(cur), fee
        );
        return (this.afterSwap.selector, int128(int256(fee)));
    }
}
