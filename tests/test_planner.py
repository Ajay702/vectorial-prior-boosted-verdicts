import unittest

import _path  # noqa: F401
from verdict.estimators import classical_n_for_halfwidth
from verdict.planner import plan


class PlannerTests(unittest.TestCase):
    def test_tighter_target_needs_more_humans(self):
        prev = 0
        for h in (0.008, 0.005, 0.003, 0.002):
            p = plan(3, 200, 5, 200, mu=0.001, tau=0.003, target_half_width=h)
            self.assertIsNotNone(p.n_total)
            self.assertGreaterEqual(p.n_total, prev)
            prev = p.n_total

    def test_without_prior_matches_classical_formula(self):
        p = plan(2, 200, 3, 200, mu=0.0, tau=float("inf"), target_half_width=0.003)
        self.assertLessEqual(abs(p.n_total - p.n_classical) / p.n_classical, 0.03)

    def test_more_pilot_humans_never_increase_humans_still_needed(self):
        a = plan(2, 200, 3, 200, mu=0.0, tau=0.004, target_half_width=0.003)
        b = plan(10, 1000, 15, 1000, mu=0.0, tau=0.004, target_half_width=0.003)
        self.assertLessEqual(b.n_more, a.n_more)

    def test_classical_n_formula(self):
        n = classical_n_for_halfwidth(0.01, 0.01, 0.002, 0.90)
        self.assertTrue(13000 < n < 14000)

    def test_clear_winner_needs_few_humans_to_exclude_zero(self):
        big = plan(10, 500, 60, 500, mu=0.08, tau=0.02)
        tie = plan(10, 500, 10, 500, mu=0.0, tau=0.002)
        self.assertEqual(big.n_exclude_zero, 500)
        self.assertTrue(tie.n_exclude_zero is None or tie.n_exclude_zero > 10000)


if __name__ == "__main__":
    unittest.main()
