// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Governed — governor (timelocked SquawkGovernor in production) + guardian (pause only).
abstract contract Governed {
    address public governor;
    address public guardian;

    event GovernorChanged(address indexed previous, address indexed next);
    event GuardianChanged(address indexed previous, address indexed next);

    error NotGovernor();
    error NotGuardian();
    error ZeroAddress();
    error OutOfBounds();

    constructor(address governor_, address guardian_) {
        if (governor_ == address(0)) revert ZeroAddress();
        governor = governor_;
        guardian = guardian_;
    }

    modifier onlyGovernor() {
        if (msg.sender != governor) revert NotGovernor();
        _;
    }

    /// @dev Guardian may pause; governor may also pause (but never unpause via guardian).
    modifier onlyGuardianOrGovernor() {
        if (msg.sender != guardian && msg.sender != governor) revert NotGuardian();
        _;
    }

    function setGovernor(address next) external onlyGovernor {
        if (next == address(0)) revert ZeroAddress();
        emit GovernorChanged(governor, next);
        governor = next;
    }

    function setGuardian(address next) external onlyGovernor {
        emit GuardianChanged(guardian, next);
        guardian = next;
    }

    function _bound(uint256 v, uint256 lo, uint256 hi) internal pure {
        if (v < lo || v > hi) revert OutOfBounds();
    }
}
