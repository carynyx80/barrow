"""Squawk perps reference implementation (integers only). Mirrors contracts/src/perps/VammMath.sol exactly.

Units: prices P USD*1e18 per base; sizes base*1e18; USD*1e18; depth D USD*1e18.
Rounding: B0, k floor; buy cost ceil; sell proceeds floor; buy fill ceil; sell fill floor; gains floor,
losses ceil; funding payments ceil, receipts floor; maintenance ceil; funding premium/rate truncate toward 0.
No floats anywhere.
"""

WAD = 10**18
BPS = 10_000


def mul_div(a: int, b: int, d: int) -> int:
    assert a >= 0 and b >= 0 and d > 0
    return a * b // d


def mul_div_up(a: int, b: int, d: int) -> int:
    assert a >= 0 and b >= 0 and d > 0
    return -((-a * b) // d)


def tdiv(a: int, b: int) -> int:
    """Solidity signed division: truncate toward zero."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def b0(p: int, d: int) -> int:
    return mul_div(d, WAD, p)


def k_of(p: int, d: int) -> int:
    return mul_div(d, d, p)


def vbase(b0_: int, s: int) -> int:
    b = b0_ - s
    if b <= 0:
        raise ValueError("VammDepthExhausted")
    return b


def quote(p: int, d: int, s: int, delta: int):
    """Returns (q, fill). q = cost (delta>0, ceil) or proceeds (delta<0, floor)."""
    if delta == 0:
        return 0, p
    b0_ = b0(p, d)
    k = k_of(p, d)
    b = vbase(b0_, s)
    if delta > 0:
        if delta >= b:
            raise ValueError("VammDepthExhausted")
        q = mul_div_up(k, WAD, b - delta) - mul_div(k, WAD, b)
        return q, mul_div_up(q, WAD, delta)
    a = -delta
    hi = mul_div(k, WAD, b)
    lo = mul_div_up(k, WAD, b + a)
    q = hi - lo if hi > lo else 0
    return q, mul_div(q, WAD, a)


def mark(p: int, d: int, s: int) -> int:
    b0_ = b0(p, d)
    b = vbase(b0_, s)
    return mul_div(mul_div(p, b0_, b), b0_, b)


def check_bounds(p, d, s, delta, max_skew_bps, max_premium_bps):
    s2 = s + delta
    pm = mark(p, d, s2)
    dev = abs(pm - p)
    prem = dev * BPS // p
    if abs(s2) <= abs(s):
        return True, pm, prem
    if abs(s2) * BPS > max_skew_bps * b0(p, d):
        return False, pm, prem
    if dev * BPS > max_premium_bps * p:
        return False, pm, prem
    return True, pm, prem


def funding_rate(p, d, s, funding_k, max_rate):
    m = mark(p, d, s)
    premium = tdiv((m - p) * WAD, p)
    rate = tdiv(premium * funding_k, WAD)
    return max(-max_rate, min(max_rate, rate))


def pnl_at_index(is_long, size, entry, p):
    if is_long:
        return mul_div(size, p - entry, WAD) if p >= entry else -mul_div_up(size, entry - p, WAD)
    return mul_div(size, entry - p, WAD) if entry >= p else -mul_div_up(size, p - entry, WAD)


def funding_owed(is_long, size, entry, dF):
    n = mul_div(size, entry, WAD)
    x = dF if is_long else -dF
    return mul_div_up(n, x, WAD) if x >= 0 else -mul_div(n, -x, WAD)


def maintenance(size, p, mmr_bps):
    return mul_div_up(mul_div_up(size, p, WAD), mmr_bps, BPS)


def equity(margin, pnl, cap, owed):
    return margin + min(pnl, cap) - owed


def is_liquidatable(is_long, size, entry, margin, cap, owed, p, mmr_bps):
    return equity(margin, pnl_at_index(is_long, size, entry, p), cap, owed) < maintenance(size, p, mmr_bps)


def liquidation_flip(is_long, size, entry, margin, cap, owed, mmr_bps, window=5000):
    """Long: largest P that is liquidatable (P+1 is not). Short: smallest P liquidatable (P-1 is not)."""
    n = size  # base*1e18
    if is_long:
        # margin + n(P-e)/1e18 - owed = n P mmr / 1e18  =>  P = (n e/1e18 - margin + owed) / (n/1e18 (1-mmr))
        est = (n * entry // WAD - margin + owed) * WAD * BPS // (n * (BPS - mmr_bps))
    else:
        est = (n * entry // WAD + margin - owed) * WAD * BPS // (n * (BPS + mmr_bps))
    lo, hi = max(1, est - window), est + window
    liq = [is_liquidatable(is_long, size, entry, margin, cap, owed, p, mmr_bps) for p in range(lo, hi + 1)]
    flips = [i for i in range(len(liq) - 1) if liq[i] != liq[i + 1]]
    assert flips, "no flip in window"
    if is_long:
        i = flips[-1]  # last True before a run of False
        assert liq[i] and not liq[i + 1] and not any(liq[i + 1:])
        return lo + i
    i = flips[0]
    assert (not liq[i]) and liq[i + 1] and not any(liq[: i + 1])
    return lo + i + 1
