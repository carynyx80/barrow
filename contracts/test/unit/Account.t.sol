// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "../Base.t.sol";
import {SquawkAccount} from "../../src/core/SquawkAccount.sol";
import {SquawkAccountFactory} from "../../src/core/SquawkAccountFactory.sol";
import {MockERC20} from "../mocks/Mocks.sol";

contract AccountTest is Base {
    function test_predictMatchesCreate() public {
        address carol = makeAddr("carol");
        address predicted = factory.predict(carol, 7);
        address got = factory.create(carol, 7);
        assertEq(predicted, got);
        assertEq(SquawkAccount(got).owner(), carol);
        assertTrue(factory.isAccount(got));
    }

    function test_cannotCreateTwice() public {
        vm.expectRevert();
        factory.create(alice, 0);
    }

    function test_initializeOnce() public {
        vm.expectRevert(SquawkAccount.NotFactory.selector);
        aliceAcct.initialize(bob);
        vm.prank(address(factory));
        vm.expectRevert(SquawkAccount.AlreadyInitialised.selector);
        aliceAcct.initialize(bob);
    }

    function test_withdrawGoesToOwner() public {
        uint256 before = usdg.balanceOf(alice);
        vm.prank(alice);
        aliceAcct.withdraw(address(usdg), 1_000e6);
        assertEq(usdg.balanceOf(alice), before + 1_000e6);
    }

    function testFuzz_withdrawByNonOwnerReverts(address caller) public {
        vm.assume(caller != alice);
        vm.prank(caller);
        vm.expectRevert(SquawkAccount.NotOwner.selector);
        aliceAcct.withdraw(address(usdg), 1);
        vm.prank(caller);
        vm.expectRevert(SquawkAccount.NotOwner.selector);
        aliceAcct.withdrawTo(address(usdg), 1, caller);
    }

    function test_sessionManagerCannotWithdraw() public {
        vm.prank(alice);
        aliceAcct.setSessionManagerApproval(true);
        vm.prank(address(sessions));
        vm.expectRevert(SquawkAccount.NotOwner.selector);
        aliceAcct.withdraw(address(usdg), 1);
        vm.prank(address(sessions));
        vm.expectRevert(SquawkAccount.NotOwner.selector);
        aliceAcct.withdrawTo(address(usdg), 1, address(sessions));
    }

    function test_noGenericExecute() public {
        // execute(address,bytes) / execute(address,uint256,bytes) selectors do not exist
        (bool ok,) = address(aliceAcct).call(abi.encodeWithSignature("execute(address,bytes)", address(usdg), ""));
        assertFalse(ok);
        (ok,) = address(aliceAcct).call(
            abi.encodeWithSignature("execute(address,uint256,bytes)", address(usdg), 0, "")
        );
        assertFalse(ok);
    }

    function test_depositRejectsUnknownAndDeniedTokens() public {
        MockERC20 junk = new MockERC20("Junk", "J", 18);
        vm.expectRevert(SquawkAccount.TokenNotUsable.selector);
        aliceAcct.deposit(address(junk), 1);
        vm.expectRevert(SquawkAccount.TokenNotUsable.selector);
        aliceAcct.deposit(0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101, 1);
    }

    function test_tradeFunctionsRequireOwnerOrApprovedSession() public {
        vm.expectRevert(SquawkAccount.NotAuthorised.selector);
        aliceAcct.perpOpen(_op(BTC, true, 100e6, 500e18), false, bytes32(0));
        // session manager without the owner's master switch
        vm.prank(address(sessions));
        vm.expectRevert(SquawkAccount.NotAuthorised.selector);
        aliceAcct.perpOpen(_op(BTC, true, 100e6, 500e18), false, bytes32(0));
    }

    function test_implementationLocked() public {
        SquawkAccount impl = SquawkAccount(factory.implementation());
        assertEq(impl.owner(), address(0xdead));
    }
}
