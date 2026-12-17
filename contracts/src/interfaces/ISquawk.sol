// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ISquawkCallsView {
    function callerAccountOf(bytes32 callId) external view returns (address);
    function gangOwnerOfCall(bytes32 callId) external view returns (address);
    function callerExitedEarly(bytes32 callId) external view returns (bool);
    function hasCopied(bytes32 callId, address account) external view returns (bool);
}

interface ISquawkCallsHooks {
    function notifyPositionReduced(uint256 positionId) external;
}

interface ISquawkFeeRouter {
    function credit(uint8 bucket, address token, uint256 amount, bytes32 callId, bool isFade) external;
}

interface ISquawkAccountFactory {
    function isAccount(address) external view returns (bool);
}

interface ISquawkAccountOwner {
    function owner() external view returns (address);
}

interface ISquawkVault {
    function totalAssets() external view returns (uint256);
    function reserve(uint256 usdg) external;
    function release(uint256 usdg) external;
    function payPerps(uint256 usdg) external;
}
