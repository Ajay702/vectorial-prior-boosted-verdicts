"""PPI++ for a two-arm lift when every human has a simulated twin (paired mode).

When the simulator can predict *each* human in the slice (SAPIENS simulating the same
Prolific respondent, or the same user profile from a traffic slice), prediction-powered
inference (Angelopoulos et al. 2023; PPI++, Angelopoulos, Duchi & Zrnic 2024) gives a
valid interval for each arm's conversion rate:

    theta_k(lambda) = mean(Y_human) + lambda * ( mean(f_synthetic) - mean(f_human) )

Y are real outcomes, f the simulator's predicted probabilities for the same humans and for
a large pool of N synthetic users. For any lambda the estimator is unbiased, because the
bracket has mean zero whatever the simulator's bias. lambda only sets the variance:

    Var = Var(Y - lambda f) / n + lambda^2 Var(f_syn) / N

and the variance-optimal power-tuning value is

    lambda* = Cov(Y, f) / ( (1 + n / N) Var(f) ),  clipped to [0, 1].

A useless simulator gets lambda ~ 0 and the interval falls back to the human-only one.
The arms are independent, so lambda is tuned per arm and the variances add.

Why this is not used on the Upworthy archive: it holds aggregate counts only, so every
human in an arm gets the same prediction, Cov(Y, f) = 0 and PPI++ reduces exactly to the
classical interval. The aggregate path is fab.py.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from .stats import z_two_sided


def _mean(x):
    return sum(x) / len(x)


def _var(x):
    m = _mean(x)
    return sum((v - m) ** 2 for v in x) / max(len(x) - 1, 1)


def _cov(x, y):
    mx, my = _mean(x), _mean(y)
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / max(len(x) - 1, 1)


@dataclass(frozen=True)
class ArmEstimate:
    theta: float
    var: float
    lam: float
    var_classical: float


def ppi_arm(y: list[float], f_h: list[float], f_syn: list[float], lam: float | None = None) -> ArmEstimate:
    """PPI++ estimate of one arm's mean. lam=None tunes lambda; lam=0 is the classical mean."""
    n, big_n = len(y), len(f_syn)
    var_f = _var(f_h)
    if lam is None:
        if var_f <= 1e-15:
            lam = 0.0
        else:
            lam = _cov(y, f_h) / ((1 + n / big_n) * var_f)
            lam = min(1.0, max(0.0, lam))
    resid = [a - lam * b for a, b in zip(y, f_h)]
    theta = _mean(y) + lam * (_mean(f_syn) - _mean(f_h))
    var = _var(resid) / n + lam * lam * _var(f_syn) / big_n
    return ArmEstimate(theta, var, lam, _var(y) / n)


@dataclass(frozen=True)
class PairedVerdict:
    estimate: float
    lo: float
    hi: float
    lam_a: float
    lam_b: float
    var: float
    var_classical: float

    @property
    def effective_n_ratio(self) -> float:
        """How many humans one human is worth: Var_classical / Var_PPI++."""
        return self.var_classical / self.var if self.var > 0 else float("inf")


def ppi_diff(arm_a: tuple[list, list, list], arm_b: tuple[list, list, list], level: float = 0.90,
             lam: float | None = None) -> PairedVerdict:
    """Lift p_B - p_A. Each arm is (y_human, f_human, f_synthetic)."""
    a = ppi_arm(*arm_a, lam=lam)
    b = ppi_arm(*arm_b, lam=lam)
    est = b.theta - a.theta
    var = a.var + b.var
    z = z_two_sided(level)
    h = z * math.sqrt(var)
    return PairedVerdict(est, est - h, est + h, a.lam, b.lam, var, a.var_classical + b.var_classical)
