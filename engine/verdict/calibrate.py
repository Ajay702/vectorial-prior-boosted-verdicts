"""Calibrate a simulator against past tests (a back-test), giving the prior for new tests.

Model, fitted by weighted least squares on the calibration split:

    true lift  =  beta * simulated lift  +  error,     error ~ N(0, (kappa * level)^2)

where level is the simulator's mean predicted click rate for the two arms (lifts scale with
the base rate). For a new test the prior guess is

    mu = beta * simulated lift,      tau = kappa * level.

beta undoes systematic attenuation or exaggeration (Spotify's 39% becomes beta ~ 2.5);
tau says how far off the calibrated guess usually is. A simulator with no signal gets
beta ~ 0 and tau = the natural spread of lifts, so the prior is just "lifts are small".

Nothing here needs to be right for the interval to be valid: fab.py keeps exact coverage
for any (mu, tau). Calibration only decides how much width the simulator can save.
"""
from __future__ import annotations

import math
import random
from dataclasses import asdict, dataclass

from .data import Test
from .stats import percentile


@dataclass(frozen=True)
class Calibration:
    simulator: str
    beta: float
    kappa: float
    corr: float
    corr_ci: tuple[float, float]
    effect_recovered: float  # slope of simulated lift on true lift (Spotify's "39%")
    n_tests: int

    def prior(self, pa_hat: float, pb_hat: float) -> tuple[float, float]:
        level = max(0.5 * (pa_hat + pb_hat), 1e-4)
        return self.beta * (pb_hat - pa_hat), self.kappa * level

    @property
    def informative(self) -> bool:
        """Portfolio-level check: does the simulator carry any signal on past tests?"""
        return self.corr_ci[0] > 0.1

    def to_dict(self) -> dict:
        d = asdict(self)
        d["corr_ci"] = list(self.corr_ci)
        d["informative"] = self.informative
        return d


def _corr(x, y):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    sx = math.sqrt(sum((a - mx) ** 2 for a in x))
    sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sxy / (sx * sy) if sx > 0 and sy > 0 else 0.0


def calibrate(name: str, preds: list[tuple[float, float]], tests: list[Test], seed: int = 3) -> Calibration:
    d_sim, d_true, lvl = [], [], []
    for (pa, pb), t in zip(preds, tests):
        d_sim.append(pb - pa)
        d_true.append(t.lift)
        lvl.append(max(0.5 * (pa + pb), 1e-4))
    w = [1 / (l * l) for l in lvl]
    sxx = sum(wi * x * x for wi, x in zip(w, d_sim))
    sxy = sum(wi * x * y for wi, x, y in zip(w, d_sim, d_true))
    beta = sxy / sxx if sxx > 0 else 0.0
    kappa = math.sqrt(sum(((y - beta * x) / l) ** 2 for x, y, l in zip(d_sim, d_true, lvl)) / len(d_sim))
    corr = _corr(d_sim, d_true)
    rng = random.Random(seed)
    n = len(d_sim)
    boots = []
    for _ in range(1000):
        idx = [rng.randrange(n) for _ in range(n)]
        boots.append(_corr([d_sim[i] for i in idx], [d_true[i] for i in idx]))
    stt = sum(y * y for y in d_true)
    recovered = sum(x * y for x, y in zip(d_sim, d_true)) / stt if stt > 0 else 0.0
    return Calibration(name, beta, kappa, corr, (percentile(boots, 0.025), percentile(boots, 0.975)), recovered, n)
