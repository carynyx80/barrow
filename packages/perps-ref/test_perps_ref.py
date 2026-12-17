"""Self-checks for the reference (run: python3 -m pytest packages/perps-ref or python3 test_perps_ref.py)."""
from perps_ref import WAD, b0, quote, mark, mul_div

P = 4501117000000 * 10**10
D = 40_000_000 * WAD


def test_mark_at_zero_skew_is_index():
    assert abs(mark(P, D, 0) - P) <= 1


def test_round_trip_costs_only_dust():
    size = mul_div(100_000 * WAD, WAD, P)
    q1, _ = quote(P, D, 0, size)
    q2, _ = quote(P, D, size, -size)
    assert 0 <= q1 - q2 <= 3


def test_buy_more_expensive_than_index():
    size = mul_div(100_000 * WAD, WAD, P)
    _, fill = quote(P, D, 0, size)
    assert fill > P
    _, fill_s = quote(P, D, 0, -size)
    assert fill_s < P


if __name__ == "__main__":
    test_mark_at_zero_skew_is_index()
    test_round_trip_costs_only_dust()
    test_buy_more_expensive_than_index()
    print("ok")
