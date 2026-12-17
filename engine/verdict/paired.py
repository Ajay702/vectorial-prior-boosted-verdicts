"""Paired mode on labelled synthetic data: what per-person twins add (PPI++).

The Upworthy archive has no per-person data, so this part uses a synthetic population
whose truth is known exactly. How the cases are made:

  * Each respondent has a latent propensity x ~ N(0, 1) (think: a Prolific profile).
  * True conversion:  logit p_A(x) = a0 + b x,   logit p_B(x) = a0 + delta + b x
    with a0 = logit(12%), b = 2.0, delta = 0.25 (true lift about +2.6 points).
  * The simulator predicts each respondent's twin:
        f_k(x) = expit(a0 + LEVEL_BIAS + ATTEN * delta * [k = B] + c (x + e)),  e ~ N(0, s_e)
    i.e. it over-predicts conversion, recovers only 39% of the effect (Spotify's figure),
    and reads each person with error. Three twin qualities: strong, weak, none.
  * Humans: n per arm with real outcomes and their twins' predictions.
    Synthetic pool: N fresh personas per arm (predictions only).

Each verdict is checked against the exact true lift over R resamples.
"""
from __future__ import annotations

import argparse
import json
import math
import random
from multiprocessing import Pool
from pathlib import Path

from . import estimators as est
from .ppi import ppi_diff
from .stats import expit, logit, seed_for, wilson, z_two_sided

A0 = logit(0.12)
B = 2.0
DELTA = 0.25
LEVEL_BIAS = 0.4
ATTEN = 0.39
SCENARIOS = {"strong": (2.0, 0.35), "weak": (2.0, 1.2), "none": (0.0, 1.0)}
LABELS = {"strong": "Strong twins", "weak": "Weak twins", "none": "No per-person signal"}
BUDGETS = [50, 200, 1000]
N_SYN = 2000
LEVEL = 0.90
ROOT = Path(__file__).resolve().parents[2]


def true_lift() -> float:
    # E over x ~ N(0,1) by a fine trapezoid grid
    xs = [-8 + 16 * i / 4000 for i in range(4001)]
    w = [math.exp(-0.5 * x * x) for x in xs]
    ws = sum(w)
    return sum(wi * (expit(A0 + DELTA + B * x) - expit(A0 + B * x)) for wi, x in zip(w, xs)) / ws


def twin(rng: random.Random, x: float, arm_b: bool, c: float, s_e: float) -> float:
    return expit(A0 + LEVEL_BIAS + (ATTEN * DELTA if arm_b else 0.0) + c * (x + rng.gauss(0, s_e)))


def draw_arm(rng, n, arm_b, c, s_e):
    ys, fs = [], []
    for _ in range(n):
        x = rng.gauss(0, 1)
        p = expit(A0 + (DELTA if arm_b else 0.0) + B * x)
        ys.append(1.0 if rng.random() < p else 0.0)
        fs.append(twin(rng, x, arm_b, c, s_e))
    syn = [twin(rng, rng.gauss(0, 1), arm_b, c, s_e) for _ in range(N_SYN)]
    return ys, fs, syn


def _corr(x, y):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    sx = math.sqrt(sum((a - mx) ** 2 for a in x))
    sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sxy / (sx * sy) if sx > 0 and sy > 0 else 0.0


def run_cell(args):
    scen, n, reps, theta = args
    c, s_e = SCENARIOS[scen]
    z = z_two_sided(LEVEL)
    acc = {m: {"cover": 0, "width": 0.0} for m in ("human", "ppi", "synthetic", "pooled")}
    lams, cors = [], []
    for r in range(reps):
        rng = random.Random(seed_for("paired", scen, n, r))
        ya, fa, sa = draw_arm(rng, n, False, c, s_e)
        yb, fb, sb = draw_arm(rng, n, True, c, s_e)
        v = ppi_diff((ya, fa, sa), (yb, fb, sb), LEVEL)
        lams.append(0.5 * (v.lam_a + v.lam_b))
        cors.append(_corr(ya + yb, fa + fb))
        h = ppi_diff((ya, fa, sa), (yb, fb, sb), LEVEL, lam=0.0)
        # synthetic users answer yes/no from their own predicted probability
        da = sum(1 for p in sa if rng.random() < p)
        db = sum(1 for p in sb if rng.random() < p)
        syn = est.synthetic_only(da, N_SYN, db, N_SYN, LEVEL)
        pool = est.naive_pool(int(sum(ya)), n, int(sum(yb)), n, da, N_SYN, db, N_SYN, LEVEL)
        for m, (lo, hi) in {"human": (h.lo, h.hi), "ppi": (v.lo, v.hi), "synthetic": (syn.lo, syn.hi),
                            "pooled": (pool.lo, pool.hi)}.items():
            acc[m]["cover"] += lo <= theta <= hi
            acc[m]["width"] += hi - lo
    out = {"scenario": scen, "n": n, "reps": reps, "mean_lambda": sum(lams) / reps,
           "person_corr": sum(cors) / reps}
    for m, a in acc.items():
        lo, hi = wilson(a["cover"], reps)
        out[m] = {"coverage": a["cover"] / reps, "coverage_ci": [lo, hi], "width": a["width"] / reps}
    out["effective_n_ratio"] = (out["human"]["width"] / out["ppi"]["width"]) ** 2
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description="Paired-mode (PPI++) evaluation on labelled synthetic data")
    ap.add_argument("--reps", type=int, default=500)
    ap.add_argument("--out", default=str(ROOT / "results" / "paired.json"))
    a = ap.parse_args(argv)
    theta = true_lift()
    cells = [(s, n, a.reps, theta) for s in SCENARIOS for n in BUDGETS]
    with Pool() as pool:
        rows = pool.map(run_cell, cells)
    rep = {"true_lift": theta, "level": LEVEL, "n_synthetic_per_arm": N_SYN, "reps": a.reps,
           "scenarios": {s: {"label": LABELS[s], "twin_slope": SCENARIOS[s][0], "twin_noise": SCENARIOS[s][1]}
                         for s in SCENARIOS},
           "cells": rows}
    Path(a.out).write_text(json.dumps(rep, indent=1))
    print(f"true lift {theta:.4f}")
    for r in rows:
        print(f"{r['scenario']:>7} n={r['n']:>5}  cover human {r['human']['coverage']:.3f} ppi {r['ppi']['coverage']:.3f} "
              f"syn {r['synthetic']['coverage']:.3f} pool {r['pooled']['coverage']:.3f}  "
              f"n_eff {r['effective_n_ratio']:.2f}x  lambda {r['mean_lambda']:.2f}  corr(Y,f) {r['person_corr']:.2f}")
    return rep


if __name__ == "__main__":
    main()
