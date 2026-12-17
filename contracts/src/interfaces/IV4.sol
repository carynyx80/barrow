// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Minimal, ABI-compatible subset of Uniswap v4-core types and interfaces.
/// Kept local so the build is self-contained (no v4-core dependency); layouts match
/// v4-core `PoolKey`, `IPoolManager.SwapParams`, `BalanceDelta`, `BeforeSwapDelta` and `Hooks` flags.
/// Fork tests against the real PoolManager on 4663 (V8/V9) are the compatibility proof (not run here).

type Currency is address;

type BalanceDelta is int256;

type BeforeSwapDelta is int256;

interface IHooks {}

struct PoolKey {
    Currency currency0;
    Currency currency1;
    uint24 fee;
    int24 tickSpacing;
    IHooks hooks;
}

struct SwapParams {
    bool zeroForOne;
    int256 amountSpecified; // < 0 exact input, > 0 exact output
    uint160 sqrtPriceLimitX96;
}

library BalanceDeltaLib {
    function amount0(BalanceDelta d) internal pure returns (int128 a) {
        assembly {
            a := sar(128, d)
        }
    }

    function amount1(BalanceDelta d) internal pure returns (int128 a) {
        assembly {
            a := signextend(15, d)
        }
    }

    function pack(int128 a0, int128 a1) internal pure returns (BalanceDelta d) {
        assembly {
            d := or(shl(128, a0), and(sub(shl(128, 1), 1), a1))
        }
    }
}

library CurrencyLib {
    function addr(Currency c) internal pure returns (address) {
        return Currency.unwrap(c);
    }

    function isNative(Currency c) internal pure returns (bool) {
        return Currency.unwrap(c) == address(0);
    }
}

library PoolIdLib {
    function toId(PoolKey memory key) internal pure returns (bytes32) {
        return keccak256(abi.encode(key));
    }
}

/// @notice Subset of v4 IPoolManager used by SquawkRouter / SquawkHook.
interface IPoolManager {
    function unlock(bytes calldata data) external returns (bytes memory);
    function swap(PoolKey memory key, SwapParams memory params, bytes calldata hookData)
        external
        returns (BalanceDelta swapDelta);
    function sync(Currency currency) external;
    function settle() external payable returns (uint256 paid);
    function take(Currency currency, address to, uint256 amount) external;
}

interface IUnlockCallback {
    function unlockCallback(bytes calldata data) external returns (bytes memory);
}

/// @notice v4 hook permission bits (lowest 14 bits of the hook address).
library HookFlags {
    uint160 internal constant BEFORE_INITIALIZE = 1 << 13;
    uint160 internal constant AFTER_INITIALIZE = 1 << 12;
    uint160 internal constant BEFORE_ADD_LIQUIDITY = 1 << 11;
    uint160 internal constant AFTER_ADD_LIQUIDITY = 1 << 10;
    uint160 internal constant BEFORE_REMOVE_LIQUIDITY = 1 << 9;
    uint160 internal constant AFTER_REMOVE_LIQUIDITY = 1 << 8;
    uint160 internal constant BEFORE_SWAP = 1 << 7;
    uint160 internal constant AFTER_SWAP = 1 << 6;
    uint160 internal constant BEFORE_DONATE = 1 << 5;
    uint160 internal constant AFTER_DONATE = 1 << 4;
    uint160 internal constant BEFORE_SWAP_RETURNS_DELTA = 1 << 3;
    uint160 internal constant AFTER_SWAP_RETURNS_DELTA = 1 << 2;
    uint160 internal constant AFTER_ADD_LIQUIDITY_RETURNS_DELTA = 1 << 1;
    uint160 internal constant AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA = 1 << 0;
    uint160 internal constant ALL_HOOK_MASK = (1 << 14) - 1;

    uint160 internal constant MIN_SQRT_PRICE = 4295128739;
    uint160 internal constant MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342;
}
