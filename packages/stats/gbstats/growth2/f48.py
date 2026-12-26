"""Balanced team draft or position-weighted probabilistic multileaving."""

from random import Random
from math import sqrt


def estimate(d):
    rankings = {r["id"]: r["items"] for r in d["rankers"]}
    if len(rankings) != len(d["rankers"]) or any(
        len(set(a)) != len(a) for a in rankings.values()
    ):
        raise ValueError("Study: Use unique ranker names and distinct items per list.")
    rng = Random(d["draftSeed"])
    order = []
    credit = {k: 0 for k in rankings}
    exposures = {k: 0 for k in rankings}
    clicks = set(d["clicks"])
    used = set()
    while len(order) < d["topK"]:
        pool = {
            k: [(i, v) for i, v in enumerate(values, 1) if v not in used]
            for k, values in rankings.items()
        }
        active = [k for k in pool if pool[k]]
        if not active:
            break
        if d["method"] == "draft":
            low = min(exposures[k] for k in active)
            owner = rng.choice([k for k in active if exposures[k] == low])
            item = pool[owner][0][1]
        else:
            owner = rng.choice(active)
            item = rng.choices(
                [v for i, v in pool[owner]], weights=[1 / i**3 for i, v in pool[owner]]
            )[0]
        used.add(item)
        exposures[owner] += 1
        credit[owner] += int(item in clicks)
        order.append({"position": len(order) + 1, "item": item, "owner": owner})
    if not clicks.issubset(used):
        raise ValueError("Study: A click has no matching exposure in this ranking.")

    def score(k):
        n = exposures[k]
        if not n:
            return None
        p = credit[k] / n
        center = (p + 1.96**2 / (2 * n)) / (1 + 1.96**2 / n)
        half = 1.96 * sqrt(p * (1 - p) / n + 1.96**2 / (4 * n * n)) / (1 + 1.96**2 / n)
        return [max(0, center - half), min(1, center + half)]

    return {
        "ranking": order,
        "attributedClicks": len(clicks),
        "duplicateClicks": len(d["clicks"]) - len(clicks),
        "credits": [
            {
                "ranker": k,
                "clicks": credit[k],
                "impressions": exposures[k],
                "ctrInterval95": score(k),
            }
            for k in rankings
        ],
    }
