from random import Random
from unittest import TestCase

from gbstats.growth2.f72 import estimate


class AnalysisReferenceTest(TestCase):
    def test_selection_bias_on_held_out_noisy_winners(self):
        rng = Random(413)
        raw = 0.0
        adjusted = 0.0
        for _ in range(300):
            history = [
                dict(
                    experimentKey=str(i),
                    lift=rng.gauss(0.05, 0.1),
                    variance=0.01,
                    surfaceKey="cart",
                )
                for i in range(20)
            ]
            best = max(rng.gauss(0.05, 0.1) for i in range(10))
            r = estimate(
                dict(
                    history=history,
                    surfaceKey="cart",
                    target=dict(experimentKey="target", lift=best, variance=0.01),
                    cohortVersion="v1",
                )
            )
            raw += abs(best - 0.05)
            adjusted += abs(r["posteriorMean"] - 0.05)
        self.assertLess(adjusted / raw, 0.65)
