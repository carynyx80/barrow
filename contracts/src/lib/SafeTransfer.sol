// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title SafeTransfer — tolerant of tokens that return no bool (USDT-style).
library SafeTransfer {
    error TransferFailed();
    error ApproveFailed();

    function safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool))) || token.code.length == 0) revert TransferFailed();
    }

    function safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool))) || token.code.length == 0) revert TransferFailed();
    }

    /// @dev Sets allowance; resets to 0 first for tokens that require it.
    function safeApprove(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x095ea7b3, spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) {
            (ok, data) = token.call(abi.encodeWithSelector(0x095ea7b3, spender, 0));
            if (!ok) revert ApproveFailed();
            (ok, data) = token.call(abi.encodeWithSelector(0x095ea7b3, spender, amount));
            if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert ApproveFailed();
        }
    }
}
