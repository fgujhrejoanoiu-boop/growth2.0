from unittest import TestCase

from gbstats.growth2.f53 import estimate


class AnalysisReferenceTest(TestCase):
    def test_tied_events_and_censoring_use_original_risk_set(self):
        observed = [(1, True), (1, False), (2, True), (2, True), (5, False), (9, True)]
        accounts = [
            dict(accountId=str(i), days=t, converted=e, value=10 if e else 0)
            for i, (t, e) in enumerate(observed)
        ]
        r = estimate(dict(accounts=accounts, horizonDays=5, windowVersion="v1"))
        self.assertAlmostEqual(r["kaplanMeier"], 1 - (5 / 6) * (2 / 4))
        self.assertEqual(r["observedRevenue"], 30)
        self.assertEqual(r["lateConversions"], 1)
        self.assertGreaterEqual(r["projectedRevenue"], 30)
        self.assertLessEqual(r["projectedRevenue"], 40)
