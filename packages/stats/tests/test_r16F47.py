from unittest import TestCase

from gbstats.growth2.f47 import estimate


class AnalysisReferenceTest(TestCase):
    def test_exact_synthetic_counterfactual_with_common_time_shock(self):
        pre = [14, 18, 23, 21, 19, 24, 25, 20]
        donors = [
            dict(region=str(i), pre=[x + i for x in pre], post=[36 + i, 23 + i])
            for i in [-2, 2]
        ]
        result = estimate(
            dict(treatedRegion="main", pre=pre, post=[39, 26], donors=donors)
        )
        self.assertAlmostEqual(result["effect"], 3)
        self.assertAlmostEqual(result["preRmsePercent"], 0)
        self.assertAlmostEqual(sum(x["weight"] for x in result["weights"]), 1)
        self.assertAlmostEqual(sum(result["timeWeights"]), 1)
