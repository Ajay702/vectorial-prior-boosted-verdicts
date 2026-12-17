import random
import unittest

import _path  # noqa: F401
from verdict.ppi import ppi_arm, ppi_diff
from verdict.stats import expit


def population(rng, n, lift, bias, c, noise):
    ys, fs = [], []
    for _ in range(n):
        x = rng.gauss(0, 1)
        p = expit(-2 + lift + 2 * x)
        ys.append(1.0 if rng.random() < p else 0.0)
        fs.append(expit(-2 + bias + 0.4 * lift + c * (x + rng.gauss(0, noise))))
    return ys, fs


def true_mean(lift):
    rng = random.Random(99)
    return sum(expit(-2 + lift + 2 * rng.gauss(0, 1)) for _ in range(200000)) / 200000


class PpiTests(unittest.TestCase):
    def test_lambda_zero_is_classical(self):
        rng = random.Random(1)
        y, f = population(rng, 300, 0, 0.5, 2, 0.3)
        syn = population(rng, 1000, 0, 0.5, 2, 0.3)[1]
        a = ppi_arm(y, f, syn, lam=0.0)
        m = sum(y) / len(y)
        self.assertAlmostEqual(a.theta, m, places=12)
        v = sum((t - m) ** 2 for t in y) / (len(y) - 1) / len(y)
        self.assertAlmostEqual(a.var, v, places=12)

    def test_useless_predictions_get_lambda_near_zero(self):
        rng = random.Random(2)
        y, _ = population(rng, 400, 0, 0, 2, 0.3)
        f = [rng.random() for _ in y]
        syn = [rng.random() for _ in range(2000)]
        self.assertLess(ppi_arm(y, f, syn).lam, 0.2)
        const = ppi_arm(y, [0.3] * len(y), [0.3] * 2000)
        self.assertEqual(const.lam, 0.0)

    def test_coverage_with_biased_simulator(self):
        # the simulator over-predicts by +0.8 logit and recovers 40% of the lift: still >= 88%
        theta = true_mean(0.3) - true_mean(0.0)
        rng = random.Random(3)
        hits, reps, gains = 0, 300, []
        for _ in range(reps):
            ya, fa = population(rng, 200, 0.0, 0.8, 2, 0.4)
            yb, fb = population(rng, 200, 0.3, 0.8, 2, 0.4)
            sa = population(rng, 1500, 0.0, 0.8, 2, 0.4)[1]
            sb = population(rng, 1500, 0.3, 0.8, 2, 0.4)[1]
            v = ppi_diff((ya, fa, sa), (yb, fb, sb))
            hits += v.lo <= theta <= v.hi
            gains.append(v.effective_n_ratio)
        self.assertGreaterEqual(hits / reps, 0.88)
        self.assertGreater(sum(gains) / reps, 1.1)


if __name__ == "__main__":
    unittest.main()
