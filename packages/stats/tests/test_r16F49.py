from unittest import TestCase

from gbstats.growth2.f49 import estimate


class AnalysisReferenceTest(TestCase):
    def test_perfect_compliance_matches_two_sample_interval(self):
        assignments = [dict(unit=str(i), assigned=i // 4) for i in range(8)]
        observations = [
            dict(unit=str(i), exposed=i // 4, outcome=i % 4 + 3 * (i // 4))
            for i in range(8)
        ]
        r = estimate(dict(assignments=assignments, observations=observations))
        self.assertTrue(r["perfectFirstStage"])
        self.assertEqual(r["cace"], 3)
        self.assertAlmostEqual(r["intervalWidth"], 3.92 * (5 / 6) ** 0.5)
