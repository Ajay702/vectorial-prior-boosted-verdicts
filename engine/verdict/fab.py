"""Prior-anchored confidence interval with exact frequentist coverage (FAB interval).

Setting. A human slice gives an estimate y of the lift theta with y ~ N(theta, sigma^2).
The simulator gives a prior guess theta ~ N(mu, tau^2), calibrated on past tests.

A Bayesian credible interval built from that prior is only right if the prior is right.
The FAB ("frequentist, assisted by Bayes") interval of Pratt (1963) and Yu & Hoff (2018)
uses the prior only to decide *where to spend* the alpha error, never to move the coverage:

    C(y) = { theta : y + sigma * z(alpha * (1 - w(theta))) < theta < y + sigma * z(1 - alpha * w(theta)) }

For every fixed theta, P(theta in C(y)) = 1 - alpha exactly, whatever mu and tau are.
The prior only changes the *width*: short when theta is near mu, longer when it is not.
The Bayes-optimal split under a N(mu, tau^2) prior is

    w(theta) = g^-1( 2 sigma (theta - mu) / tau^2 ),  g(w) = z(alpha w) - z(alpha (1 - w)).

Solving for the endpoints. Substituting theta = y + sigma * z(...) into the w equation gives
one monotone equation in w per endpoint, in the scale-free quantities r = sigma / tau and
s = (y - mu) / sigma:

    lower: z(alpha w) - (1 + 2 r^2) z(alpha (1 - w)) = 2 r^2 s   ->  lo = y + sigma z(alpha (1 - w))
    upper: (1 + 2 r^2) z(alpha w) - z(alpha (1 - w)) = 2 r^2 s   ->  hi = y - sigma z(alpha w)

Both left-hand sides increase strictly in w, so bisection on (0, 1) is safe.
As tau -> infinity (r -> 0) both give w = 1/2 and the interval is the classical y -/+ z sigma.

Ceiling. Even a perfect prior cannot make the interval shorter than y -/+ z(1 - alpha) sigma
(2.56 sigma instead of 3.29 sigma at 90%), so with aggregate counts the simulation is worth at
most (3.29 / 2.56)^2 = 1.65x the humans. Bigger savings need per-person predictions (ppi.py).
"""
from __future__ import annotations

import math

from .stats import ppf

_W_LO, _W_HI = 1e-13, 1 - 1e-13


def _solve(f, target: float, iters: int = 60) -> float:
    lo, hi = _W_LO, _W_HI
    if f(lo) >= target:
        return lo
    if f(hi) <= target:
        return hi
    for _ in range(iters):
        mid = 0.5 * (lo + hi)
        if f(mid) < target:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-14:
            break
    return 0.5 * (lo + hi)


def standard_endpoints(r: float, s: float, alpha: float = 0.10) -> tuple[float, float]:
    """FAB endpoints in units of sigma relative to y: (lo - y) / sigma, (hi - y) / sigma."""
    if r <= 0:
        z = ppf(1 - alpha / 2)
        return (-z, z)
    a = 1 + 2 * r * r
    t = 2 * r * r * s
    wl = _solve(lambda w: ppf(alpha * w) - a * ppf(alpha * (1 - w)), t)
    wu = _solve(lambda w: a * ppf(alpha * w) - ppf(alpha * (1 - w)), t)
    return (ppf(alpha * (1 - wl)), -ppf(alpha * wu))


def fab_interval(y: float, sigma: float, mu: float, tau: float, alpha: float = 0.10) -> tuple[float, float]:
    """Exact-coverage interval for theta given y ~ N(theta, sigma^2) and a N(mu, tau^2) prior guess."""
    if sigma <= 0:
        return (y, y)
    if not math.isfinite(tau):
        z = ppf(1 - alpha / 2)
        return (y - z * sigma, y + z * sigma)
    tau = max(tau, 1e-9 * sigma)  # a point-mass prior is the tau -> 0 limit; coverage stays exact
    lo, hi = standard_endpoints(sigma / tau, (y - mu) / sigma, alpha)
    return (y + sigma * lo, y + sigma * hi)


def acceptance_region(theta: float, sigma: float, mu: float, tau: float, alpha: float = 0.10) -> tuple[float, float]:
    """The set of y that keep theta inside C(y). Used by the tests to check exact coverage."""
    c = 2 * sigma * (theta - mu) / (tau * tau)
    w = _solve(lambda w: ppf(alpha * w) - ppf(alpha * (1 - w)), c)
    return (theta - sigma * ppf(1 - alpha * w), theta - sigma * ppf(alpha * (1 - w)))
