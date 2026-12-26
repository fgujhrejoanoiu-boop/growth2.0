from unittest import TestCase

from gbstats.growth2.f48 import estimate


class AnalysisReferenceTest(TestCase):
    def test_symmetric_team_exposure_without_replacement(self):
        rankers = [dict(id=str(i), items=[str(k) for k in range(6)]) for i in range(3)]
        first = {r["id"]: 0 for r in rankers}
        for seed in range(600):
            result = estimate(
                dict(
                    rankers=rankers,
                    method="draft",
                    draftSeed=seed,
                    topK=8,
                    clicks=["0", "0", "1"],
                )
            )
            first[result["ranking"][0]["owner"]] += 1
            self.assertEqual(len({r["item"] for r in result["ranking"]}), 6)
            self.assertEqual(sum(r["clicks"] for r in result["credits"]), 2)
            self.assertTrue(all(r["impressions"] == 2 for r in result["credits"]))
        self.assertTrue(all(150 < n < 250 for n in first.values()))
