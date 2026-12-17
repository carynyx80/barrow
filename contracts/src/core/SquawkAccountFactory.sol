// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Clones} from "../lib/Clones.sol";

interface IAccountInit {
    function initialize(address owner) external;
}

/// @title SquawkAccountFactory — CREATE2 EIP-1167 clones of SquawkAccount (spec §4.1).
/// @notice Has no power over accounts after creation. The implementation is set exactly once by the deployer
/// (the account implementation's immutables need this factory's address first).
contract SquawkAccountFactory {
    address public implementation;
    address public immutable deployer;
    mapping(address => bool) public isAccount;

    event AccountCreated(address indexed account, address indexed owner, uint256 salt);

    error AlreadyInitialised();
    error NotDeployer();
    error NoImplementation();
    error ZeroOwner();

    constructor() {
        deployer = msg.sender;
    }

    function initImplementation(address impl) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (implementation != address(0)) revert AlreadyInitialised();
        implementation = impl;
    }

    function _salt(address owner, uint256 salt) internal pure returns (bytes32) {
        return keccak256(abi.encode(owner, salt));
    }

    function predict(address owner, uint256 salt) public view returns (address) {
        return Clones.predict(implementation, _salt(owner, salt), address(this));
    }

    /// @notice Anyone may create the account for `owner`; ownership is fixed to `owner` forever.
    function create(address owner, uint256 salt) external returns (address account) {
        if (implementation == address(0)) revert NoImplementation();
        if (owner == address(0)) revert ZeroOwner();
        account = Clones.cloneDeterministic(implementation, _salt(owner, salt));
        IAccountInit(account).initialize(owner);
        isAccount[account] = true;
        emit AccountCreated(account, owner, salt);
    }
}
