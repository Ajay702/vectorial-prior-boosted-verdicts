// The verdict engine: a paired, Beta-mixture sequential probability ratio test for two
// Bernoulli arms.
//
// Pair the i-th human of arm A with the i-th human of arm B. A pair is "discordant" when
// exactly one of the two converted. Whatever the two rates are, the discordant pairs are
// i.i.d. coin flips with
//     theta = P(B converted | discordant) = pB(1-pA) / (pB(1-pA) + pA(1-pB)) = expit(psi),
// where psi is the log odds ratio. Equal rates <=> theta = 1/2, exactly, with no normal
// approximation. For any fixed mixing distribution pi on theta,
//     E_n(theta0) = integral of prod_i  f_theta(x_i) / f_theta0(x_i)  dpi(theta)
// is a nonnegative martingale with mean 1 when theta0 is true, so by Ville's inequality
// P(sup_n E_n(theta0) >= 1/alpha) <= alpha. Stopping when E_n(1/2) >= 1/alpha therefore
// keeps the false-winner rate at or below alpha at any stopping time, however often you
// look, and {theta0 : E_n(theta0) < 1/alpha} is a confidence sequence for theta.
// With pi a finite mixture of Betas the integral has a closed form, updated in O(1) per
// human pair and component.

import { logit, expit } from "./special.ts";
import type { BetaPrior, Mixture } from "./prior.ts";

export interface TestState {
  /** Complete pairs seen (= humans per arm). */
  n: number;
  /** Discordant pairs. */
  m: number;
  /** Discordant pairs that B won. */
  k: number;
  /** Conversions per arm, for display. */
  convA: number;
  convB: number;
}

export interface Verdict {
  state: TestState;
  /** E-value against "no difference". */
  eValue: number;
  decided: boolean;
  winner: "A" | "B" | null;
  /** Anytime-valid interval for psi (log odds ratio, B vs A), running intersection. */
  cs: [number, number];
}

const LN2 = Math.LN2;

export function logSumExp(xs: ArrayLike<number>): number {
  let mx = -Infinity;
  for (let i = 0; i < xs.length; i++) if (xs[i] > mx) mx = xs[i];
  if (mx === -Infinity) return mx;
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += Math.exp(xs[i] - mx);
  return mx + Math.log(s);
}

function asMixture(p: BetaPrior | Mixture): Mixture {
  return Array.isArray(p) ? p : [{ w: 1, a: p.a, b: p.b }];
}

export class MixtureTest {
  readonly mixture: Mixture;
  readonly alpha: number;
  readonly logThreshold: number;
  private st: TestState = { n: 0, m: 0, k: 0, convA: 0, convB: 0 };
  /** Per component: log w_j + log of its Beta-Bernoulli marginal of the discordant outcomes. */
  private comp: Float64Array;
  private csLo = -Infinity;
  private csHi = Infinity;
  private stopped: Verdict | null = null;

  constructor(prior: BetaPrior | Mixture, alpha = 0.05) {
    this.mixture = asMixture(prior);
    if (!this.mixture.length) throw new Error("empty mixture");
    let wsum = 0;
    for (const c of this.mixture) {
      if (!(c.a > 0 && c.b > 0 && c.w > 0)) throw new Error("mixture components need w, a, b > 0");
      wsum += c.w;
    }
    if (Math.abs(wsum - 1) > 1e-9) throw new Error("mixture weights must sum to 1");
    if (!(alpha > 0 && alpha < 1)) throw new Error("alpha must be in (0, 1)");
    this.alpha = alpha;
    this.logThreshold = Math.log(1 / alpha);
    this.comp = Float64Array.from(this.mixture.map((c) => Math.log(c.w)));
  }

  get state(): TestState {
    return { ...this.st };
  }

  /** log of the mixture marginal likelihood of the discordant outcomes. */
  get logMix(): number {
    return logSumExp(this.comp);
  }

  /** Per-component log terms (for the forecaster's posterior). */
  get componentLogs(): Float64Array {
    return Float64Array.from(this.comp);
  }

  private step(bWon: boolean): void {
    const s = this.st;
    for (let j = 0; j < this.mixture.length; j++) {
      const { a, b } = this.mixture[j];
      // Sequential Beta-Bernoulli predictive: P(B wins next | k of m) = (a+k)/(a+b+m).
      this.comp[j] += bWon ? Math.log((a + s.k) / (a + b + s.m)) : Math.log((b + s.m - s.k) / (a + b + s.m));
    }
    if (bWon) s.k++;
    s.m++;
  }

