// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {FullMath} from "../lib/FullMath.sol";

/// @title VammMath — oracle-anchored constant-product vAMM, exactly per spec §7.2.
/// @notice Units: prices P USD×1e18 per 1 base; sizes base×1e18; USD amounts ×1e18; D (depth) USD×1e18.
///   B0 = D/P, k = D²/P, B = B0 − S, quote(Δ) = k/(B−Δ) − k/B, fill = quote/Δ, mark M = P·(B0/B)².
/// Rounding (all documented, all against the trader / towards the vault):
///   B0, k: floor. Buy cost (Δ>0): up. Sell proceeds (Δ<0): down. Buy fill: up; sell fill: down.
///   Index PnL: gains floor, losses ceil. Funding owed: payments ceil, receipts floor. Maintenance: ceil.
///   Funding premium/rate: signed truncation toward zero (Solidity `/` semantics; Python twin uses tdiv).
/// Locked by perps-ref KAT vectors (packages/perps-ref/kat/*.json).
library VammMath {
    using FullMath for uint256;

    uint256 internal constant WAD = 1e18;
    uint256 internal constant BPS = 10_000;

    error VammDepthExhausted();

    function b0(uint256 p, uint256 d) internal pure returns (uint256) {
        return d.mulDiv(WAD, p);
    }

    function kOf(uint256 p, uint256 d) internal pure returns (uint256) {
        return d.mulDiv(d, p);
    }

    function vbase(uint256 b0_, int256 s) internal pure returns (uint256) {
        int256 b = int256(b0_) - s;
        if (b <= 0) revert VammDepthExhausted();
        return uint256(b);
    }

    /// @return q USD×1e18: cost when delta > 0 (ceil), proceeds when delta < 0 (floor)
    /// @return fill average fill price (buy: ceil, sell: floor)
    function quote(uint256 p, uint256 d, int256 s, int256 delta) internal pure returns (uint256 q, uint256 fill) {
        if (delta == 0) return (0, p);
        uint256 b0_ = b0(p, d);
        uint256 k = kOf(p, d);
        uint256 b = vbase(b0_, s);
        if (delta > 0) {
            uint256 a = uint256(delta);
            if (a >= b) revert VammDepthExhausted();
            q = k.mulDivUp(WAD, b - a) - k.mulDiv(WAD, b);
            fill = q.mulDivUp(WAD, a);
        } else {
            uint256 a = uint256(-delta);
            uint256 hi = k.mulDiv(WAD, b);
            uint256 lo = k.mulDivUp(WAD, b + a);
            q = hi > lo ? hi - lo : 0;
            fill = q.mulDiv(WAD, a);
        }
    }

    /// @notice Mark M = P·(B0/B)² at skew s (floor).
    function mark(uint256 p, uint256 d, int256 s) internal pure returns (uint256) {
        uint256 b0_ = b0(p, d);
        uint256 b = vbase(b0_, s);
        return p.mulDiv(b0_, b).mulDiv(b0_, b);
    }

    function abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }

    /// @notice Bounds check for a trade moving skew s → s + delta. Skew-reducing trades always pass.
    /// @return ok whether the trade is accepted
    /// @return postMark mark after the trade
    /// @return premiumBps |M − P|/P in bps (floor), informational
    function checkBounds(uint256 p, uint256 d, int256 s, int256 delta, uint256 maxSkewBps, uint256 maxPremiumBps)
        internal
        pure
        returns (bool ok, uint256 postMark, uint256 premiumBps)
    {
        int256 s2 = s + delta;
        postMark = mark(p, d, s2);
        uint256 dev = postMark > p ? postMark - p : p - postMark;
        premiumBps = dev * BPS / p;
        if (abs(s2) <= abs(s)) return (true, postMark, premiumBps);
        uint256 b0_ = b0(p, d);
        if (abs(s2) * BPS > maxSkewBps * b0_) return (false, postMark, premiumBps);
        if (dev * BPS > maxPremiumBps * p) return (false, postMark, premiumBps);
        ok = true;
    }

    /// @notice Funding rate per second (×1e18 fraction) = clamp(fundingK × (M − P)/P, ±maxRate).
    function fundingRate(uint256 p, uint256 d, int256 s, uint256 fundingK, uint256 maxRate)
        internal
        pure
        returns (int256 rate)
    {
        int256 m = int256(mark(p, d, s));
        int256 premium = (m - int256(p)) * int256(WAD) / int256(p);
        rate = premium * int256(fundingK) / int256(WAD);
        if (rate > int256(maxRate)) rate = int256(maxRate);
        if (rate < -int256(maxRate)) rate = -int256(maxRate);
    }

    /// @notice Unrealised PnL at index (gains floor, losses ceil).
    function pnlAtIndex(bool isLong, uint256 size, uint256 entry, uint256 p) internal pure returns (int256) {
        if (isLong) {
            return p >= entry ? int256(size.mulDiv(p - entry, WAD)) : -int256(size.mulDivUp(entry - p, WAD));
        }
        return entry >= p ? int256(size.mulDiv(entry - p, WAD)) : -int256(size.mulDivUp(p - entry, WAD));
    }

    /// @notice Funding owed by the position (positive = trader pays): size × P_entry × (F_now − F_entry).
    function fundingOwed(bool isLong, uint256 size, uint256 entry, int256 dF) internal pure returns (int256) {
        uint256 n = size.mulDiv(entry, WAD);
        int256 x = isLong ? dF : -dF;
        return x >= 0 ? int256(n.mulDivUp(uint256(x), WAD)) : -int256(n.mulDiv(uint256(-x), WAD));
    }

    function maintenance(uint256 size, uint256 p, uint256 mmrBps) internal pure returns (uint256) {
        return size.mulDivUp(p, WAD).mulDivUp(mmrBps, BPS);
    }

    /// @notice equity = margin + min(pnl, cap) − funding owed.
    function equity(uint256 marginUsd, int256 pnl, uint256 cap, int256 owed) internal pure returns (int256) {
        if (pnl > int256(cap)) pnl = int256(cap);
        return int256(marginUsd) + pnl - owed;
    }

    function isLiquidatable(
        bool isLong,
        uint256 size,
        uint256 entry,
        uint256 marginUsd,
        uint256 cap,
        int256 owed,
        uint256 p,
        uint256 mmrBps
    ) internal pure returns (bool) {
        int256 eq = equity(marginUsd, pnlAtIndex(isLong, size, entry, p), cap, owed);
        return eq < int256(maintenance(size, p, mmrBps));
    }
}
