// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {VammMath} from "../../src/perps/VammMath.sol";
import {FullMath} from "../../src/lib/FullMath.sol";

/// @notice Cross-language lock: Python perps-ref (packages/perps-ref/kat/*.json) must match Solidity to the wei.
contract KatTest is Test {
    using FullMath for uint256;

    string constant DIR = "../packages/perps-ref/kat/";

    function _u(string memory j, string memory k) internal pure returns (uint256) {
        return vm.parseJsonUint(j, k);
    }

    function _i(string memory j, string memory k) internal pure returns (int256) {
        return vm.parseJsonInt(j, k);
    }

    function _b(string memory j, string memory k) internal pure returns (bool) {
        return vm.parseJsonBool(j, k);
    }

    function _k(string memory arr, uint256 i, string memory f) internal pure returns (string memory) {
        return string.concat(".", arr, "[", vm.toString(i), "].", f);
    }

    function test_kat_vammFills() public view {
        string memory j = vm.readFile(string.concat(DIR, "vamm.json"));
        uint256 p = _u(j, ".P");
        uint256 d = _u(j, ".D");
        assertEq(p, 45_011.17e18);
        assertEq(VammMath.b0(p, d), _u(j, ".B0"));
        uint256 skewBps = _u(j, ".maxSkewBps");
        uint256 premBps = _u(j, ".maxPremiumBps");
        uint256 n = _u(j, ".count");
        assertEq(n, 20);
        for (uint256 i; i < n; ++i) {
            int256 s = _i(j, _k("fills", i, "S"));
            int256 delta = _i(j, _k("fills", i, "delta"));
            (uint256 q, uint256 fill) = VammMath.quote(p, d, s, delta);
            assertEq(q, _u(j, _k("fills", i, "quote")), "quote");
            assertEq(fill, _u(j, _k("fills", i, "fill")), "fill");
            (bool ok, uint256 pm, uint256 prem) = VammMath.checkBounds(p, d, s, delta, skewBps, premBps);
            assertEq(pm, _u(j, _k("fills", i, "postMark")), "postMark");
            assertEq(prem, _u(j, _k("fills", i, "premiumBps")), "premium");
            assertEq(ok, _b(j, _k("fills", i, "accept")), "accept");
        }
    }

    function test_kat_roundTrips() public view {
        string memory j = vm.readFile(string.concat(DIR, "vamm.json"));
        uint256 p = _u(j, ".P");
        uint256 d = _u(j, ".D");
        uint256 fee = _u(j, ".openFeeBps");
        uint256 n = _u(j, ".tripCount");
        for (uint256 i; i < n; ++i) {
            int256 s = _i(j, _k("trips", i, "S"));
            bool isLong = _b(j, _k("trips", i, "isLong"));
            uint256 size = _u(j, _k("trips", i, "size"));
            int256 d1 = isLong ? int256(size) : -int256(size);
            (uint256 q1, uint256 f1) = VammMath.quote(p, d, s, d1);
            (uint256 q2,) = VammMath.quote(p, d, s + d1, -d1);
            assertEq(f1, _u(j, _k("trips", i, "entryFill")));
            assertEq(q2, _u(j, _k("trips", i, "exitQuote")));
            int256 pnl = isLong ? int256(q2) - int256(size.mulDivUp(f1, 1e18)) : int256(size.mulDiv(f1, 1e18)) - int256(q2);
            assertEq(pnl, _i(j, _k("trips", i, "pnl")));
            uint256 fees = q1.mulDivUp(fee, 10_000) + q2.mulDivUp(fee, 10_000);
            assertEq(fees, _u(j, _k("trips", i, "fees")));
            // round trip returns exactly −fees ± dust; dust is always towards the vault and bounded by
            // quote rounding (≤ 3 wei) + entry-fill rounding (≤ size/1e18 + 1 wei)
            assertLe(pnl, 0);
            assertGe(pnl, -int256(size / 1e18 + 4));
        }
    }

    function test_kat_funding() public view {
        string memory j = vm.readFile(string.concat(DIR, "funding.json"));
        uint256 p = _u(j, ".P");
        uint256 d = _u(j, ".D");
        uint256 k = _u(j, ".fundingK");
        uint256 mx = _u(j, ".maxRate");
        uint256 n = _u(j, ".count");
        for (uint256 c; c < n; ++c) {
            int256 s = _i(j, string.concat(".cases[", vm.toString(c), "].S"));
            int256 f;
            for (uint256 st; st < 3; ++st) {
                string memory base = string.concat(".cases[", vm.toString(c), "].steps[", vm.toString(st), "].");
                int256 r = VammMath.fundingRate(p, d, s, k, mx);
                assertEq(r, _i(j, string.concat(base, "rate")), "rate");
                f += r * int256(_u(j, string.concat(base, "dt")));
                assertEq(f, _i(j, string.concat(base, "F")), "F");
            }
            uint256 size = _u(j, _k("cases", c, "size"));
            uint256 entry = _u(j, _k("cases", c, "entry"));
            assertEq(VammMath.fundingOwed(true, size, entry, f), _i(j, _k("cases", c, "owedLong")));
            assertEq(VammMath.fundingOwed(false, size, entry, f), _i(j, _k("cases", c, "owedShort")));
        }
    }

    function test_kat_liquidationFlip() public view {
        string memory j = vm.readFile(string.concat(DIR, "liquidation.json"));
        uint256 n = _u(j, ".count");
        for (uint256 i; i < n; ++i) {
            bool isLong = _b(j, _k("cases", i, "isLong"));
            uint256 size = _u(j, _k("cases", i, "size"));
            uint256 entry = _u(j, _k("cases", i, "entry"));
            uint256 margin = _u(j, _k("cases", i, "margin"));
            uint256 mmr = _u(j, _k("cases", i, "mmrBps"));
            uint256 flip = _u(j, _k("cases", i, "flipPrice"));
            assertTrue(VammMath.isLiquidatable(isLong, size, entry, margin, 9 * margin, 0, flip, mmr), "at flip");
            uint256 nxt = isLong ? flip + 1 : flip - 1;
            assertFalse(VammMath.isLiquidatable(isLong, size, entry, margin, 9 * margin, 0, nxt, mmr), "past flip");
        }
    }

    function test_kat_profitCap() public view {
        string memory j = vm.readFile(string.concat(DIR, "profit_cap.json"));
        uint256 cap = _u(j, ".cap");
        uint256 entry = _u(j, ".entry");
        uint256 size = _u(j, ".size");
        assertEq(cap, 9 * _u(j, ".margin"));
        uint256 n = _u(j, ".count");
        for (uint256 i; i < n; ++i) {
            uint256 p = _u(j, _k("cases", i, "exitIndex"));
            int256 raw = VammMath.pnlAtIndex(true, size, entry, p);
            assertEq(raw, _i(j, _k("cases", i, "pnlRaw")));
            int256 capped = raw > int256(cap) ? int256(cap) : raw;
            assertEq(capped, _i(j, _k("cases", i, "pnlCapped")));
        }
    }
}
