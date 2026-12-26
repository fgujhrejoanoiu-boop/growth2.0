from unittest import TestCase

from gbstats.growth2.f46 import estimate


class AnalysisReferenceTest(TestCase):
    def test_balanced_partition_with_known_cross_arm_exposure(self):
        clusters = [dict(clusterId=str(i), nodeCount=100) for i in range(8)]
        edges = [
            dict(
                fromClusterId=str(i),
                toClusterId=str(j),
                weight=1 if i // 4 != j // 4 else 100,
            )
            for i in range(8)
            for j in range(i + 1, 8)
        ]
        arms = set()
        for i in range(50):
            result = estimate(
                dict(assignmentKey=str(i), clusters=clusters, edges=edges)
            )
            arms.add(result["assignments"][0]["arm"])
            self.assertEqual(result["treatmentNodes"], 400)
            self.assertAlmostEqual(result["cutPercent"], 100 * 16 / 1216)
            self.assertTrue(result["passesCutLimit"])
        self.assertEqual(arms, {"control", "treatment"})
