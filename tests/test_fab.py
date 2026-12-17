import random
import unittest

import _path  # noqa: F401
from verdict.fab import acceptance_region, fab_interval, standard_endpoints
from verdict.stats import cdf, ppf


class FabTests(unittest.TestCase):
    def test_reduces_to_classical_without_prior(self):
        lo, hi = fab_interval(0.3, 1.0, 5.0, float("inf"))
        z = ppf(0.95)
        self.assertAlmostEqual(lo, 0.3 - z, places=9)
        self.assertAlmostEqual(hi, 0.3 + z, places=9)
        lo, hi = standard_endpoints(1e-9, 2.0)
        self.assertAlmostEqual(hi - lo, 2 * z, places=4)

    def test_exact_coverage_for_any_theta(self):
        # P(theta in C(y)) = P(y in A(theta)) computed analytically, for a badly wrong prior too
        for mu, tau in [(0.0, 0.5), (3.0, 0.2), (-2.0, 2.0)]:
            for theta in [-6, -1, 0, 0.5, 2, 9]:
                a, b = acceptance_region(theta, 1.0, mu, tau)
                p = cdf(b - theta) - cdf(a - theta)
                self.assertAlmostEqual(p, 0.90, places=6, msg=f"mu={mu} tau={tau} theta={theta}")

    def test_inverts_acceptance_region(self):
        rng = random.Random(4)
        for _ in range(200):
            y, mu, tau = rng.uniform(-5, 5), rng.uniform(-2, 2), rng.uniform(0.1, 3)
            lo, hi = fab_interval(y, 1.0, mu, tau)
            eps = 1e-3 * (hi - lo)  # stay off the endpoints, where A(theta) moves very steeply
            for theta in (lo + eps, hi - eps, 0.5 * (lo + hi)):
                a, b = acceptance_region(theta, 1.0, mu, tau)
                self.assertTrue(a - 1e-5 <= y <= b + 1e-5)

    def test_monte_carlo_coverage_under_biased_prior(self):
        rng = random.Random(7)
        hits, reps = 0, 6000
        for _ in range(reps):
            theta = rng.gauss(0, 1)
            y = rng.gauss(theta, 1)
            lo, hi = fab_interval(y, 1.0, 2.5, 0.3)  # prior centred far from the truth
            hits += lo <= theta <= hi
        self.assertGreater(hits / reps, 0.88)
        self.assertLess(hits / reps, 0.92)

    def test_width_never_below_ceiling_and_shrinks_near_prior(self):
        floor = 2 * ppf(0.90)
        for r in (0.5, 1, 3, 10):
            for s in (-8, -2, 0, 1, 5):
                lo, hi = standard_endpoints(r, s)
                self.assertGreaterEqual(hi - lo, floor - 1e-6)
        near = standard_endpoints(3.0, 0.0)
        far = standard_endpoints(3.0, 6.0)
        self.assertLess(near[1] - near[0], 2 * ppf(0.95))
        self.assertGreater(far[1] - far[0], 2 * ppf(0.95))

    def test_endpoints_increase_with_y(self):
        prev = None
        for i in range(-40, 41):
            lo, hi = fab_interval(i / 4, 1.0, 0.0, 0.7)
            if prev:
                self.assertGreaterEqual(lo, prev[0] - 1e-9)
                self.assertGreaterEqual(hi, prev[1] - 1e-9)
            prev = (lo, hi)


if __name__ == "__main__":
    unittest.main()
