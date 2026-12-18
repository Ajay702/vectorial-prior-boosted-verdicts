// Uncertainty for reported metrics.

import { Rng } from "./rng.ts";

/** Wilson score interval for a binomial proportion. */
export function wilson(successes: number, n: number, z = 1.959963984540054): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/**
 * Cluster bootstrap over tests: each test contributes (numerator, denominator) summed over
 * its replays; tests are resampled with replacement. Returns the 2.5% and 97.5% quantiles
 * of sum(num)/sum(den).
 */
export function clusterBootstrap(num: ArrayLike<number>, den: ArrayLike<number>, reps = 1000, seed = 7): [number, number] {
  const n = num.length;
  const rng = new Rng(seed);
  const vals: number[] = [];
  for (let r = 0; r < reps; r++) {
    let sn = 0;
    let sd = 0;
    for (let i = 0; i < n; i++) {
      const j = Math.floor(rng.next() * n);
      sn += num[j];
      sd += den[j];
    }
    vals.push(sd > 0 ? sn / sd : 0);
  }
  vals.sort((a, b) => a - b);
  return [vals[Math.floor(0.025 * reps)], vals[Math.floor(0.975 * reps) - 1]];
}

/** Bootstrap of a ratio of two paired per-test totals, e.g. humans(boosted)/humans(flat). */
export function ratioBootstrap(x: ArrayLike<number>, y: ArrayLike<number>, reps = 1000, seed = 11): [number, number] {
  return clusterBootstrap(x, y, reps, seed);
}

export function quantile(sorted: ArrayLike<number>, p: number): number {
  if (sorted.length === 0) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[i];
}

/** Bootstrap CI for a quantile of pooled values grouped by test. */
export function quantileBootstrap(groups: number[][], p: number, reps = 400, seed = 13): [number, number] {
  const rng = new Rng(seed);
  const n = groups.length;
  const vals: number[] = [];
  for (let r = 0; r < reps; r++) {
    const pool: number[] = [];
    for (let i = 0; i < n; i++) {
      const g = groups[Math.floor(rng.next() * n)];
      for (const v of g) pool.push(v);
    }
    pool.sort((a, b) => a - b);
    vals.push(quantile(pool, p));
  }
  vals.sort((a, b) => a - b);
  return [vals[Math.floor(0.025 * reps)], vals[Math.floor(0.975 * reps) - 1]];
}

export function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}
