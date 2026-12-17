"""Falsification flag: do the humans contradict the simulation on this test?

Under the calibrated model the human estimate y is distributed as N(mu, sigma^2 + tau^2)
before we see it (prior predictive). A conflict is a human result that would be very
unlikely if the simulator were as good as it was on past tests:

    z = (y - mu) / sqrt(sigma^2 + tau^2),   flag when |z| > z_{0.995} (two-sided p < 1%)

At 1% the flag fires on about 1 test in 100 when the simulator behaves as calibrated, so
a flag means "this test is unlike the back-test", not just noise. A second, stronger
signal is a sign conflict: the human-only interval alone excludes zero on the side the
simulation said would lose.

The interval itself does not depend on the flag (that would break its coverage); the flag
is reported next to it so a team knows to read the human-only interval instead.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from .stats import cdf

FLAG_P = 0.01


@dataclass(frozen=True)
class Flag:
    z: float
    p_value: float
    conflict: bool
    sign_conflict: bool

    @property
    def status(self) -> str:
        if self.sign_conflict:
            return "sign_conflict"
        return "conflict" if self.conflict else "agree"

    def to_dict(self) -> dict:
        d = asdict(self)
        d["status"] = self.status
        return d


def check(y: float, sigma: float, mu: float, tau: float, human_lo: float, human_hi: float,
          p: float = FLAG_P) -> Flag:
    sd = math.sqrt(sigma * sigma + tau * tau)
    z = (y - mu) / sd if sd > 0 else 0.0
    pv = 2 * (1 - cdf(abs(z)))
    sign_conflict = (mu > 0 and human_hi < 0) or (mu < 0 and human_lo > 0)
    return Flag(z, pv, pv < p, sign_conflict)
