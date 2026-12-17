// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Clones — EIP-1167 minimal proxy via CREATE2 + address prediction.
library Clones {
    error CloneFailed();

    function cloneDeterministic(address impl, bytes32 salt) internal returns (address instance) {
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, 0x3d602d80600a3d3981f3363d3d373d3d3d363d73000000000000000000000000)
            mstore(add(ptr, 0x14), shl(0x60, impl))
            mstore(add(ptr, 0x28), 0x5af43d82803e903d91602b57fd5bf30000000000000000000000000000000000)
            instance := create2(0, ptr, 0x37, salt)
        }
        if (instance == address(0)) revert CloneFailed();
    }

    function initCodeHash(address impl) internal pure returns (bytes32 h) {
        h = keccak256(
            abi.encodePacked(
                hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", impl, hex"5af43d82803e903d91602b57fd5bf3"
            )
        );
    }

    function predict(address impl, bytes32 salt, address deployer) internal pure returns (address) {
        return address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), deployer, salt, initCodeHash(impl)))))
        );
    }
}
