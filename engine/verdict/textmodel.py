"""TF-IDF + ridge model of within-test headline click-through (stdlib only).

Target: the smoothed logit CTR of each headline minus its test's mean, so the model learns
what makes one headline beat its siblings, not which week or image drew more traffic.
Features are centred within the test in the same way (a fixed-effects regression), and the
ridge system (X'X + lam I) w = X'y is solved by conjugate gradients on sparse rows.

Trained on the exploratory split only; the holdout split is never seen.
"""
from __future__ import annotations

import math
import re
from collections import Counter

from .data import Arm, Test
from .stats import logit

_TOK = re.compile(r"[a-z0-9']+")


def tokens(headline: str) -> list[str]:
    t = _TOK.findall(headline.lower())
    return t + [a + " " + b for a, b in zip(t, t[1:])]


class TfidfRidge:
    def __init__(self, lam: float = 3.0, min_df: int = 3, iters: int = 200):
        self.lam, self.min_df, self.iters = lam, min_df, iters
        self.vocab: dict[str, int] = {}
        self.idf: list[float] = []
        self.w: list[float] = []

    # --- features -------------------------------------------------------------------------
    def _build_vocab(self, headlines: list[str]) -> None:
        df = Counter()
        for h in headlines:
            df.update(set(tokens(h)))
        n = len(headlines)
        kept = sorted(t for t, c in df.items() if c >= self.min_df)
        self.vocab = {t: i for i, t in enumerate(kept)}
        self.idf = [math.log((1 + n) / (1 + df[t])) + 1 for t in kept]

    def vec(self, headline: str) -> dict[int, float]:
        tf = Counter(t for t in tokens(headline) if t in self.vocab)
        v = {self.vocab[t]: (1 + math.log(c)) * self.idf[self.vocab[t]] for t, c in tf.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        return {k: x / norm for k, x in v.items()}

    @staticmethod
    def _arms(t: Test) -> list[Arm]:
        return [t.control] + t.challengers

    # --- fit ------------------------------------------------------------------------------
    def fit(self, tests: list[Test]) -> "TfidfRidge":
        self._build_vocab([a.headline for t in tests for a in self._arms(t)])
        rows: list[dict[int, float]] = []
        ys: list[float] = []
        for t in tests:
            arms = self._arms(t)
            vs = [self.vec(a.headline) for a in arms]
            ls = [logit((a.clicks + 0.5) / (a.impressions + 1)) for a in arms]
            k = len(arms)
            mv: dict[int, float] = {}
            for v in vs:
                for j, x in v.items():
                    mv[j] = mv.get(j, 0.0) + x / k
            ml = sum(ls) / k
            for v, l in zip(vs, ls):
                row = dict((j, -x) for j, x in mv.items())
                for j, x in v.items():
                    row[j] = row.get(j, 0.0) + x
                rows.append({j: x for j, x in row.items() if abs(x) > 1e-12})
                ys.append(l - ml)
        self.w = self._cg(rows, ys, len(self.vocab))
        return self

    def _cg(self, rows, ys, p):
        lam = self.lam

        def a_mul(v):
            out = [lam * x for x in v]
            for r in rows:
                s = 0.0
                for j, x in r.items():
                    s += x * v[j]
                if s:
                    for j, x in r.items():
                        out[j] += x * s
            return out

        b = [0.0] * p
        for r, y in zip(rows, ys):
            for j, x in r.items():
                b[j] += x * y
        w = [0.0] * p
        res = b[:]
        d = res[:]
        rr = sum(x * x for x in res)
        b_norm = math.sqrt(rr) or 1.0
        for _ in range(self.iters):
            ad = a_mul(d)
            alpha = rr / (sum(x * y for x, y in zip(d, ad)) or 1e-30)
            w = [wi + alpha * di for wi, di in zip(w, d)]
            res = [ri - alpha * ai for ri, ai in zip(res, ad)]
            rr_new = sum(x * x for x in res)
            if math.sqrt(rr_new) < 1e-6 * b_norm:
                break
            d = [ri + (rr_new / rr) * di for ri, di in zip(res, d)]
            rr = rr_new
        return w

    # --- predict --------------------------------------------------------------------------
    def score(self, headline: str) -> float:
        """Relative logit CTR. Only differences between headlines of one test are meaningful."""
        return sum(self.w[j] * x for j, x in self.vec(headline).items())
