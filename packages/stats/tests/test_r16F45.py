from random import Random
from unittest import TestCase

from gbstats.growth2.f45 import estimate


class AnalysisReferenceTest(TestCase):
    def test_recovers_confounded_rollout(self):
        rng = Random(157)
        rows = []
        for i in range(1800):
            x = rng.uniform(-1, 1)
            treatment = int(rng.random() < 0.5 + 0.32 * x)
            outcome = 2 * treatment + 4 * x + 3 * x * x + rng.gauss(0, 0.6)
            rows.append(
                dict(unit=str(i), covariates=[x], treatment=treatment, outcome=outcome)
            )
        result = estimate(
            dict(seed="reference", observations=rows, folds=5, confounding=0.25)
        )
        self.assertLess(abs(result["effect"] - 2) / 2, 0.05)
        self.assertGreater(result["standardError"], 0)
        self.assertLess(result["sensitivity"][0], 2)
        self.assertGreater(result["sensitivity"][1], 2)
