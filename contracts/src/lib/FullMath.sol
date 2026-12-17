// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title FullMath — 512-bit mulDiv (floor and ceil).
/// @notice Classic Remco Bloemen algorithm. Reverts on overflow of the result or division by zero.
library FullMath {
    error MulDivOverflow();

    /// @dev floor(a*b/d)
    function mulDiv(uint256 a, uint256 b, uint256 d) internal pure returns (uint256 result) {
        unchecked {
            uint256 prod0;
            uint256 prod1;
            assembly {
                let mm := mulmod(a, b, not(0))
                prod0 := mul(a, b)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }
            if (prod1 == 0) {
                if (d == 0) revert MulDivOverflow();
                assembly {
                    result := div(prod0, d)
                }
                return result;
            }
            if (d <= prod1) revert MulDivOverflow();
            uint256 remainder;
            assembly {
                remainder := mulmod(a, b, d)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }
            uint256 twos = d & (~d + 1);
            assembly {
                d := div(d, twos)
                prod0 := div(prod0, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;
            uint256 inv = (3 * d) ^ 2;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            result = prod0 * inv;
        }
    }

    /// @dev ceil(a*b/d)
    function mulDivUp(uint256 a, uint256 b, uint256 d) internal pure returns (uint256 result) {
        result = mulDiv(a, b, d);
        if (mulmod(a, b, d) != 0) {
            if (result == type(uint256).max) revert MulDivOverflow();
            unchecked {
                ++result;
            }
        }
    }

    function divUp(uint256 a, uint256 d) internal pure returns (uint256) {
        if (d == 0) revert MulDivOverflow();
        return a == 0 ? 0 : (a - 1) / d + 1;
    }
}
