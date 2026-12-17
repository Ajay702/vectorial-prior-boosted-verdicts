"""Small numerical helpers (stdlib only)."""
from __future__ import annotations

import math
import random
import zlib
from statistics import NormalDist

_N = NormalDist()
ppf = _N.inv_cdf
cdf = _N.cdf


def z_two_sided(level: float) -> float:
    """Two-sided critical value, e.g. 0.90 -> 1.6449."""
    return ppf(0.5 + level / 2.0)


def logit(p: float) -> float:
    p = min(max(p, 1e-9), 1 - 1e-9)
    return math.log(p / (1.0 - p))


def expit(x: float) -> float:
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    e = math.exp(x)
    return e / (1.0 + e)


def seed_for(*parts: object) -> int:
    """Stable 32-bit seed from any parts (test id, budget, resample...)."""
    return zlib.crc32("|".join(str(p) for p in parts).encode("utf-8"))


def binomial(rng: random.Random, n: int, p: float) -> int:
    if n <= 0 or p <= 0.0:
        return 0
    if p >= 1.0:
        return n
    return rng.binomialvariate(n, p)  # Python 3.12+


def wilson(k: float, n: float, level: float = 0.95) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 1.0)
    z = z_two_sided(level)
    p = k / n
    den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, c - h), min(1.0, c + h))


def percentile(xs: list[float], q: float) -> float:
    s = sorted(xs)
    if not s:
        return float("nan")
    pos = q * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def mean(xs) -> float:
    xs = list(xs)
    return sum(xs) / len(xs) if xs else float("nan")


def bootstrap_ci(per_unit: list[float], reps: int = 2000, level: float = 0.95, seed: int = 1,
                 stat=None) -> tuple[float, float]:
    """Percentile bootstrap over units (tests). `per_unit` holds one value per test."""
    if not per_unit:
        return (float("nan"), float("nan"))
    stat = stat or mean
    rng = random.Random(seed)
    n = len(per_unit)
    vals = []
    for _ in range(reps):
        vals.append(stat([per_unit[rng.randrange(n)] for _ in range(n)]))
    a = (1 - level) / 2
    return (percentile(vals, a), percentile(vals, 1 - a))
