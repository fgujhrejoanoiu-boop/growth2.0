"""Surface-specific empirical Bayes via random-effects meta-analysis."""

from math import sqrt


def estimate(d):
    target = d["target"]
    keys = {r["experimentKey"] for r in d["history"]}
    if len(keys) != len(d["history"]) or target["experimentKey"] in keys:
        raise ValueError(
            "Study: Training experiments must be distinct and exclude the target."
        )
    history = [r for r in d["history"] if r["surfaceKey"] == d["surfaceKey"]]
    n = len(history)
    if n < 3:
        raise ValueError("Study: Supply at least three prior studies on this surface.")

    def pool(tau):
        w = [1 / (r["variance"] + tau) for r in history]
        return sum(a * r["lift"] for a, r in zip(w, history)) / sum(w), w

    mean, weights = pool(0)
    q = sum(a * (r["lift"] - mean) ** 2 for a, r in zip(weights, history))
    c = sum(weights) - sum(w * w for w in weights) / sum(weights)
    if c <= 0:
        raise ValueError("Study: Variance estimates are ill-conditioned.")
    tau = max(0, (q - n + 1) / c)
    mu, w = pool(tau)
    prior = tau + 1 / sum(w)
    variance = target["variance"]
    fraction = prior / (prior + variance)
    posterior = fraction * target["lift"] + (1 - fraction) * mu
    se = sqrt(fraction * variance)
    return {
        "trainingCount": n,
        "excludedSurfaces": len(keys) - n,
        "cohortVersion": d["cohortVersion"],
        "priorMean": mu,
        "priorVariance": prior,
        "betweenStudyVariance": tau,
        "posteriorMean": posterior,
        "posteriorVariance": fraction * variance,
        "credibleInterval95": [posterior - 1.96 * se, posterior + 1.96 * se],
        "priorWeight": 1 - fraction,
    }
