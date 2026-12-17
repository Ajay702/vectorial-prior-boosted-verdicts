"""Evaluation on held-out Upworthy tests.

For every holdout test, every human budget n (per arm) and R resamples:
  * draw a human slice from the test's real full-traffic click rates (binomial),
  * draw N_SYN simulated users per arm from each simulator's predicted rates,
  * compute four 90% verdicts for the lift theta = ctr_B - ctr_A:
      human      human-only A/B test of the same size (Agresti-Caffo)
      synthetic  simulated users only
      pooled     humans + simulated users in one sample
      anchored   FAB interval around the calibrated simulator prior (this engine)
  * record coverage of the true theta, width, sign accuracy, wrong confident calls, flags.

Uncertainty: every rate is reported with a 95% percentile bootstrap over tests (resampling
whole tests keeps the within-test correlation honest).

Planner check: from a 200-per-arm pilot, plan the humans needed for a +/-0.3 pp interval,
then actually collect that many (fresh binomial draws) and check the target was met.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import time
from multiprocessing import Pool
from pathlib import Path

from . import estimators as est
from . import simulators as S
from .calibrate import Calibration, calibrate
from .data import EXPLORATORY, HOLDOUT, load_tests
from .fab import fab_interval
from .flag import check
from .planner import plan
from .stats import binomial, bootstrap_ci, mean, seed_for

LEVEL = 0.90
ALPHA = 1 - LEVEL
BUDGETS = [50, 200, 1000, 5000]
N_SYN = 2000
METHODS = ["human", "synthetic", "pooled", "anchored"]
PLAN_PILOT = 200
PLAN_HALF_WIDTH = 0.003
PLAN_ASSURANCE = 0.90
ROOT = Path(__file__).resolve().parents[2]


def prepare(max_tests: int | None = None):
    ex, ho = load_tests(EXPLORATORY, st_ex := {}), load_tests(HOLDOUT, st_ho := {})
    cal_sims, live_sims = S.build(ex)
    cals = {k: calibrate(k, [cal_sims[k].predict(t) for t in ex], ex) for k in S.ORDER}
    if max_tests:
        step = max(1, len(ho) // max_tests)
        ho = ho[::step][:max_tests]
    jobs = []
    for t in ho:
        preds = {k: live_sims[k].predict(t) for k in S.ORDER}
        jobs.append({
            "id": t.test_id, "a": (t.a.clicks, t.a.impressions), "b": (t.b.clicks, t.b.impressions),
            "preds": preds, "priors": {k: cals[k].prior(*preds[k]) for k in S.ORDER},
        })
    return ex, ho, cals, jobs, {"exploratory": st_ex, "holdout": st_ho}


def _new_stat():
    return {"cover": 0, "width": 0.0, "correct": 0, "wrong_call": 0, "call": 0}


def run_test(args):
    job, resamples = args
    pa = job["a"][0] / job["a"][1]
    pb = job["b"][0] / job["b"][1]
    theta = pb - pa
    sign = (theta > 0) - (theta < 0)
    out = {"id": job["id"], "theta": theta, "R": resamples, "human": {}, "sims": {}}
    for n in BUDGETS:
        out["human"][n] = _new_stat()
        for k in S.ORDER:
            out["sims"].setdefault(k, {})[n] = {m: _new_stat() for m in METHODS[1:]}
            out["sims"][k][n]["flag"] = 0
    for n in BUDGETS:
        for r in range(resamples):
            rng = random.Random(seed_for(job["id"], n, r))
            xa, xb = binomial(rng, n, pa), binomial(rng, n, pb)
            y, sigma = est.ac_diff(xa, n, xb, n)
            hum = est.human_only(xa, n, xb, n, LEVEL)
            _acc(out["human"][n], hum, theta, sign)
            for k in S.ORDER:
                qa, qb = job["preds"][k]
                sa, sb = binomial(rng, N_SYN, qa), binomial(rng, N_SYN, qb)
                mu, tau = job["priors"][k]
                lo, hi = fab_interval(y, sigma, mu, tau, ALPHA)
                w = tau * tau / (tau * tau + sigma * sigma)
                anch = est.Interval(w * y + (1 - w) * mu, lo, hi)
                cell = out["sims"][k][n]
                _acc(cell["synthetic"], est.synthetic_only(sa, N_SYN, sb, N_SYN, LEVEL), theta, sign)
                _acc(cell["pooled"], est.naive_pool(xa, n, xb, n, sa, N_SYN, sb, N_SYN, LEVEL), theta, sign)
                _acc(cell["anchored"], anch, theta, sign)
                if check(y, sigma, mu, tau, hum.lo, hum.hi).conflict:
                    cell["flag"] += 1
    return out


def _acc(s, iv: est.Interval, theta: float, sign: int) -> None:
    s["cover"] += iv.covers(theta)
    s["width"] += iv.width
    es = (iv.estimate > 0) - (iv.estimate < 0)
    s["correct"] += 1.0 if es == sign else (0.5 if es == 0 or sign == 0 else 0.0)
    if iv.excludes_zero:
        s["call"] += 1
        if (iv.lo > 0 and sign < 0) or (iv.hi < 0 and sign > 0):
            s["wrong_call"] += 1


def run_plan(args):
    job, pilots, half_width = args
    pa = job["a"][0] / job["a"][1]
    pb = job["b"][0] / job["b"][1]
    res = {"id": job["id"], "sims": {}}
    for k in S.ORDER:
        mu, tau = job["priors"][k]
        rows = []
        for r in range(pilots):
            rng = random.Random(seed_for("plan", job["id"], k, r))
            n0 = PLAN_PILOT
            xa, xb = binomial(rng, n0, pa), binomial(rng, n0, pb)
            pl = plan(xa, n0, xb, n0, mu, tau, half_width, LEVEL, assurance=PLAN_ASSURANCE, cap=100_000)
            if pl.n_total is None:
                rows.append({"n": None, "met": False, "n_classical": pl.n_classical})
                continue
            m = pl.n_total - n0
            fa, fb = xa + binomial(rng, m, pa), xb + binomial(rng, m, pb)
            y, sigma = est.ac_diff(fa, pl.n_total, fb, pl.n_total)
            lo, hi = fab_interval(y, sigma, mu, tau, ALPHA)
            # the human-only plan, checked the same way
            nc = pl.n_classical
            mc = max(0, nc - n0)
            ca, cb = xa + binomial(rng, mc, pa), xb + binomial(rng, mc, pb)
            hc = est.human_only(ca, max(nc, n0), cb, max(nc, n0), LEVEL)
            rows.append({"n": pl.n_total, "met": (hi - lo) <= 2 * half_width + 1e-12,
                         "n_classical": nc, "met_classical": hc.width <= 2 * half_width + 1e-12})
        res["sims"][k] = rows
    return res


def _summ(per_test: list[float], seed: int) -> dict:
    lo, hi = bootstrap_ci(per_test, reps=1000, seed=seed)
    return {"value": mean(per_test), "ci": [lo, hi]}


def aggregate(results: list[dict], cals: dict[str, Calibration]) -> dict:
    out: dict = {"budgets": BUDGETS, "methods": METHODS, "simulators": {}}
    R = results[0]["R"]
    hum = {}
    for n in BUDGETS:
        hum[n] = {
            "coverage": _summ([r["human"][n]["cover"] / R for r in results], 11),
            "width": mean(r["human"][n]["width"] / R for r in results),
            "accuracy": _summ([r["human"][n]["correct"] / R for r in results], 12),
            "wrong_call_rate": mean(r["human"][n]["wrong_call"] / R for r in results),
            "call_rate": mean(r["human"][n]["call"] / R for r in results),
        }
    out["human"] = hum
    for k in S.ORDER:
        sk = {"label": S.LABELS[k], "calibration": cals[k].to_dict(), "by_budget": {}}
        for n in BUDGETS:
            cell = {}
            for m in METHODS[1:]:
                cell[m] = {
                    "coverage": _summ([r["sims"][k][n][m]["cover"] / R for r in results], 21),
                    "width": mean(r["sims"][k][n][m]["width"] / R for r in results),
                    "accuracy": _summ([r["sims"][k][n][m]["correct"] / R for r in results], 22),
                    "wrong_call_rate": mean(r["sims"][k][n][m]["wrong_call"] / R for r in results),
                    "call_rate": mean(r["sims"][k][n][m]["call"] / R for r in results),
                }
            # effective human sample size: humans a human-only test needs for the same mean width
            wh = [r["human"][n]["width"] / R for r in results]
            wa = [r["sims"][k][n]["anchored"]["width"] / R for r in results]
            pairs = list(zip(wh, wa))
            ratio = lambda ps: (mean(p[0] for p in ps) / mean(p[1] for p in ps)) ** 2
            lo, hi = bootstrap_ci(pairs, reps=1000, seed=31, stat=ratio)
            cell["effective_n"] = {"ratio": ratio(pairs), "ci": [lo, hi], "humans": n * ratio(pairs)}
            cell["flag_rate"] = _summ([r["sims"][k][n]["flag"] / R for r in results], 41)
            sk["by_budget"][n] = cell
        out["simulators"][k] = sk
    return out


def aggregate_plans(plans: list[dict], half_width: float) -> dict:
    out = {"pilot": PLAN_PILOT, "half_width": half_width, "assurance": PLAN_ASSURANCE, "simulators": {}}
    for k in S.ORDER:
        per_test_met, per_test_cmet, ns, ncs, unreachable = [], [], [], [], 0
        for p in plans:
            rows = p["sims"][k]
            ok = [r for r in rows if r["n"] is not None]
            unreachable += len(rows) - len(ok)
            if ok:
                per_test_met.append(mean(1.0 if r["met"] else 0.0 for r in ok))
                per_test_cmet.append(mean(1.0 if r["met_classical"] else 0.0 for r in ok))
                ns.extend(r["n"] for r in ok)
                ncs.extend(r["n_classical"] for r in ok)
        ns_sorted, ncs_sorted = sorted(ns), sorted(ncs)
        out["simulators"][k] = {
            "met": _summ(per_test_met, 51),
            "met_classical": _summ(per_test_cmet, 52),
            "median_n": ns_sorted[len(ns_sorted) // 2] if ns else None,
            "median_n_classical": ncs_sorted[len(ncs_sorted) // 2] if ncs else None,
            "mean_n": mean(ns), "mean_n_classical": mean(ncs),
            "unreachable": unreachable,
        }
    return out


def misses(results: list[dict], jobs: list[dict], tests_by_id: dict, k: str = "good", n: int = 1000, top: int = 8):
    """Tests where the anchored interval most often missed theta (for honest reporting)."""
    rows = []
    jb = {j["id"]: j for j in jobs}
    for r in results:
        cov = r["sims"][k][n]["anchored"]["cover"] / r["R"]
        t = tests_by_id[r["id"]]
        mu, tau = jb[r["id"]]["priors"][k]
        rows.append({"id": r["id"], "coverage": cov, "theta": r["theta"], "mu": mu, "tau": tau,
                     "a": t.a.headline, "b": t.b.headline})
    rows.sort(key=lambda x: x["coverage"])
    return rows[:top]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Evaluate anchored verdicts on held-out Upworthy tests")
    ap.add_argument("--tests", type=int, default=None, help="limit holdout tests (evenly spaced)")
    ap.add_argument("--resamples", type=int, default=200)
    ap.add_argument("--plan-tests", type=int, default=600)
    ap.add_argument("--plan-pilots", type=int, default=4)
    ap.add_argument("--plan-half-width", type=float, default=0.003)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    ap.add_argument("--out", default=str(ROOT / "results" / "eval.json"))
    a = ap.parse_args(argv)

    t0 = time.time()
    ex, ho, cals, jobs, cleaning = prepare(a.tests)
    print(f"prepared {len(jobs)} holdout tests in {time.time() - t0:.1f}s")
    with Pool(a.workers) as pool:
        results = pool.map(run_test, [(j, a.resamples) for j in jobs], chunksize=4)
        print(f"main eval done in {time.time() - t0:.1f}s")
        step = max(1, len(jobs) // a.plan_tests)
        pj = jobs[::step][: a.plan_tests]
        plans = pool.map(run_plan, [(j, a.plan_pilots, a.plan_half_width) for j in pj], chunksize=2)
        print(f"planner check done in {time.time() - t0:.1f}s")
    by_id = {t.test_id: t for t in ho}
    report = {
        "config": {"level": LEVEL, "budgets": BUDGETS, "n_synthetic_per_arm": N_SYN, "resamples": a.resamples,
                   "holdout_tests": len(jobs), "exploratory_tests": len(ex), "cleaning": cleaning,
                   "plan_tests": len(pj), "plan_pilots": a.plan_pilots},
        "results": aggregate(results, cals),
        "planner": aggregate_plans(plans, a.plan_half_width),
        "misses": {k: misses(results, jobs, by_id, k) for k in ("good", "drifted")},
        "elapsed_s": round(time.time() - t0, 1),
    }
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(report, indent=1))
    print_summary(report)
    print(f"wrote {a.out}")
    return report


def print_summary(rep: dict) -> None:
    res = rep["results"]
    print(f"\n90% interval coverage of the true lift ({rep['config']['holdout_tests']} holdout tests)")
    print("budget  human  | " + " | ".join(f"{k[:10]:>10} syn  pool  anch  n_eff flag" for k in S.ORDER))
    for n in BUDGETS:
        line = f"{n:>6}  {res['human'][n]['coverage']['value']:.3f}  | "
        parts = []
        for k in S.ORDER:
            c = res["simulators"][k]["by_budget"][n]
            parts.append(f"{'':>10} {c['synthetic']['coverage']['value']:.2f}  {c['pooled']['coverage']['value']:.2f}  "
                         f"{c['anchored']['coverage']['value']:.3f} {c['effective_n']['ratio']:.2f}x {c['flag_rate']['value']:.3f}")
        print(line + " | ".join(parts))
    print(f"\nplanner (pilot 200/arm, target +/-{rep['planner']['half_width']*100:.2f}pp)")
    for k, v in rep["planner"]["simulators"].items():
        print(f"  {k:>10}: met {v['met']['value']:.3f}  median n {v['median_n']}  "
              f"(human-only {v['median_n_classical']}, met {v['met_classical']['value']:.3f})  unreachable {v['unreachable']}")


if __name__ == "__main__":
    main()
