"""Generate known-answer test vectors (spec §11) into ./kat/*.json. Integers are emitted as decimal strings."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from perps_ref import (  # noqa: E402
    WAD, BPS, b0, quote, check_bounds, funding_rate, funding_owed, pnl_at_index, is_liquidatable,
    liquidation_flip, mul_div, mul_div_up,
)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kat")

P_BTC = 4501117000000 * 10**10  # feed answer 45,011.17000000 (8 dec) × 1e10
D_BTC = 40_000_000 * WAD
MAX_SKEW_BPS = 200
MAX_PREMIUM_BPS = 300
OPEN_FEE_BPS = 6
FUNDING_K = WAD // (8 * 3600)
MAX_FUNDING = 10**15 // 3600


def s(x):
    return str(x)


def dump(name, obj):
    with open(os.path.join(OUT, name), "w") as f:
        json.dump(obj, f, indent=2)
        f.write("\n")


def vamm():
    B0 = b0(P_BTC, D_BTC)
    one_m = mul_div(1_000_000 * WAD, WAD, P_BTC)
    skews = [-(B0 * 199 // 10_000), -one_m, 0, one_m, B0 * 199 // 10_000]
    deltas_usd = [10, 1_000, 100_000, -100_000]
    vecs = []
    for sk in skews:
        for du in deltas_usd:
            size = mul_div(abs(du) * WAD, WAD, P_BTC)
            delta = size if du > 0 else -size
            q, fill = quote(P_BTC, D_BTC, sk, delta)
            ok, pm, prem = check_bounds(P_BTC, D_BTC, sk, delta, MAX_SKEW_BPS, MAX_PREMIUM_BPS)
            vecs.append({"S": s(sk), "delta": s(delta), "deltaUsd": s(du), "quote": s(q), "fill": s(fill),
                         "postMark": s(pm), "premiumBps": s(prem), "accept": ok})
    # round trips at unchanged index: open Δ then close −Δ
    trips = []
    for sk in [0, one_m, -one_m]:
        for du in [1_000, 100_000]:
            for is_long in (True, False):
                size = mul_div(du * WAD, WAD, P_BTC)
                d1 = size if is_long else -size
                q1, f1 = quote(P_BTC, D_BTC, sk, d1)
                q2, f2 = quote(P_BTC, D_BTC, sk + d1, -d1)
                # realised pnl exactly as SquawkPerps._decrease: long = proceeds − ceil(size·entry); short mirror
                if is_long:
                    pnl = q2 - mul_div_up(size, f1, WAD)
                else:
                    pnl = mul_div(size, f1, WAD) - q2
                fees = mul_div_up(q1, OPEN_FEE_BPS, BPS) + mul_div_up(q2, OPEN_FEE_BPS, BPS)
                trips.append({"S": s(sk), "isLong": is_long, "size": s(size), "entryFill": s(f1),
                              "exitQuote": s(q2), "pnl": s(pnl), "fees": s(fees), "net": s(pnl - fees)})
    dump("vamm.json", {"P": s(P_BTC), "D": s(D_BTC), "B0": s(B0), "maxSkewBps": s(MAX_SKEW_BPS),
                       "maxPremiumBps": s(MAX_PREMIUM_BPS), "openFeeBps": s(OPEN_FEE_BPS),
                       "count": len(vecs), "fills": vecs, "tripCount": len(trips), "trips": trips})


def funding():
    B0 = b0(P_BTC, D_BTC)
    cases = []
    for frac in (20, 100, -20):  # S = frac/10000 × B0 (0.2 %, 1 % clamped, −0.2 %)
        sk = B0 * frac // 10_000 if frac > 0 else -(B0 * -frac // 10_000)
        dts = [3600, 7200, 18000]  # 3 interactions over 8 h
        F = 0
        steps = []
        for dt in dts:
            r = funding_rate(P_BTC, D_BTC, sk, FUNDING_K, MAX_FUNDING)
            F += r * dt
            steps.append({"dt": s(dt), "rate": s(r), "F": s(F)})
        size = mul_div(10_000 * WAD, WAD, P_BTC)
        cases.append({"S": s(sk), "steps": steps, "size": s(size), "entry": s(P_BTC),
                      "owedLong": s(funding_owed(True, size, P_BTC, F)),
                      "owedShort": s(funding_owed(False, size, P_BTC, F))})
    dump("funding.json", {"P": s(P_BTC), "D": s(D_BTC), "fundingK": s(FUNDING_K), "maxRate": s(MAX_FUNDING),
                          "count": len(cases), "cases": cases})


def liquidation():
    cases = []
    margin = 1_000 * WAD
    cap = 9 * margin
    for kind, mmr, lev in (("CRYPTO", 250, 10), ("EQUITY", 1000, 3), ("ETF", 1000, 3)):
        for is_long in (True, False):
            entry = P_BTC + (10**18 if is_long else -10**18) * 7  # a fill slightly off index
            size = mul_div(margin * lev, WAD, entry)
            flip = liquidation_flip(is_long, size, entry, margin, cap, 0, mmr)
            assert is_liquidatable(is_long, size, entry, margin, cap, 0, flip, mmr)
            nxt = flip + 1 if is_long else flip - 1
            assert not is_liquidatable(is_long, size, entry, margin, cap, 0, nxt, mmr)
            cases.append({"kind": kind, "isLong": is_long, "size": s(size), "entry": s(entry), "margin": s(margin),
                          "mmrBps": s(mmr), "flipPrice": s(flip)})
    dump("liquidation.json", {"count": len(cases), "cases": cases})


def profit_cap():
    margin = 1_000 * WAD
    cap = 9 * margin
    entry = P_BTC
    size = mul_div(10_000 * WAD, WAD, entry)  # 10x
    cases = []
    for move_bps in (5_000, 9_000, 20_000):  # +50 %, +90 %, +200 %
        p = entry * (BPS + move_bps) // BPS
        raw = pnl_at_index(True, size, entry, p)
        cases.append({"exitIndex": s(p), "pnlRaw": s(raw), "pnlCapped": s(min(raw, cap))})
    dump("profit_cap.json", {"margin": s(margin), "cap": s(cap), "entry": s(entry), "size": s(size),
                             "count": len(cases), "cases": cases})


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    vamm()
    funding()
    liquidation()
    profit_cap()
    print("KAT written to", OUT)
