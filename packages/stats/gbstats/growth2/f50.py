"""Exact frequency-table quantiles, order-statistic bootstrap and paired delta method."""

from bisect import bisect_left
from itertools import accumulate
from math import ceil, sqrt
from random import Random


def estimate(d):
    bins = d["bins"]
    n = sum(t["frequency"] for t in bins)
    if n < 4 or n > 1_000_000_000:
        raise ValueError(
            "Study: Provide between four and one billion paired observations."
        )
    rng = Random(d["seed"])

    def index(k):
        rows = sorted((r[k], r["frequency"]) for r in bins)
        counts = list(accumulate(v for x, v in rows))
        return lambda rank: rows[bisect_left(counts, max(1, min(n, rank)))][0]

    value = index("value")
    den = index("denominator")

    def quantile(q):
        rank = ceil(n * q)
        # The kth order statistic of n independent uniforms is Beta(k,n+1-k).
        # Sampling it and inverting the empirical CDF avoids expanding the rows.
        boot = sorted(
            value(ceil(n * rng.betavariate(rank, n + 1 - rank))) for _ in range(1200)
        )
        return {"estimate": value(rank), "interval95": [boot[29], boot[1170]]}

    trim = int(n * d["trimPct"])

    def clip(v, lookup):
        return min(lookup(n - trim), max(lookup(1 + trim), v))

    pairs = [
        (clip(r["value"], value), clip(r["denominator"], den), r["frequency"])
        for r in bins
    ]
    a = sum(x * w for x, y, w in pairs) / n
    b = sum(y * w for x, y, w in pairs) / n
    cov = sum(w * (x - a) * (y - b) for x, y, w in pairs) / (n - 1)
    ratio = None
    if b > 1e-12:
        theta = a / b
        se = (
            sqrt(
                sum(w * ((x - a) - theta * (y - b)) ** 2 for x, y, w in pairs)
                / (n * (n - 1))
            )
            / b
        )
        ratio = {
            "estimate": theta,
            "standardError": se,
            "interval95": [theta - 1.96 * se, theta + 1.96 * se],
        }
    return {
        "rows": n,
        "p95": quantile(0.95),
        "p99": quantile(0.99),
        "winsorizedPerTail": trim,
        "covariance": cov,
        "ratio": ratio,
        "ratioStatus": "defined" if ratio is not None else "undefined denominator",
    }
