"""Command line: one verdict from your own numbers.

    python3 -m verdict.cli --human 4/200 9/200 --sim 0.021 0.028 --simulator good --half-width 0.005

--human     clicks/humans for arm A and arm B (the real slice)
--sim       simulated conversion rate for arm A and arm B (mean over simulated users)
--synthetic optional simulated users' own outcomes, clicks/users per arm, to show what the
            synthetic-only and pooled readouts would have said
--simulator which back-test calibration to use (results/calibration.json)
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from .calibrate import Calibration
from .verdict import Inputs, decide

ROOT = Path(__file__).resolve().parents[2]


def _pair(s: str) -> tuple[int, int]:
    a, b = s.split("/")
    return int(a), int(b)


def load_calibration(name: str, path: Path = ROOT / "results" / "calibration.json") -> Calibration:
    d = json.loads(path.read_text())[name]
    return Calibration(d["simulator"], d["beta"], d["kappa"], d["corr"], tuple(d["corr_ci"]),
                       d["effect_recovered"], d["n_tests"])


def fmt(iv: dict) -> str:
    return f"{iv['estimate'] * 100:+.2f} pp  [{iv['lo'] * 100:+.2f}, {iv['hi'] * 100:+.2f}]"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--human", nargs=2, required=True, metavar="CLICKS/N")
    ap.add_argument("--sim", nargs=2, type=float, required=True, metavar="RATE")
    ap.add_argument("--synthetic", nargs=2, metavar="CLICKS/N")
    ap.add_argument("--simulator", default="good")
    ap.add_argument("--half-width", type=float, default=None, help="planner target, e.g. 0.005 for +/-0.5 pp")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    (xa, na), (xb, nb) = _pair(a.human[0]), _pair(a.human[1])
    syn = None
    if a.synthetic:
        (sa, ma), (sb, mb) = _pair(a.synthetic[0]), _pair(a.synthetic[1])
        syn = (sa, ma, sb, mb)
    v = decide(Inputs((xa, na, xb, nb), (a.sim[0], a.sim[1]), syn), load_calibration(a.simulator),
               target_half_width=a.half_width)
    if a.json:
        print(json.dumps(v, indent=1))
        return v
    print(f"prior from simulation   {v['prior']['mu'] * 100:+.2f} pp  (tau {v['prior']['tau'] * 100:.2f} pp)")
    if syn:
        print(f"simulation only         {fmt(v['synthetic_only'])}")
        print(f"pooled                  {fmt(v['naive_pool'])}")
    print(f"humans only             {fmt(v['human_only'])}")
    print(f"anchored (90%)          {fmt(v['anchored'])}")
    print(f"worth                   {v['effective_n_ratio']:.2f}x the humans")
    f = v["flag"]
    print(f"simulation vs humans    {f['status']}  (p = {f['p_value']:.3f})")
    p = v["plan"]
    if a.half_width:
        print(f"humans still needed     {p['n_more']} more per arm for +/-{a.half_width * 100:.2f} pp")
    print(f"to exclude zero         {p['n_exclude_zero']} per arm in total" if p["n_exclude_zero"] else
          "to exclude zero         not reachable below 200,000 per arm")
    return v


if __name__ == "__main__":
    main()
