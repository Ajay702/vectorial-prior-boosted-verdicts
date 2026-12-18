// Mixing priors. A prior is stated on the log odds ratio psi = logit(pB) - logit(pA),
// which is where a simulator's predicted lift naturally lives, and is turned into a Beta
// distribution on theta = P(B clicked | exactly one of a pair clicked) = expit(psi).
//
// Any fixed Beta(a, b) gives a valid e-process (see eprocess.ts). The prior only decides
// where the test spends its evidence, so a good prior stops sooner and a bad one later.

import { digamma, trigamma } from "./special.ts";

export interface NormalPrior {
  /** Prior mean of psi (log odds ratio, B vs A). */
  mean: number;
  /** Prior standard deviation of psi. */
  sd: number;
}

export interface BetaPrior {
  a: number;
  b: number;
}

/** One component of a mixing distribution: weight w on Beta(a, b). */
export interface Component extends BetaPrior {
  w: number;
}

/** A finite mixture of Betas. Weights sum to 1. Still a fixed prior, so still a valid e-process. */
export type Mixture = Component[];

export function single(p: BetaPrior): Mixture {
  return [{ w: 1, a: p.a, b: p.b }];
}

/**
 * The prior the verdict engine uses: weight `trust` on the prediction-centred prior and the
 * rest on the human-only prior. Because the mixture e-value is at least (1 - trust) times the
 * human-only e-value at every moment, a wrong prediction can never cost more than running the
 * human-only test at alpha * (1 - trust). A right one gets most of the benefit.
 */
export function robustMixture(prediction: NormalPrior, humanOnly: NormalPrior, trust: number): Mixture {
  const p = betaFromNormal(prediction);
  const f = betaFromNormal(humanOnly);
  if (trust >= 1) return [{ w: 1, ...p }];
  if (trust <= 0) return [{ w: 1, ...f }];
  return [
    { w: trust, ...p },
    { w: 1 - trust, ...f },
  ];
}

/** Tetragamma psi2(x), x > 0. */
function tetragamma(x: number): number {
  let r = 0;
  while (x < 10) {
    r -= 2 / (x * x * x);
    x += 1;
  }
  const x2 = x * x;
  return r - 1 / x2 - 1 / (x2 * x) - 1 / (2 * x2 * x2) + 1 / (6 * x2 * x2 * x2) - 1 / (6 * x2 * x2 * x2 * x2);
}

export const SD_MIN = 0.02;
export const SD_MAX = 3;

/**
 * Beta(a, b) whose logit has the given mean and sd: solves
 *   digamma(a) - digamma(b) = mean,  trigamma(a) + trigamma(b) = sd^2
 * by Newton's method in (log a, log b), from the large-a,b closed form.
 */
export function betaFromNormal(p: NormalPrior): BetaPrior {
  const mu = Math.max(-6, Math.min(6, p.mean));
  const sd = Math.max(SD_MIN, Math.min(SD_MAX, p.sd));
  const v = sd * sd;
  const em = Math.exp(mu);
  let la = Math.log(Math.max(0.05, (1 + em) / v));
  let lb = Math.log(Math.max(0.05, (1 + em) / (em * v)));
  for (let it = 0; it < 60; it++) {
    const a = Math.exp(la);
    const b = Math.exp(lb);
    const f1 = digamma(a) - digamma(b) - mu;
    const f2 = trigamma(a) + trigamma(b) - v;
    if (Math.abs(f1) < 1e-11 && Math.abs(f2) < 1e-11 * Math.max(1, v)) break;
    // Jacobian with respect to (log a, log b).
    const j11 = trigamma(a) * a;
    const j12 = -trigamma(b) * b;
    const j21 = tetragamma(a) * a;
    const j22 = tetragamma(b) * b;
    const det = j11 * j22 - j12 * j21;
    let da = (f1 * j22 - f2 * j12) / det;
    let db = (j11 * f2 - j21 * f1) / det;
    const step = Math.max(Math.abs(da), Math.abs(db));
    if (step > 1) {
      da /= step;
      db /= step;
    }
    la -= da;
    lb -= db;
  }
  return { a: Math.exp(la), b: Math.exp(lb) };
}

/** Mean and sd of logit(theta) for theta ~ Beta(a, b). */
export function normalFromBeta(p: BetaPrior): NormalPrior {
  return { mean: digamma(p.a) - digamma(p.b), sd: Math.sqrt(trigamma(p.a) + trigamma(p.b)) };
}

/** Calibration of a predictor against past tests: psi_true ~ N(intercept + slope * pred, residualSd^2). */
export interface PriorCalibration {
  intercept: number;
  slope: number;
  residualSd: number;
  /** Spread of true effects when no prediction is used (the human-only mixing width). */
  flatSd: number;
  /** Correlation of the predictor with observed psi on the calibration tests. */
  corr: number;
  nTests: number;
}

export interface CalibrationPoint {
  /** Predicted psi (out of fold). */
  pred: number;
  /** Observed psi from the full test. */
  psi: number;
  /** Sampling variance of the observed psi. */
  se2: number;
}

/**
 * Fit the prior map on past tests where both the prediction and the human result exist.
 * Least squares of observed psi on prediction; the sampling noise of observed psi is
 * independent of the prediction, so the slope is unbiased, and it is subtracted from the
 * residual variance (method of moments) to get the spread of the true effects.
 */
export function calibrate(points: CalibrationPoint[]): PriorCalibration {
  const n = points.length;
  if (n < 10) throw new Error(`calibration needs at least 10 past tests, got ${n}`);
  let mx = 0;
  let my = 0;
  let mse = 0;
  for (const p of points) {
    mx += p.pred / n;
    my += p.psi / n;
    mse += p.se2 / n;
  }
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let s00 = 0;
  for (const p of points) {
    sxx += (p.pred - mx) ** 2;
    sxy += (p.pred - mx) * (p.psi - my);
    syy += (p.psi - my) ** 2;
    s00 += p.psi * p.psi;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const resVar = (syy - slope * sxy) / Math.max(1, n - 2);
  const residualSd = Math.sqrt(Math.max(SD_MIN ** 2, resVar - mse));
  const flatSd = Math.sqrt(Math.max(SD_MIN ** 2, s00 / n - mse));
  const corr = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  return { intercept, slope, residualSd, flatSd, corr, nTests: n };
}

/** The prior a calibrated predictor implies for one new test. */
export function priorFor(cal: PriorCalibration, pred: number): NormalPrior {
  return { mean: cal.intercept + cal.slope * pred, sd: cal.residualSd };
}

/** The human-only mixing prior: centred on no difference, as wide as real effects. */
export function flatPrior(cal: PriorCalibration): NormalPrior {
  return { mean: 0, sd: cal.flatSd };
}
