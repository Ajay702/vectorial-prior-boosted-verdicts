"""Export worked examples (real holdout tests) for the web page.

For each chosen test, simulator, human budget and a few fresh human slices, run the full
verdict (`verdict.decide`) exactly as a product integration would, and save the outputs.
"""
from __future__ import annotations

import json
import random
from pathlib import Path

from . import simulators as S
from .calibrate import calibrate
from .data import EXPLORATORY, HOLDOUT, load_tests
from .evaluate import N_SYN
from .stats import binomial, seed_for
from .verdict import Inputs, decide

ROOT = Path(__file__).resolve().parents[2]
EXAMPLES = [
    ("5471285daecbbec842000008", "Puppy video"),
    ("539a061b8a0640c4bd000017", "Science class"),
    ("53c94a6a785a662ab100003a", "Arguing online"),
    ("539211038d18219a9300005e", "History animation"),
]
SIMS = ["good", "attenuated", "text", "drifted"]
BUDGETS = [50, 200, 1000, 5000]
SLICES = 4
HALF_WIDTH = 0.005


def main():
    ex, ho = load_tests(EXPLORATORY), load_tests(HOLDOUT)
    cal_sims, live = S.build(ex)
    cals = {k: calibrate(k, [cal_sims[k].predict(t) for t in ex], ex) for k in S.ORDER}
    (ROOT / "results" / "calibration.json").write_text(json.dumps({k: c.to_dict() for k, c in cals.items()}, indent=1))
    by_id = {t.test_id: t for t in ho}
    out = {"half_width": HALF_WIDTH, "n_synthetic_per_arm": N_SYN, "simulators": {k: S.LABELS[k] for k in SIMS},
           "budgets": BUDGETS, "tests": []}
    for tid, short in EXAMPLES:
        t = by_id[tid]
        pa, pb = t.a.ctr, t.b.ctr
        rec = {"id": tid, "short": short, "date": t.created.date().isoformat(),
               "a": {"headline": t.a.headline, "ctr": pa, "impressions": t.a.impressions, "clicks": t.a.clicks},
               "b": {"headline": t.b.headline, "ctr": pb, "impressions": t.b.impressions, "clicks": t.b.clicks},
               "true_lift": pb - pa, "runs": {}}
        for k in SIMS:
            qa, qb = live[k].predict(t)
            rec["runs"][k] = {"sim_rate": [qa, qb], "by_budget": {}}
            for n in BUDGETS:
                rows = []
                for r in range(SLICES):
                    rng = random.Random(seed_for("example", tid, n, r))
                    xa, xb = binomial(rng, n, pa), binomial(rng, n, pb)
                    sa, sb = binomial(rng, N_SYN, qa), binomial(rng, N_SYN, qb)
                    v = decide(Inputs((xa, n, xb, n), (qa, qb), (sa, N_SYN, sb, N_SYN)), cals[k],
                               target_half_width=HALF_WIDTH)
                    v["human_counts"] = [xa, n, xb, n]
                    v["synthetic_counts"] = [sa, N_SYN, sb, N_SYN]
                    rows.append(v)
                rec["runs"][k]["by_budget"][n] = rows
        out["tests"].append(rec)
        print("exported", short)
    path = ROOT / "results" / "examples.json"
    path.write_text(json.dumps(out, indent=1))
    print("wrote", path)


if __name__ == "__main__":
    main()
