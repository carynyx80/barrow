// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {VammMath} from "../../src/perps/VammMath.sol";

contract VammHarness {
    function quote(uint256 p, uint256 d, int256 s, int256 delta) external pure returns (uint256, uint256) {
        return VammMath.quote(p, d, s, delta);
    }
}

contract VammMathTest is Test {
    uint256 constant P = 45_011.17e18;
    uint256 constant D = 40_000_000e18;
    VammHarness h = new VammHarness();

    function test_markAtZeroSkewIsIndex() public pure {
        uint256 m = VammMath.mark(P, D, 0);
        assertApproxEqAbs(m, P, 1);
    }

    function test_b0AndK() public pure {
        assertEq(VammMath.b0(P, D), D * 1e18 / P);
        assertEq(VammMath.kOf(P, D), D * D / P);
    }

    function test_buyAboveIndexSellBelow() public pure {
        int256 size = int256(uint256(100_000e18) * 1e18 / P);
        (, uint256 fb) = VammMath.quote(P, D, 0, size);
        (, uint256 fs) = VammMath.quote(P, D, 0, -size);
        assertGt(fb, P);
        assertLt(fs, P);
    }

    function test_skewReducingAlwaysPasses() public pure {
        uint256 b0 = VammMath.b0(P, D);
        int256 s = int256(b0 * 400 / 10_000); // far beyond bounds
        (bool ok,,) = VammMath.checkBounds(P, D, s, -int256(b0 / 1000), 200, 300);
        assertTrue(ok);
        (ok,,) = VammMath.checkBounds(P, D, s, int256(b0 / 1000), 200, 300);
        assertFalse(ok);
    }

    function test_depthExhaustedReverts() public {
        uint256 b0 = VammMath.b0(P, D);
        vm.expectRevert(VammMath.VammDepthExhausted.selector);
        h.quote(P, D, 0, int256(b0));
    }

    /// Round trip at unchanged index: cost − proceeds ≥ 0 and only rounding dust (path independent).
    function testFuzz_roundTripOnlyDust(uint256 usd, int256 skewBps, bool isLong) public pure {
        usd = bound(usd, 1e18, 500_000e18);
        skewBps = bound(skewBps, -150, 150);
        uint256 b0 = VammMath.b0(P, D);
        int256 s = int256(b0) * skewBps / 10_000;
        int256 size = int256(usd * 1e18 / P);
        int256 d1 = isLong ? size : -size;
        (uint256 q1,) = VammMath.quote(P, D, s, d1);
        (uint256 q2,) = VammMath.quote(P, D, s + d1, -d1);
        if (isLong) {
            assertGe(q1, q2);
            assertLe(q1 - q2, 3);
        } else {
            assertGe(q2, q1);
            assertLe(q2 - q1, 3);
        }
    }

    /// Larger buys pay a higher average fill (convexity), at any skew within bounds.
    function testFuzz_fillMonotonic(uint256 a, uint256 b, int256 skewBps) public pure {
        a = bound(a, 1e15, 1e20);
        b = bound(b, a + 1e12, 2e20);
        skewBps = bound(skewBps, -150, 150);
        int256 s = int256(VammMath.b0(P, D)) * skewBps / 10_000;
        (, uint256 fa) = VammMath.quote(P, D, s, int256(a));
        (, uint256 fb) = VammMath.quote(P, D, s, int256(b));
        assertGe(fb, fa);
    }

    /// PnL and funding round against the trader.
    function testFuzz_pnlSymmetry(uint256 size, uint256 entry, uint256 p) public pure {
        size = bound(size, 1, 1e24);
        entry = bound(entry, 1e18, 1e24);
        p = bound(p, 1e18, 1e24);
        int256 l = VammMath.pnlAtIndex(true, size, entry, p);
        int256 sh = VammMath.pnlAtIndex(false, size, entry, p);
        assertLe(l + sh, 0); // never both sides gaining from rounding
        assertGe(l + sh, -1);
    }

    function testFuzz_fundingClamp(int256 skewBps) public pure {
        skewBps = bound(skewBps, -190, 190);
        int256 s = int256(VammMath.b0(P, D)) * skewBps / 10_000;
        uint256 maxRate = 1e15 / uint256(3600);
        int256 r = VammMath.fundingRate(P, D, s, 1e18 / uint256(8 hours), maxRate);
        assertLe(r, int256(maxRate));
        assertGe(r, -int256(maxRate));
        if (skewBps > 0) assertGe(r, 0);
        if (skewBps < 0) assertLe(r, 0);
    }
}
