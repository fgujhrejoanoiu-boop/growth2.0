from unittest import TestCase

from gbstats.growth2.f51 import estimate


class AnalysisReferenceTest(TestCase):
    def test_replay_matches_known_two_action_policy_values(self):
        for k in range(11):
            p = k / 10
            expected = 2 + p * 3
            rows = [
                dict(
                    decisionId=str(i),
                    loggedPropensity=0.5,
                    targetPropensity=p if i % 2 else 1 - p,
                    reward=5 if i % 2 else 2,
                    predictedReward=4 if i % 2 else 1,
                    targetPrediction=1 + p * 3,
                )
                for i in range(100)
            ]
            result = estimate(dict(samples=rows, propensityClip=0.05))
            for metric in ["ips", "snips", "doublyRobust"]:
                self.assertAlmostEqual(result[metric], expected)
