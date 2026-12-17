"""Baseline verdicts for a two-arm lift theta = p_B - p_A (difference in conversion rates).

All intervals are two-sided at `level` (default 90%).

  * human_only      Agresti-Caffo interval on the human slice (the A/B test you would run anyway).
  * synthetic_only  the same interval computed on simulated users, as if they were people.
  * naive_pool      humans and simulated users poured into one sample.

Agresti-Caffo adds one success and one failure to each arm. It behaves at n = 50 per arm
with 1% click rates, where the plain Wald interval collapses to zero width.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from .stats import z_two_sided


@dataclass(frozen=True)
class Interval:
    estimate: float
    lo: float
    hi: float

    @property
    def width(self) -> float:
        return self.hi - self.lo

    def covers(self, theta: float) -> bool:
        return self.lo <= theta <= self.hi

    @property
    def excludes_zero(self) -> bool:
        return self.lo > 0 or self.hi < 0

    def to_dict(self) -> dict:
        return {"estimate": self.estimate, "lo": self.lo, "hi": self.hi}


def ac_diff(x_a: int, n_a: int, x_b: int, n_b: int) -> tuple[float, float]:
    """Agresti-Caffo point estimate and standard error of p_B - p_A."""
    pa = (x_a + 1) / (n_a + 2)
    pb = (x_b + 1) / (n_b + 2)
    se = math.sqrt(pa * (1 - pa) / (n_a + 2) + pb * (1 - pb) / (n_b + 2))
    return pb - pa, se


def human_only(x_a: int, n_a: int, x_b: int, n_b: int, level: float = 0.90) -> Interval:
    est, se = ac_diff(x_a, n_a, x_b, n_b)
    z = z_two_sided(level)
    return Interval(est, est - z * se, est + z * se)


def synthetic_only(s_a: int, m_a: int, s_b: int, m_b: int, level: float = 0.90) -> Interval:
    return human_only(s_a, m_a, s_b, m_b, level)


def naive_pool(x_a: int, n_a: int, x_b: int, n_b: int, s_a: int, m_a: int, s_b: int, m_b: int,
               level: float = 0.90) -> Interval:
    return human_only(x_a + s_a, n_a + m_a, x_b + s_b, n_b + m_b, level)


def classical_n_for_halfwidth(p_a: float, p_b: float, half_width: float, level: float = 0.90) -> int:
    """Humans per arm for a human-only interval of the given half-width."""
    z = z_two_sided(level)
    v = p_a * (1 - p_a) + p_b * (1 - p_b)
    return max(1, math.ceil(v * (z / half_width) ** 2))
