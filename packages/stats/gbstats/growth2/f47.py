"""Synthetic difference in differences with nonnegative unit and time weights."""

from math import sqrt
from statistics import fmean


def _simplex(x):
    ordered = sorted(x, reverse=True)
    total = 0.0
    threshold = 0.0
    for i, v in enumerate(ordered, 1):
        total += v
        if v > (total - 1) / i:
            threshold = (total - 1) / i
    return [max(0.0, v - threshold) for v in x]


def _fit(rows, target):
    n = len(rows[0])
    scale = max(
        1.0, max(abs(x) for x in target), max(abs(x) for row in rows for x in row)
    )
    scaled = [[x / scale for x in r] for r in rows]
    w = [1.0 / n] * n
    step = 1.0 / (sum(x * x for row in scaled for x in row) + 1e-6)
    for _ in range(360):
        residual = [
            sum(a * b for a, b in zip(r, w)) - y / scale for r, y in zip(scaled, target)
        ]
        updated = _simplex(
            [
                v - step * (sum(x * e for x, e in zip(col, residual)) + 1e-6 * v)
                for col, v in zip(zip(*scaled), w)
            ]
        )
        if max(abs(a - b) for a, b in zip(w, updated)) < 1e-9:
            return updated
        w = updated
    return w


def estimate(d):
    donors = d["donors"]
    if len({r["region"] for r in donors} | {d["treatedRegion"]}) != len(donors) + 1:
        raise ValueError(
            "Study: The treated region cannot be a donor. Use unique regions."
        )
    if len(d["pre"]) < 8 or any(
        len(r[k]) != len(d[k]) for r in donors for k in ["pre", "post"]
    ):
        raise ValueError("Study: Align all weeks and supply eight or more pre-periods.")
    pre = [r["pre"] for r in donors]
    w = _fit(list(zip(*pre)), d["pre"])
    time = _fit(pre, [fmean(r["post"]) for r in donors])

    def gaps(k):
        return [
            value - sum(weight * r[k][i] for weight, r in zip(w, donors))
            for i, value in enumerate(d[k])
        ]

    before = gaps("pre")
    scale = fmean(abs(x) for x in d["pre"])
    if scale <= 1e-10:
        raise ValueError("Study: Cannot normalize a zero baseline.")
    rmse = 100 * sqrt(fmean(x * x for x in before)) / scale
    gap = fmean(gaps("post")) - sum(x * y for x, y in zip(time, before))
    return {
        "suitable": rmse < 2,
        "preRmsePercent": rmse,
        "effect": gap if rmse < 2 else None,
        "weights": [
            {"region": r["region"], "weight": weight} for weight, r in zip(w, donors)
        ],
        "timeWeights": time,
        "preWeeks": len(before),
    }
