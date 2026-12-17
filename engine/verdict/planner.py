"""'Humans still needed' planner.

Question: given the pilot slice we have, how many humans per arm in total until the
anchored 90% interval is at most +/- h wide (or excludes zero)?

The width of a FAB interval depends on where the final estimate lands (short near the
prior guess, longer away from it), so we plan on its predictive distribution:

  1. Posterior for the lift after the pilot (normal, prior N(mu, tau^2) + pilot):
         m1 = (tau^2 y0 + s0^2 mu) / (tau^2 + s0^2),  v1 = 1 / (1/tau^2 + 1/s0^2)
  2. With n humans per arm in total (n0 from the pilot plus m new ones), the final estimate
     is y_n = (n0 y0 + m ybar_new) / n, so
         y_n ~ N( (n0 y0 + m m1) / n,  (m / n)^2 (v1 + u / m) ),   u = pA qA + pB qB
     u is computed from the upper ends of 60% Wilson intervals on the pilot click rates:
     a 200-person pilot often under-reads a 1% click rate, and planning on the optimistic
     rate is the main reason plans fall short (the human-only plan uses the same u).
  3. Integrate the interval width over that distribution (41-point normal quadrature) and
     return the smallest n for which P(width <= 2h) >= assurance (default 90%).

The search is a doubling search then bisection, so the answer is monotone in h.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from .estimators import ac_diff, classical_n_for_halfwidth
from .fab import fab_interval
from .stats import wilson

_Z = [-4 + 8 * i / 40 for i in range(41)]
_W = [math.exp(-0.5 * z * z) for z in _Z]
_WS = sum(_W)
_W = [w / _WS for w in _W]


@dataclass(frozen=True)
class Plan:
    target_half_width: float | None
    n_total: int | None          # humans per arm in total for the anchored interval (None: > cap)
    n_more: int | None           # beyond the pilot
    n_classical: int | None      # human-only A/B test for the same half-width
    n_exclude_zero: int | None   # anchored: humans per arm until P(interval excludes 0) >= 80%

    def to_dict(self) -> dict:
        return asdict(self)


def _pilot(x_a, n_a, x_b, n_b):
    y0, s0 = ac_diff(x_a, n_a, x_b, n_b)
    pa = (x_a + 1) / (n_a + 2)
    pb = (x_b + 1) / (n_b + 2)
    return y0, s0, pa, pb


def _predictive(y0, s0, n0, mu, tau, n, u):
    if tau > 0 and math.isfinite(tau):
        v1 = 1 / (1 / tau ** 2 + 1 / s0 ** 2)
        m1 = v1 * (y0 / s0 ** 2 + mu / tau ** 2)
    else:
        v1, m1 = s0 ** 2, y0
    m = n - n0
    if m <= 0:
        return y0, 0.0
    mean = (n0 * y0 + m * m1) / n
    sd = (m / n) * math.sqrt(v1 + u / m)
    return mean, sd


def prob(event, y0, s0, n0, mu, tau, n, u, level):
    mean, sd = _predictive(y0, s0, n0, mu, tau, n, u)
    sigma = math.sqrt(u / (n + 2))
    alpha = 1 - level
    tot = 0.0
    for z, w in zip(_Z, _W):
        y = mean + sd * z
        lo, hi = fab_interval(y, sigma, mu, tau, alpha)
        if event(lo, hi):
            tot += w
    return tot


def _search(ok, n0: int, cap: int) -> int | None:
    if ok(n0):
        return n0
    lo, hi = n0, max(2 * n0, 100)
    while not ok(hi):
        lo, hi = hi, hi * 2
        if hi > cap:
            if not ok(cap):
                return None
            hi = cap
            break
    while hi - lo > max(1, lo // 100):
        mid = (lo + hi) // 2
        if ok(mid):
            hi = mid
        else:
            lo = mid
    return hi


def plan(x_a: int, n_a: int, x_b: int, n_b: int, mu: float, tau: float,
         target_half_width: float | None = None, level: float = 0.90, assurance: float = 0.90,
         power: float = 0.80, cap: int = 200_000) -> Plan:
    y0, s0, _, _ = _pilot(x_a, n_a, x_b, n_b)
    pa = min(0.5, wilson(x_a, n_a, 0.60)[1])
    pb = min(0.5, wilson(x_b, n_b, 0.60)[1])
    u = pa * (1 - pa) + pb * (1 - pb)
    n0 = min(n_a, n_b)

    # the interval we already have counts: if it meets a goal, no more humans are needed for it
    now_lo, now_hi = fab_interval(y0, s0, mu, tau, 1 - level)

    n_total = n_classical = None
    if target_half_width:
        width_ok = lambda lo, hi: (hi - lo) <= 2 * target_half_width
        n_classical = classical_n_for_halfwidth(pa, pb, target_half_width, level)
        if width_ok(now_lo, now_hi):
            n_total = n0
        else:
            n_total = _search(lambda n: n > n0 and prob(width_ok, y0, s0, n0, mu, tau, n, u, level) >= assurance,
                              n0, cap)
    excl = lambda lo, hi: lo > 0 or hi < 0
    if excl(now_lo, now_hi):
        n_excl = n0
    else:
        n_excl = _search(lambda n: n > n0 and prob(excl, y0, s0, n0, mu, tau, n, u, level) >= power, n0, cap)
    n_more = None if n_total is None else max(0, n_total - n0)
    return Plan(target_half_width, n_total, n_more, n_classical, n_excl)