  /** Add one pair: xA, xB are 0/1 outcomes of the next human in each arm. */
  observePair(xA: 0 | 1, xB: 0 | 1): void {
    const s = this.st;
    s.n++;
    s.convA += xA;
    s.convB += xB;
    if (xA !== xB) this.step(xB === 1);
  }

  /** Add many pairs at once from counts of each pair type (order inside the batch does not matter). */
  observeCounts(both: number, onlyA: number, onlyB: number, neither: number): void {
    const s = this.st;
    s.n += both + onlyA + onlyB + neither;
    s.convA += both + onlyA;
    s.convB += both + onlyB;
    for (let i = 0; i < onlyB; i++) this.step(true);
    for (let i = 0; i < onlyA; i++) this.step(false);
  }

  /** log E_n(theta0). */
  logE(theta0: number): number {
    const { m, k } = this.st;
    let ll = 0;
    if (k > 0) ll += k * Math.log(theta0);
    if (m - k > 0) ll += (m - k) * Math.log(1 - theta0);
    return this.logMix - ll;
  }

  /** log E_n against equal rates (theta0 = 1/2). */
  logE0(): number {
    return this.logMix + this.st.m * LN2;
  }

  /** Confidence set for theta at the current time: {theta0 : log E_n(theta0) < log(1/alpha)}. */
  private csTheta(): [number, number] {
    const { m, k } = this.st;
    if (m === 0) return [0, 1];
    const t = this.logThreshold;
    const lm = this.logMix;
    const mle = k / m;
    const le = (th: number) => lm - ((k > 0 ? k * Math.log(th) : 0) + (m - k > 0 ? (m - k) * Math.log(1 - th) : 0));
    // log E is convex in theta0 with its minimum at the MLE, where it is <= 0 < t (a mixture
    // never beats the best single theta), so each side has at most one crossing.
    const solve = (inside: number, outside: number): number => {
      for (let i = 0; i < 80; i++) {
        const mid = (inside + outside) / 2;
        if (le(mid) < t) inside = mid;
        else outside = mid;
      }
      return (inside + outside) / 2;
    };
    const eps = 1e-12;
    const lower = k === 0 || le(eps) < t ? 0 : solve(Math.max(mle, eps), eps);
    const upper = k === m || le(1 - eps) < t ? 1 : solve(Math.min(mle, 1 - eps), 1 - eps);
    return [lower, upper];
  }

  /** Current verdict. Once a winner is declared the verdict is frozen. */
  verdict(): Verdict {
    if (this.stopped) return this.stopped;
    const [tl, th] = this.csTheta();
    const lo = tl <= 0 ? -Infinity : logit(tl);
    const hi = th >= 1 ? Infinity : logit(th);
    // Intersecting with earlier sets stays valid: all of them hold at once w.p. >= 1 - alpha.
    this.csLo = Math.max(this.csLo, lo);
    this.csHi = Math.min(this.csHi, hi);
    const le0 = this.logE0();
    const decided = le0 >= this.logThreshold;
    const winner = decided ? (this.st.k * 2 > this.st.m ? "B" : "A") : null;
    const v: Verdict = {
      state: this.state,
      eValue: Math.exp(Math.min(le0, 700)),
      decided,
      winner,
      cs: [this.csLo, this.csHi],
    };
    if (decided) this.stopped = v;
    return v;
  }
}

/** psi interval -> odds ratio interval, the form shown to users ("B's odds are 1.08x to 1.31x A's"). */
export function oddsRatio(cs: [number, number]): [number, number] {
  return [Math.exp(cs[0]), Math.exp(cs[1])];
}

/** theta for given arm rates. */
export function thetaOf(pA: number, pB: number): number {
  const wB = pB * (1 - pA);
  const wA = pA * (1 - pB);
  return wB / (wA + wB);
}

export { expit };

/**
 * Pairs humans in arrival order when they come in per arm (a Prolific panel, live traffic).
 * Valid when assignment to arms is random: arrival order within an arm is then exchangeable.
 */
export class PairBuffer {
  private qa: (0 | 1)[] = [];
  private qb: (0 | 1)[] = [];
  private readonly test: MixtureTest;
  constructor(test: MixtureTest) {
    this.test = test;
  }
  push(arm: "A" | "B", x: 0 | 1): void {
    (arm === "A" ? this.qa : this.qb).push(x);
    while (this.qa.length && this.qb.length) this.test.observePair(this.qa.shift()!, this.qb.shift()!);
  }
  get waiting(): { A: number; B: number } {
    return { A: this.qa.length, B: this.qb.length };
  }
}
