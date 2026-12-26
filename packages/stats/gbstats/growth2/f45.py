"""Cross-fitted partially linear regression with a nonlinear nuisance basis."""

from math import sqrt
from random import Random
from statistics import fmean


def _fit(x, y):
    # Solve the regularized normal equations with partial pivoting.
    cols = list(zip(*x))
    d = len(cols)
    gram: list[list[float]] = [
        [float(sum(a * b for a, b in zip(left, right))) for right in cols]
        + [float(sum(a * b for a, b in zip(left, y)))]
        for left in cols
    ]
    for j in range(1, d):
        gram[j][j] += 1e-6 * len(y)
    for j in range(d):
        pivot = max(range(j, d), key=lambda i: abs(gram[i][j]))
        gram[j], gram[pivot] = gram[pivot], gram[j]
        gram[j] = [v / gram[j][j] for v in gram[j]]
        for i in range(d):
            if i != j:
                gram[i] = [v - gram[i][j] * w for v, w in zip(gram[i], gram[j])]
    return [v[-1] for v in gram]


def _residuals(train, test):
    centers = [fmean(v) for v in zip(*(r["covariates"] for r in train))]
    scales = [
        max(1e-9, sqrt(fmean((r["covariates"][j] - v) ** 2 for r in train)))
        for j, v in enumerate(centers)
    ]

    def vector(r):
        vals = [(v - m) / s for v, m, s in zip(r["covariates"], centers, scales)]
        return [1.0] + vals + [v * v for v in vals]

    x = [vector(r) for r in train]
    fits = {
        name: _fit(x, [r[name] for r in train]) for name in ("treatment", "outcome")
    }
    for row in test:
        features = vector(row)
        yield tuple(
            row[name] - sum(a * b for a, b in zip(features, coef))
            for name, coef in fits.items()
        )


def estimate(study):
    rows = sorted(study["observations"], key=lambda r: r["unit"])
    n = len(rows)
    k = study["folds"]
    if len({r["unit"] for r in rows}) != n:
        raise ValueError("Study: Each unit must occur once across all folds.")
    if len({len(r["covariates"]) for r in rows}) != 1:
        raise ValueError("Study: All rows must use the same covariates.")
    folds = [[] for _ in range(k)]
    rng = Random(study["seed"])
    for arm in (0, 1):
        block = [r for r in rows if r["treatment"] == arm]
        if len(block) < k:
            raise ValueError("Study: Each fold needs observations in both arms.")
        rng.shuffle(block)
        for i, row in enumerate(block):
            folds[i % k].append(row)
    scores = []
    for i, test in enumerate(folds):
        train = [r for j, fold in enumerate(folds) if i != j for r in fold]
        scores.extend(_residuals(train, test))
    denom = sum(t * t for t, y in scores)
    if denom / n < 1e-8:
        raise ValueError("Study: Insufficient residual treatment variation.")
    effect = sum(t * y for t, y in scores) / denom
    errors = [y - effect * t for t, y in scores]
    se = (
        sqrt(
            sum((score[0] * err) ** 2 for score, err in zip(scores, errors))
            * n
            / (n - 1)
        )
        / denom
    )
    delta = study["confounding"] * sqrt(sum(e * e for e in errors) / denom)
    return {
        "effect": effect,
        "standardError": se,
        "interval95": [effect - 1.96 * se, effect + 1.96 * se],
        "sensitivity": [effect - delta, effect + delta],
        "folds": k,
        "n": n,
        "residualTreatmentVariance": denom / n,
    }
