"""Binary instrument Wald/2SLS with heteroskedastic first stage and joint sandwich CI."""

from math import sqrt
from statistics import fmean, variance


def estimate(d):
    arm = {r["unit"]: r["assigned"] for r in d["assignments"]}
    seen = {r["unit"]: r for r in d["observations"]}
    if (
        len(arm) != len(d["assignments"])
        or len(seen) != len(d["observations"])
        or set(seen) != set(arm)
    ):
        raise ValueError("Study: Match assignment and exposure one to one.")
    groups = [[seen[k] for k, v in arm.items() if v == a] for a in (0, 1)]
    if min(map(len, groups)) < 3:
        raise ValueError(
            "Study: At least three observations per assignment arm are required."
        )

    def contrast(key):
        return fmean(r[key] for r in groups[1]) - fmean(r[key] for r in groups[0])

    def v(key):
        return sum(variance([r[key] for r in g]) / len(g) for g in groups)

    itt = contrast("outcome")
    first = contrast("exposed")
    denom = v("exposed")
    f = first * first / denom if denom > 0 else None
    strong = first > 1e-9 and (denom == 0 or (f is not None and f > 10))
    theta = itt / first if strong else None
    se = None
    interval = None
    if theta is not None:
        se = (
            sqrt(
                sum(
                    variance([r["outcome"] - theta * r["exposed"] for r in g]) / len(g)
                    for g in groups
                )
            )
            / first
        )
        interval = [theta - 1.96 * se, theta + 1.96 * se]
    return {
        "itt": itt,
        "ittStandardError": sqrt(v("outcome")),
        "compliance": first,
        "firstStageF": f,
        "perfectFirstStage": denom == 0 and first > 0,
        "strong": strong,
        "cace": theta,
        "standardError": se,
        "interval95": interval,
        "intervalWidth": None if se is None else 3.92 * se,
    }
