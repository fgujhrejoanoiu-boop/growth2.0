"""Balanced, seed-randomized graph clustering and cross-arm exposure checks."""

import hashlib
import hmac
import json


def estimate(study):
    def digest(key):
        return hmac.new(
            study["assignmentKey"].encode(), key.encode(), hashlib.sha256
        ).hexdigest()

    counts = {c["clusterId"]: c["nodeCount"] for c in study["clusters"]}
    if len(counts) != len(study["clusters"]):
        raise ValueError("Study: Cluster identifiers must be unique.")
    graph = {k: {} for k in counts}
    for e in study["edges"]:
        a, b = e["fromClusterId"], e["toClusterId"]
        if a not in graph or b not in graph or a == b or b in graph[a]:
            raise ValueError(
                "Study: Expected distinct, known endpoints and one edge per pair."
            )
        graph[a][b] = graph[b][a] = e["weight"]
    size = sum(counts.values())
    order = sorted(counts, key=lambda k: (-sum(sorted(graph[k].values())), digest(k)))
    chosen = set()
    load = 0
    while len(chosen) < len(order) - 1:
        remaining = (k for k in order if k not in chosen)
        best = max(
            remaining, key=lambda k: sum(graph[k].get(c, 0) for c in sorted(chosen))
        )
        if chosen and abs(load + counts[best] - size / 2) >= abs(load - size / 2):
            break
        load += counts[best]
        chosen.add(best)
    flip = int(digest("treatment-arm"), 16) % 2 == 1
    assignments = [
        {
            "clusterHash": digest(k),
            "arm": "treatment" if (k in chosen) != flip else "control",
        }
        for k in sorted(counts)
    ]
    cross = sum(
        w
        for k in sorted(chosen)
        for j, w in sorted(graph[k].items())
        if j not in chosen
    )
    cut = 100 * cross / sum(sorted(e["weight"] for e in study["edges"]))
    return {
        "assignments": assignments,
        "assignmentVersion": digest(json.dumps(assignments, sort_keys=True)),
        "cutPercent": cut,
        "passesCutLimit": cut < 10,
        "treatmentNodes": size - load if flip else load,
        "nodes": size,
        "cupedRecommended": len(counts) < 20,
    }
