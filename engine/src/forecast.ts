// "Humans still needed": the predictive distribution of when the test will stop.
//
// The mixing prior doubles as a Bayesian prior, so after k of m discordant pairs went to B
// the posterior of theta is Beta(a + k, b + m - k). The rate of discordant pairs q gets a
// Beta posterior too, from a weak prior centred on what past tests looked like. Each
// simulated future draws theta and q, replays the e-process forward from the current state
// and records when (if ever, within the budget) it crosses 1/alpha.

import { Rng } from "./rng.ts";
import type { Mixture } from "./prior.ts";

export interface ForecastInput {
  prior: Mixture;
  alpha: number;
  /** Current state: pairs, discordant pairs, B wins among them. */
  n: number;
  m: number;
  k: number;
  /** Per-component log terms from MixtureTest.componentLogs. */
  componentLogs: ArrayLike<number>;
  /** Humans per arm available in total (the test's budget). */
  budget: number;
  /** Prior guess of the discordant-pair rate and its weight in pseudo-pairs. */
  q0: number;
  qWeight?: number;
  /**
   * Optional empirical-Bayes draws: plausible psi values for this test (prediction + past
   * residuals) and plausible discordance rates (from past tests). When given, they replace
   * the Beta posteriors and are reweighted by the likelihood of the data seen so far. This
   * only changes the forecast, never the test's validity.
   */
  psiSamples?: ArrayLike<number>;
  qSamples?: ArrayLike<number>;
  sims?: number;
  seed?: number;
}

export interface Forecast {
  /** P(a verdict is reached within the budget). */
  pVerdict: number;
  /** Quantiles of additional humans per arm over all futures; null means "not within the budget". */
  median: number | null;
  q10: number | null;
  q90: number | null;
  /** Sorted additional humans for futures that stopped; the rest ran out of budget. */
  samples: number[];
  sims: number;
}

export function forecast(inp: ForecastInput): Forecast {
  const sims = inp.sims ?? 400;
  const rng = new Rng(inp.seed ?? 1);
  const w = inp.qWeight ?? 400;
  const qa = inp.q0 * w + inp.m;
  const qb = (1 - inp.q0) * w + Math.max(0, inp.n - inp.m);
  const mix = inp.prior;
  const C = mix.length;
  const thr = Math.log(1 / inp.alpha);
  const out: number[] = [];
  const room = inp.budget - inp.n;
  const lse = (xs: ArrayLike<number>) => {
    let mx = -Infinity;
    for (let i = 0; i < xs.length; i++) mx = Math.max(mx, xs[i]);
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += Math.exp(xs[i] - mx);
    return mx + Math.log(s);
  };
  const lm0 = lse(inp.componentLogs);
  if (lm0 + inp.m * Math.LN2 >= thr) {
    return { pVerdict: 1, median: 0, q10: 0, q90: 0, samples: [0], sims: 1 };
  }
  // Posterior component probabilities are proportional to exp(componentLogs).
  const post = Array.from(inp.componentLogs, (x) => Math.exp(x - lm0));
  const cl = new Float64Array(C);
  const drawer = (vals: ArrayLike<number> | undefined, loglik: (v: number) => number) => {
    if (!vals || !vals.length) return null;
    const lw = Array.from(vals, loglik);
    const mx = Math.max(...lw);
    const cum: number[] = [];
    let acc = 0;
    for (const x of lw) cum.push((acc += Math.exp(x - mx)));
    return () => {
      const u = rng.next() * acc;
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < u) lo = mid + 1;
        else hi = mid;
      }
      return vals[lo];
    };
  };
  const drawPsi = drawer(inp.psiSamples, (psi) => {
    const th = 1 / (1 + Math.exp(-psi));
    return inp.k * Math.log(th) + (inp.m - inp.k) * Math.log(1 - th);
  });
  const drawQ = drawer(inp.qSamples, (q) => inp.m * Math.log(q) + (inp.n - inp.m) * Math.log(1 - q));
  for (let s = 0; s < sims; s++) {
    let theta: number;
    if (drawPsi) theta = 1 / (1 + Math.exp(-drawPsi()));
    else {
      let u = rng.next();
      let j = 0;
      while (j < C - 1 && u > post[j]) u -= post[j++];
      theta = rng.beta(mix[j].a + inp.k, mix[j].b + inp.m - inp.k);
    }
    const q = drawQ ? drawQ() : rng.beta(qa, qb);
    let t = 0;
    let m = inp.m;
    let k = inp.k;
    for (let c = 0; c < C; c++) cl[c] = inp.componentLogs[c];
    for (;;) {
      t += 1 + rng.geometric(q);
      if (t > room) break;
      const bWon = rng.next() < theta;
      for (let c = 0; c < C; c++) {
        const { a, b } = mix[c];
        cl[c] += bWon ? Math.log((a + k) / (a + b + m)) : Math.log((b + m - k) / (a + b + m));
      }
      if (bWon) k++;
      m++;
      if (lse(cl) + m * Math.LN2 >= thr) {
        out.push(t);
        break;
      }
    }
  }
  out.sort((x, y) => x - y);
  const qt = (p: number) => {
    const i = Math.floor(p * sims);
    return i < out.length ? out[i] : null;
  };
  return {
    pVerdict: out.length / sims,
    median: qt(0.5),
    q10: qt(0.1),
    q90: qt(0.9),
    samples: out,
    sims,
  };
}
