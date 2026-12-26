"""Disjoint ridge LinUCB with a hard lower margin bound and damped dual update."""

from math import sqrt


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def score(arm, d):
    x = d["context"]
    dim = len(x)
    inv = [[float(i == j) for j in range(dim)] for i in range(dim)]
    b = [0.0] * dim
    for r in arm["history"]:
        z = r["x"]
        if len(z) != dim:
            raise ValueError("Study: History and context dimensions differ.")
        u = [dot(row, z) for row in inv]
        denom = 1 + dot(u, z)
        if denom < 1:
            raise ValueError("Study: Unstable covariance matrix. Rescale contexts.")
        inv = [
            [v - u[i] * u[j] / denom for j, v in enumerate(row)]
            for i, row in enumerate(inv)
        ]
        b = [v + r["reward"] * f for v, f in zip(b, z)]
    direction = [dot(row, x) for row in inv]
    bonus = d["alpha"] * sqrt(dot(x, direction))
    bound = arm["margin"] - 1.96 * arm["marginError"]
    return {
        "id": arm["armId"],
        "marginBound": bound,
        "bonus": bonus,
        "value": dot(direction, b) + bonus + d["lambda"] * (bound - d["minMargin"]),
    }


def estimate(d):
    if len({a["armId"] for a in d["arms"]}) != len(d["arms"]):
        raise ValueError("Study: Arm identifiers must be unique.")
    if any(abs(v) > 1e5 for v in d["context"]):
        raise ValueError("Study: Rescale the context vector.")
    candidates = [score(a, d) for a in d["arms"]]
    floor = d["minMargin"]
    safe = [a for a in candidates if a["marginBound"] >= floor]
    best = max(safe, key=lambda a: (a["value"], a["id"])) if safe else None
    proposed = max(candidates, key=lambda a: (a["value"], a["id"]))
    updated = min(
        1000, max(0, d["lambda"] + 0.5 * d["step"] * (floor - proposed["marginBound"]))
    )
    return {
        "selected": best["id"] if best else None,
        "abstained": not safe,
        "marginVersion": d["marginVersion"],
        "marginFloor": floor,
        "nextLambda": updated,
        "rejected": [a["id"] for a in candidates if a not in safe],
        "candidates": candidates,
        "weights": [{"arm": a["id"], "weight": int(a == best)} for a in candidates],
    }
