from random import Random
from unittest import TestCase

from gbstats.growth2.f52 import estimate


class AnalysisReferenceTest(TestCase):
    def test_no_floor_violations_under_adversarial_rewards(self):
        rng = Random(31)
        for i in range(1000):
            arms = [
                dict(
                    armId=str(j),
                    margin=rng.uniform(-1, 1),
                    marginError=rng.random() / 4,
                    history=[dict(x=[1], reward=100 - j)],
                )
                for j in range(4)
            ]
            result = estimate(
                {
                    "arms": arms,
                    "context": [1],
                    "lambda": i / 10,
                    "step": 0.25,
                    "alpha": 1,
                    "minMargin": 0.1,
                    "marginVersion": str(i),
                }
            )
            safe = {r["id"] for r in result["candidates"] if r["marginBound"] >= 0.1}
            if safe:
                self.assertIn(result["selected"], safe)
            else:
                self.assertIsNone(result["selected"])
            self.assertEqual(
                sum(w["weight"] for w in result["weights"]), int(bool(safe))
            )
