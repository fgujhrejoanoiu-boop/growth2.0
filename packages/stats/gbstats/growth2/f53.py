"""Weibull profile likelihood under right censoring and Kaplan-Meier estimates."""

from math import exp, log
from statistics import fmean


def weibull(times, events, horizon):
    if len(set(events)) < 2:
        return None
    logs = [log(t) for t in times]
    center = max(logs)
    avg = fmean(log(t) for t in events)

    def gradient(k):
        weights = [exp(k * (v - center)) for v in logs]
        return 1 / k + avg - sum(w * v for w, v in zip(weights, logs)) / sum(weights)

    lo, hi = 0.01, 100.0
    if gradient(lo) < 0 or gradient(hi) > 0:
        return None
    for _ in range(55):
        k = (lo + hi) / 2
        if gradient(k) > 0:
            lo = k
        else:
            hi = k
    k = (lo + hi) / 2
    log_scale = center + log(sum(exp(k * (t - center)) for t in logs) / len(events)) / k

    def survival(t):
        return exp(-exp(min(50, k * (log(t) - log_scale))))

    return k, exp(log_scale), survival


def estimate(d):
    horizon = d["horizonDays"]
    rows = d["accounts"]
    if len({r["accountId"] for r in rows}) != len(rows):
        raise ValueError("Study: A frozen cohort cannot repeat an account.")
    if any(r["value"] for r in rows if not r["converted"]):
        raise ValueError("Study: Censored accounts cannot have observed revenue.")
    times = [min(r["days"], horizon) for r in rows]
    converted = [r for r in rows if r["converted"] and r["days"] <= horizon]
    events = [r["days"] for r in converted]
    survival = 1.0
    for t in sorted(set(events)):
        survival *= 1 - events.count(t) / sum(v >= t for v in times)
    fit = weibull(times, events, horizon)
    revenue = sum(r["value"] for r in converted)
    projected = None
    model = None
    if fit:
        shape, scale, s = fit
        model = {"shape": shape, "scaleDays": scale, "conversion": 1 - s(horizon)}
        remaining = sum(
            1 - s(horizon) / max(s(r["days"]), 1e-300)
            for r in rows
            if not r["converted"] and r["days"] < horizon
        )
        projected = revenue + remaining * revenue / len(events)
    return {
        "observedRevenue": revenue,
        "projectedRevenue": projected,
        "eventWindow": d["windowVersion"],
        "events": len(events),
        "censored": len(rows) - len(events),
        "lateConversions": sum(r["converted"] and r["days"] > horizon for r in rows),
        "kaplanMeier": 1 - survival,
        "weibull": model,
        "supportedDays": max(times),
    }
