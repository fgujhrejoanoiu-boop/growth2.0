"""Clipped policy evaluation with self-normalization and a distinct target prediction."""

from math import sqrt
from statistics import fmean, stdev


def estimate(d):
    rows = d["samples"]
    if len({r["decisionId"] for r in rows}) != len(rows):
        raise ValueError("Study: A logged decision may appear only once.")
    floor = d["propensityClip"]
    weights = [r["targetPropensity"] / max(floor, r["loggedPropensity"]) for r in rows]
    total = sum(weights)
    if not total:
        raise ValueError("Study: Target and logging policies have no observed overlap.")
    ips = [w * r["reward"] for w, r in zip(weights, rows)]
    dr = [
        r["targetPrediction"] + w * (r["reward"] - r["predictedReward"])
        for w, r in zip(weights, rows)
    ]
    se = stdev(dr) / sqrt(len(rows))
    mean = fmean(dr)
    return {
        "ips": fmean(ips),
        "snips": sum(ips) / total,
        "doublyRobust": mean,
        "drInterval95": [mean - 1.96 * se, mean + 1.96 * se],
        "effectiveSampleSize": total**2 / sum(w * w for w in weights),
        "clipped": sum(r["loggedPropensity"] < floor for r in rows),
        "maxWeight": max(weights),
        "overlap": sum(w > 0 for w in weights) / len(rows),
        "decisions": len(rows),
    }
