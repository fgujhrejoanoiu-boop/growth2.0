from unittest import TestCase

from gbstats.growth2.f50 import estimate


class AnalysisReferenceTest(TestCase):
    def test_compressed_and_expanded_pairs_agree(self):
        pairs = [
            dict(value=i * i, denominator=i + 1, frequency=1 + i % 3)
            for i in range(120)
        ]
        expanded = [dict(r, frequency=1) for r in pairs for _ in range(r["frequency"])]
        for trim in [0, 0.05]:
            a, b = [
                estimate(dict(bins=bins, seed="reference", trimPct=trim))
                for bins in [pairs, expanded]
            ]
            for key in ["rows", "p95", "p99", "winsorizedPerTail"]:
                self.assertEqual(a[key], b[key])
            self.assertAlmostEqual(a["covariance"], b["covariance"])
            self.assertAlmostEqual(
                a["ratio"]["standardError"], b["ratio"]["standardError"]
            )
