"""Simulator stand-ins. Each one predicts a click rate for every arm of a test.

The engine never looks inside a simulator. It only needs, per arm, the predicted conversion
of the simulated users (here every simulated user in an arm shares the arm's rate; with
SAPIENS you would pass one probability per persona and the engine uses their mean).

  good        A well-calibrated simulator: the true rate plus per-arm noise on the logit
              scale and a shared "simulated people click more" level bias. Built from the
              truth on purpose, to show the ceiling. Noise is set so the predicted lift
              correlates about 0.7 with the true lift.
  attenuated  The same predictions with every effect shrunk to 39% of its size, the
              attenuation Spotify measured for LLM-simulated A/B tests.
  text        A real model: TF-IDF + ridge on headline text, trained on the exploratory
              split only (textmodel.py). Weak, like most headline predictors (~0.24 corr).
  noise       Pure noise around the average click rate. No information at all.
  drifted     Looks like `good` on the calibration split, then predicts the opposite of the
              truth on new tests. The worst case: calibration says trust it, and it is wrong.
"""
from __future__ import annotations

import math
import random

from .data import Test
from .stats import expit, logit, seed_for
from .textmodel import TfidfRidge

GOOD_NOISE_SD = 0.25      # per-arm logit noise -> corr(pred lift, true lift) ~ 0.7
LEVEL_BIAS = (0.30, 0.15)  # simulated users click ~35% more than real ones, varying by test
ATTENUATION = 0.30        # with the level bias this recovers ~39% of the true effect (Spotify)
NOISE_SD = 0.25           # spread of the noise-only simulator's per-arm logits


class Simulator:
    name = "base"
    label = "Simulator"

    def predict(self, test: Test) -> tuple[float, float]:
        """Predicted click rate for arm A and arm B."""
        raise NotImplementedError

    def lift(self, test: Test) -> float:
        pa, pb = self.predict(test)
        return pb - pa


class GoodSim(Simulator):
    name, label = "good", "Good simulator"

    def __init__(self, noise_sd: float = GOOD_NOISE_SD):
        self.noise_sd = noise_sd

    def logits(self, test: Test) -> tuple[float, float]:
        rng = random.Random(seed_for("good", test.test_id))
        bias = rng.gauss(*LEVEL_BIAS)
        la = logit((test.a.clicks + 0.5) / (test.a.impressions + 1)) + bias + rng.gauss(0, self.noise_sd)
        lb = logit((test.b.clicks + 0.5) / (test.b.impressions + 1)) + bias + rng.gauss(0, self.noise_sd)
        return la, lb

    def predict(self, test: Test) -> tuple[float, float]:
        la, lb = self.logits(test)
        return expit(la), expit(lb)


class AttenuatedSim(GoodSim):
    name, label = "attenuated", "Attenuated (39% of effect)"

    def predict(self, test: Test) -> tuple[float, float]:
        la, lb = self.logits(test)
        m = 0.5 * (la + lb)
        return expit(m + ATTENUATION * (la - m)), expit(m + ATTENUATION * (lb - m))


class DriftedSim(GoodSim):
    name, label = "drifted", "Drifted (wrong on new tests)"

    def __init__(self, flipped: bool):
        super().__init__()
        self.flipped = flipped

    def predict(self, test: Test) -> tuple[float, float]:
        la, lb = self.logits(test)
        if self.flipped:
            la, lb = lb, la
        return expit(la), expit(lb)


class TextSim(Simulator):
    name, label = "text", "Headline text model"

    def __init__(self, model: TfidfRidge, base_logit: float):
        self.model, self.base = model, base_logit

    def predict(self, test: Test) -> tuple[float, float]:
        return (expit(self.base + self.model.score(test.a.headline)),
                expit(self.base + self.model.score(test.b.headline)))


class NoiseSim(Simulator):
    name, label = "noise", "Noise only"

    def __init__(self, base_logit: float):
        self.base = base_logit

    def predict(self, test: Test) -> tuple[float, float]:
        rng = random.Random(seed_for("noise", test.test_id))
        return expit(self.base + rng.gauss(0, NOISE_SD)), expit(self.base + rng.gauss(0, NOISE_SD))


def base_logit(tests: list[Test]) -> float:
    c = sum(t.a.clicks + t.b.clicks for t in tests)
    n = sum(t.a.impressions + t.b.impressions for t in tests)
    return logit(c / n)


class CrossFitTextSim(Simulator):
    """Out-of-fold text predictions for the calibration split (no in-sample optimism).

    Each calibration test is scored by a model trained on the other folds, so the back-test
    sees the same kind of error the live model makes on new tests.
    """

    name, label = "text", "Headline text model"

    def __init__(self, tests: list[Test], base: float, lam: float, folds: int = 5):
        self.by_test: dict[str, TextSim] = {}
        for k in range(folds):
            train = [t for i, t in enumerate(tests) if i % folds != k]
            sim = TextSim(TfidfRidge(lam=lam).fit(train), base)
            for i, t in enumerate(tests):
                if i % folds == k:
                    self.by_test[t.test_id] = sim

    def predict(self, test: Test) -> tuple[float, float]:
        return self.by_test[test.test_id].predict(test)


def build(exploratory: list[Test], text_lam: float = 10.0) -> tuple[dict, dict]:
    """Return ({name: simulator used for calibration}, {name: simulator used on new tests})."""
    b = base_logit(exploratory)
    shared = {"good": GoodSim(), "attenuated": AttenuatedSim(), "noise": NoiseSim(b)}
    calib = dict(shared, text=CrossFitTextSim(exploratory, b, text_lam), drifted=DriftedSim(flipped=False))
    live = dict(shared, text=TextSim(TfidfRidge(lam=text_lam).fit(exploratory), b), drifted=DriftedSim(flipped=True))
    return calib, live


ORDER = ["good", "attenuated", "text", "noise", "drifted"]
LABELS = {k: v.label for k, v in
          {"good": GoodSim, "attenuated": AttenuatedSim, "text": TextSim, "noise": NoiseSim, "drifted": DriftedSim}.items()}
