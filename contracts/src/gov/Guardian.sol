// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SquawkRegistry} from "../core/SquawkRegistry.sol";

interface IHookPause {
    function setFeesPaused(bool p) external;
}

interface IFeeVoid {
    function voidCaller(bytes32 callId) external;
}

/// @title Guardian — pause-only powers (spec §7.4, §10.5). Cannot move funds, set prices or un-pause.
contract Guardian {
    address public immutable owner; // separate key set from the governor (a Safe in production)

    event GuardianAction(bytes4 indexed action, address indexed target, bytes32 ref);

    error NotOwner();

    constructor(address owner_) {
        owner = owner_;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function haltMarket(SquawkRegistry registry, bytes32 id) external onlyOwner {
        registry.setMarketState(id, SquawkRegistry.MarketState.HALTED);
        emit GuardianAction(this.haltMarket.selector, address(registry), id);
    }

    function closeOnlyMarket(SquawkRegistry registry, bytes32 id) external onlyOwner {
        registry.setMarketState(id, SquawkRegistry.MarketState.CLOSE_ONLY);
        emit GuardianAction(this.closeOnlyMarket.selector, address(registry), id);
    }

    function pauseToken(SquawkRegistry registry, address token) external onlyOwner {
        registry.setTokenPaused(token, true);
        emit GuardianAction(this.pauseToken.selector, address(registry), bytes32(uint256(uint160(token))));
    }

    function removePool(SquawkRegistry registry, bytes32 poolId) external onlyOwner {
        registry.removePool(poolId);
        emit GuardianAction(this.removePool.selector, address(registry), poolId);
    }

    function pauseHookFees(IHookPause hook) external onlyOwner {
        hook.setFeesPaused(true);
        emit GuardianAction(this.pauseHookFees.selector, address(hook), bytes32(0));
    }

    function voidCallerPayout(IFeeVoid feeRouter, bytes32 callId) external onlyOwner {
        feeRouter.voidCaller(callId);
        emit GuardianAction(this.voidCallerPayout.selector, address(feeRouter), callId);
    }
}
