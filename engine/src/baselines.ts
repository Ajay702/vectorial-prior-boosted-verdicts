// Baselines the verdict engine is compared with.

import { normCdf, normQuantile } from "./special.ts";

/** Two-proportion z statistic (pooled), B minus A. */
export function zStat(convA: number, convB: number, n: number): number {
  if (n <= 0) return 0;
  const pool = (convA + convB) / (2 * n);
  const se = Math.sqrt(pool * (1 - pool) * (2 / n));
  return se > 0 ? (convB - convA) / n / se : 0;
}

/** Two-sided p-value of the pooled z-test with unequal arm sizes. */
export function zTestP(cA: number, nA: number, cB: number, nB: number): number {
  const pool = (cA + cB) / (nA + nB);
  const se = Math.sqrt(pool * (1 - pool) * (1 / nA + 1 / nB));
  if (!(se > 0)) return 1;
  const z = (cB / nB - cA / nA) / se;
  return 2 * (1 - normCdf(Math.abs(z)));
}

/** Humans per arm for a fixed two-sided z-test with the given power at rate p and difference delta. */
export function fixedSampleSize(p: number, delta: number, alpha = 0.05, power = 0.8): number {
  const z = normQuantile(1 - alpha / 2) + normQuantile(power);
  const p2 = p + delta;
  return Math.ceil((z * z * (p * (1 - p) + p2 * (1 - p2))) / (delta * delta));
}

/** Simulation-only verdict: ship whichever variant the simulator predicts is better. */
export function simulationOnlyWinner(predPsi: number): "A" | "B" | null {
  if (predPsi > 0) return "B";
  if (predPsi < 0) return "A";
  return null;
}
