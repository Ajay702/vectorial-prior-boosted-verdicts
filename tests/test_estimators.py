import random
import unittest

import _path  # noqa: F401
from verdict import estimators as est
from verdict.calibrate import calibrate
from verdict.data import Arm, Test
from verdict.flag import check
from verdict.textmodel import TfidfRidge
from datetime import datetime


def _test(i, ca, na, cb, nb, ha="headline a", hb="headline b"):
    d = datetime(2014, 3, 1)
    return Test(str(i), d, Arm("a", ha, "img", na, ca, d), [Arm("b", hb, "img", nb, cb, d)])


class EstimatorTests(unittest.TestCase):
    def test_zero_clicks_still_gives_an_interval(self):
        iv = est.human_only(0, 50, 0, 50)
        self.assertGreater(iv.width, 0.02)
        self.assertTrue(iv.covers(0.0))

    def test_human_only_coverage_small_counts(self):
        rng = random.Random(5)
        hits = 0
        for _ in range(4000):
            xa, xb = rng.binomialvariate(200, 0.012), rng.binomialvariate(200, 0.018)
            hits += est.human_only(xa, 200, xb, 200).covers(0.006)
        self.assertGreater(hits / 4000, 0.88)

    def test_flag_false_alarm_rate_is_about_one_percent(self):
        rng = random.Random(6)
        fired = 0
        reps = 20000
        for _ in range(reps):
            theta = rng.gauss(0.002, 0.004)  # truth drawn from the calibrated prior
            y = rng.gauss(theta, 0.006)
            fired += check(y, 0.006, 0.002, 0.004, y - 0.01, y + 0.01).conflict
        self.assertLess(abs(fired / reps - 0.01), 0.004)

    def test_calibration_recovers_attenuation(self):
        rng = random.Random(8)
        tests, preds = [], []
        for i in range(1500):
            pa = 0.012
            lift = rng.gauss(0, 0.004)
            n = 10 ** 7
            tests.append(_test(i, round(pa * n), n, round((pa + lift) * n), n))
            sim_lift = 0.39 * lift + rng.gauss(0, 0.0005)
            preds.append((pa, pa + sim_lift))
        c = calibrate("x", preds, tests)
        self.assertAlmostEqual(c.beta, 1 / 0.39, delta=0.25)
        self.assertGreater(c.corr, 0.9)
        self.assertAlmostEqual(c.effect_recovered, 0.39, delta=0.03)

    def test_text_model_learns_a_planted_word(self):
        rng = random.Random(9)
        words = ["river", "garden", "city", "school", "music", "doctor", "family", "story"]
        tests = []
        for i in range(400):
            base = " ".join(rng.sample(words, 4))
            ha, hb = base + " today", base + " shocking"
            tests.append(_test(i, 100, 10000, 160, 10000, ha, hb))
        m = TfidfRidge(lam=1.0, min_df=2).fit(tests)
        self.assertGreater(m.score("garden music shocking") - m.score("garden music today"), 0.1)


if __name__ == "__main__":
    unittest.main()
