// One replayed test: the same human stream is fed to every method at once (common random
// numbers), so differences between methods are not seed noise.

import { Rng } from "./rng.ts";
import { PairStream } from "./stream.ts";
import { zStat } from "./baselines.ts";
import type { Mixture } from "./prior.ts";

export interface ReplayInput {
  pA: number;
  pB: number;
  /** Humans per arm available (the arm's real impressions). */
  cap: number;
  /** One mixing prior per sequential method. */
  priors: Mixture[];
  alpha: number;
  /** Fixed-size z-test: humans per arm. */
  fixedN: number;
  /** Peeking z-test: look every this many humans per arm. */
  peekEvery: number;
  /** Log-odds ratio the confidence sequences should cover. */
  psiTrue: number;
}

export interface MethodOutcome {
  /** Humans per arm when the verdict was reached, or null if the budget ran out. */
  stopAt: number | null;
  winner: "A" | "B" | null;
}

export interface ReplayResult {
  seq: MethodOutcome[];
  /** Whether each prior's confidence sequence held the true psi at every step up to the cap. */
  covered: boolean[];
  fixed: MethodOutcome;
  peek: MethodOutcome;
}

const Z975 = 1.959963984540054;

export function replay(inp: ReplayInput, rng: Rng): ReplayResult {
  const P = inp.priors.length;
  const thr = Math.log(1 / inp.alpha);
  // Flatten the components of every method's mixture.
  const compA: number[] = [];
  const compB: number[] = [];
  const compM: number[] = [];
  const compL: number[] = [];
  inp.priors.forEach((mix, j) => {
    for (const c of mix) {
      compA.push(c.a);
      compB.push(c.b);
      compM.push(j);
      compL.push(Math.log(c.w));
    }
  });
  const C = compA.length;
  const cl = Float64Array.from(compL);
  const lm = new Float64Array(P);
  const mx = new Float64Array(P);
  const acc = new Float64Array(P);
  const seq: MethodOutcome[] = inp.priors.map(() => ({ stopAt: null, winner: null }));
  const covered = new Array<boolean>(P).fill(true);
  const theta = 1 / (1 + Math.exp(-inp.psiTrue));
  const lT = Math.log(theta);
  const l1T = Math.log(1 - theta);
  let gTrue = 0;
  let m = 0;
  let k = 0;
  let cA = 0;
  let cB = 0;
  const fixedN = Math.min(inp.fixedN, inp.cap);
  const fixed: MethodOutcome = { stopAt: null, winner: null };
  let fixedDone = false;
  const peek: MethodOutcome = { stopAt: null, winner: null };
  let nextPeek = inp.peekEvery;
  const zDecide = (n: number, o: MethodOutcome) => {
    const z = zStat(cA, cB, n);
    if (Math.abs(z) >= Z975) {
      o.stopAt = n;
      o.winner = z > 0 ? "B" : "A";
      return true;
    }
    return false;
  };
  const stream = new PairStream(inp.pA, inp.pB, rng);
  for (;;) {
    const ev = stream.next();
    const tPrev = Math.min(ev.t - 1, inp.cap);
    // Looks that happen before this pair see the current counts.
    while (peek.stopAt === null && nextPeek <= tPrev) {
      if (zDecide(nextPeek, peek)) break;
      nextPeek += inp.peekEvery;
    }
    if (!fixedDone && fixedN <= tPrev) {
      fixedDone = true;
      if (!zDecide(fixedN, fixed)) fixed.stopAt = null;
    }
    if (ev.t > inp.cap) break;
    cA += ev.xA;
    cB += ev.xB;
    if (ev.xA !== ev.xB) {
      const bWon = ev.xB === 1;
      for (let c = 0; c < C; c++) {
        const a = compA[c];
        const b = compB[c];
        cl[c] += bWon ? Math.log((a + k) / (a + b + m)) : Math.log((b + m - k) / (a + b + m));
      }
      // Per-method log-sum-exp over its components.
      mx.fill(-Infinity);
      acc.fill(0);
      for (let c = 0; c < C; c++) if (cl[c] > mx[compM[c]]) mx[compM[c]] = cl[c];
      for (let c = 0; c < C; c++) acc[compM[c]] += Math.exp(cl[c] - mx[compM[c]]);
      for (let j = 0; j < P; j++) lm[j] = mx[j] + Math.log(acc[j]);
      if (bWon) {
        k++;
        gTrue += lT;
      } else gTrue += l1T;
      m++;
      const le0 = m * Math.LN2;
      for (let j = 0; j < P; j++) {
        if (seq[j].stopAt === null && lm[j] + le0 >= thr) {
          seq[j].stopAt = ev.t;
          seq[j].winner = 2 * k > m ? "B" : "A";
        }
        if (covered[j] && lm[j] - gTrue >= thr) covered[j] = false;
      }
    }
  }
  return { seq, covered, fixed, peek };
}
