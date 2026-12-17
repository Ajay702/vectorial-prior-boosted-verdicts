"""Load and clean the Upworthy Research Archive package files.

Cleaning rules (see README):
  * drop tests created 2013-06-25 .. 2014-01-10: the archive documents a sample-ratio-mismatch
    window (Cloudflare caching) in which arm assignment was unreliable;
  * drop duplicate packages (same headline, image, excerpt, lede, share text) inside a test;
  * drop packages with no impressions, and tests left with a single arm;
  * keep text-only comparisons: arm B must share arm A's image and differ in headline.

Arm A is the first-created package of a test (the control); arm B is the first text-only
challenger. Both are fixed before looking at any outcome, so there is no winner's-curse
selection. Ground truth for the evaluation is each arm's full-traffic click rate, and the
true lift is theta = ctr_B - ctr_A.
"""
from __future__ import annotations

import csv
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path


SRM_START = date(2013, 6, 25)
SRM_END = date(2014, 1, 10)

RAW_DIR = Path(__file__).resolve().parents[2] / "data" / "raw"
EXPLORATORY = RAW_DIR / "upworthy-archive-exploratory-packages-03.12.2020.csv"
HOLDOUT = RAW_DIR / "upworthy-archive-holdout-packages-03.12.2020.csv"


@dataclass
class Arm:
    package_id: str
    headline: str
    image: str
    impressions: int
    clicks: int
    created: datetime

    @property
    def ctr(self) -> float:
        return self.clicks / self.impressions if self.impressions else 0.0


@dataclass
class Test:
    test_id: str
    created: datetime
    control: Arm
    challengers: list[Arm] = field(default_factory=list)  # text-only challengers

    @property
    def a(self) -> Arm:
        return self.control

    @property
    def b(self) -> Arm:
        return self.challengers[0]

    @property
    def lift(self) -> float:
        """True lift used as ground truth: full-traffic CTR of B minus A."""
        return self.b.ctr - self.a.ctr


def _parse_dt(s: str) -> datetime:
    s = s.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            pass
    raise ValueError(f"bad timestamp {s!r}")


def in_srm_window(d: datetime) -> bool:
    return SRM_START <= d.date() <= SRM_END


def load_tests(path: Path | str, stats: dict | None = None) -> list[Test]:
    groups: dict[str, list[dict]] = {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            groups.setdefault(row["clickability_test_id"], []).append(row)

    st = {"tests_raw": len(groups), "srm_dropped": 0, "dup_packages": 0, "single_arm": 0,
          "no_text_pair": 0, "kept": 0}
    tests: list[Test] = []
    for tid, rows in groups.items():
        rows.sort(key=lambda r: (r["created_at"], r[""]))
        created = _parse_dt(rows[0]["created_at"])
        if in_srm_window(created):
            st["srm_dropped"] += 1
            continue
        seen = set()
        arms: list[Arm] = []
        for r in rows:
            key = (r["headline"], r["eyecatcher_id"], r["excerpt"], r["lede"], r["share_text"])
            if key in seen:
                st["dup_packages"] += 1
                continue
            seen.add(key)
            imp, clk = int(r["impressions"] or 0), int(r["clicks"] or 0)
            if imp <= 0 or clk > imp:
                continue
            arms.append(Arm(r["slug"] or r[""], r["headline"].strip(), r["eyecatcher_id"], imp, clk,
                            _parse_dt(r["created_at"])))
        if len(arms) < 2:
            st["single_arm"] += 1
            continue
        a = arms[0]
        ch = [b for b in arms[1:] if b.image == a.image and b.headline and b.headline != a.headline]
        if not ch or not a.headline:
            st["no_text_pair"] += 1
            continue
        tests.append(Test(tid, created, a, ch))
    tests.sort(key=lambda t: t.created)
    st["kept"] = len(tests)
    if stats is not None:
        stats.update(st)
    return tests
