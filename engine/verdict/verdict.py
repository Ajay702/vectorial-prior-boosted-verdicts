"""Public API: one call turns a simulation plus a human slice into a verdict.

    from verdict.verdict import Inputs, decide
    v = decide(Inputs(human=(x_a, n_a, x_b, n_b), sim_rate=(pa_hat, pb_hat),
                      synthetic=(s_a, m_a, s_b, m_b)), calibration)

`sim_rate` is the simulation's predicted conversion per arm (the mean over simulated users;
pass per-persona probabilities through `rate_from_users`). `synthetic` is optional: the
simulated users' own yes/no outcomes, only used to show the synthetic-only and pooled
verdicts that the anchored interval replaces.
"""
from __future__ import annotations

from dataclasses import dataclass

from . import estimators as est
from .calibrate import Calibration
from .fab import fab_interval
from .flag import check
from .planner import plan


@dataclass(frozen=True)
class Inputs:
    human: tuple[int, int, int, int]                 # clicks A, humans A, clicks B, humans B
    sim_rate: tuple[float, float]                    # simulated conversion rate A, B
    synthetic: tuple[int, int, int, int] | None = None


def rate_from_users(probs: list[float]) -> float:
    return sum(probs) / len(probs)


def anchored(x_a: int, n_a: int, x_b: int, n_b: int, mu: float, tau: float, level: float = 0.90) -> est.Interval:
    y, sigma = est.ac_diff(x_a, n_a, x_b, n_b)
    lo, hi = fab_interval(y, sigma, mu, tau, 1 - level)
    # point estimate: precision-weighted mean (reported, not used for coverage)
    w = tau * tau / (tau * tau + sigma * sigma)
    return est.Interval(w * y + (1 - w) * mu, lo, hi)


def decide(inp: Inputs, cal: Calibration, level: float = 0.90, target_half_width: float | None = None,
           with_plan: bool = True) -> dict:
    x_a, n_a, x_b, n_b = inp.human
    mu, tau = cal.prior(*inp.sim_rate)
    human = est.human_only(x_a, n_a, x_b, n_b, level)
    anch = anchored(x_a, n_a, x_b, n_b, mu, tau, level)
    y, sigma = est.ac_diff(x_a, n_a, x_b, n_b)
    out = {
        "level": level,
        "prior": {"mu": mu, "tau": tau, "simulated_lift": inp.sim_rate[1] - inp.sim_rate[0]},
        "human_only": human.to_dict(),
        "anchored": anch.to_dict(),
        "effective_n_ratio": (human.width / anch.width) ** 2,
        "flag": check(y, sigma, mu, tau, human.lo, human.hi).to_dict(),
    }
    if inp.synthetic:
        s_a, m_a, s_b, m_b = inp.synthetic
        out["synthetic_only"] = est.synthetic_only(s_a, m_a, s_b, m_b, level).to_dict()
        out["naive_pool"] = est.naive_pool(x_a, n_a, x_b, n_b, s_a, m_a, s_b, m_b, level).to_dict()
    if with_plan:
        out["plan"] = plan(x_a, n_a, x_b, n_b, mu, tau, target_half_width, level).to_dict()
    return out
