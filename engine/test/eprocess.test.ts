import { describe, it, expect } from "vitest";
import { MixtureTest, thetaOf } from "../src/eprocess.ts";
import { betaFromNormal, robustMixture, single, type Mixture } from "../src/prior.ts";
import { Rng } from "../src/rng.ts";
import { PairStream } from "../src/stream.ts";
import { replay } from "../src/replay.ts";

const LOG20 = Math.log(20);

/** Feed a stream to a test until `pairs` pairs; returns sup of log E0 and whether the CS ever missed psi. */
function run(mix: Mixture, pA: number, pB: number, pairs: number, seed: number) {
  const test = new MixtureTest(mix, 0.05);
  const s = new PairStream(pA, pB, new Rng(seed));
  const psi = Math.log(pB / (1 - pB)) - Math.log(pA / (1 - pA));
  const th = 1 / (1 + Math.exp(-psi));
  let sup = -Infinity;
  let miss = false;
  for (;;) {
    const ev = s.next();
    if (ev.t > pairs) break;
    test.observePair(ev.xA, ev.xB);
    sup = Math.max(sup, test.logE0());
    if (test.logE(th) >= LOG20) miss = true;
  }
  return { sup, miss, test };
}

const flat = single(betaFromNormal({ mean: 0, sd: 0.4 }));
// A sharp prior that is confidently wrong: the adversarial case.
const wrongSharp = single(betaFromNormal({ mean: 0.6, sd: 0.05 }));
const robustWrong = robustMixture({ mean: -0.5, sd: 0.1 }, { mean: 0, sd: 0.4 }, 0.9);

describe("mixture e-process under the null (equal rates)", () => {
  for (const [name, mix] of [["flat", flat], ["confidently wrong", wrongSharp], ["robust, wrong", robustWrong]] as const) {
    it(`keeps P(ever crossing 1/alpha) <= alpha with continuous peeking: ${name}`, () => {
      const R = 3000;
      let hits = 0;
      for (let r = 0; r < R; r++) if (run(mix, 0.05, 0.05, 4000, 1000 + r).sup >= LOG20) hits++;
      const se = Math.sqrt((0.05 * 0.95) / R);
      expect(hits / R).toBeLessThanOrEqual(0.05 + 3 * se);
    });
  }

  it("has mean 1 at a fixed time (martingale, Monte Carlo)", () => {
    // E[E_n] = 1 for a fixed number of discordant pairs under theta = 1/2.
    const R = 20000;
    let sum = 0;
    const rng = new Rng(5);
    for (let r = 0; r < R; r++) {
      const t = new MixtureTest(flat, 0.05);
      for (let i = 0; i < 30; i++) {
        const x = rng.next() < 0.5 ? 1 : 0;
        t.observePair(x, (1 - x) as 0 | 1);
      }
      sum += Math.exp(t.logE0());
    }
    expect(sum / R).toBeLessThan(1.1);
    expect(sum / R).toBeGreaterThan(0.9);
  });

  it("is exactly a martingale: E[E_{m+1} | past] = E_m when theta = 1/2", () => {
    const t = new MixtureTest(robustWrong, 0.05);
    const seq: [0 | 1, 0 | 1][] = [[1, 0], [0, 1], [0, 1], [1, 0], [0, 1], [0, 1], [0, 1]];
    for (const [a, b] of seq) t.observePair(a, b);
    const e = Math.exp(t.logE0());
    const up = new MixtureTest(robustWrong, 0.05);
    const down = new MixtureTest(robustWrong, 0.05);
    for (const [a, b] of seq) {
      up.observePair(a, b);
      down.observePair(a, b);
    }
    up.observePair(0, 1);
    down.observePair(1, 0);
    const next = 0.5 * Math.exp(up.logE0()) + 0.5 * Math.exp(down.logE0());
    expect(next).toBeCloseTo(e, 10);
  });
});

describe("confidence sequence", () => {
  it("covers the true log odds ratio at every step with probability >= 95%", () => {
    const R = 1500;
    let miss = 0;
    for (let r = 0; r < R; r++) if (run(flat, 0.03, 0.04, 5000, 9000 + r).miss) miss++;
    expect(miss / R).toBeLessThanOrEqual(0.05);
  });

  it("covers even when the prior is confidently wrong", () => {
    const R = 1500;
    let miss = 0;
    for (let r = 0; r < R; r++) if (run(wrongSharp, 0.03, 0.025, 5000, 19000 + r).miss) miss++;
    expect(miss / R).toBeLessThanOrEqual(0.05);
  });

  it("has endpoints where the e-value equals 1/alpha and contains the MLE", () => {
    const { test } = run(flat, 0.02, 0.03, 3000, 3);
    const v = test.verdict();
    const st = test.state;
    const mle = Math.log(st.k / (st.m - st.k));
    expect(v.cs[0]).toBeLessThan(mle);
    expect(v.cs[1]).toBeGreaterThan(mle);
    for (const end of v.cs) if (Number.isFinite(end)) expect(test.logE(1 / (1 + Math.exp(-end)))).toBeCloseTo(LOG20, 6);
  });

  it("only shrinks over time (running intersection)", () => {
    const test = new MixtureTest(flat, 0.05);
    const s = new PairStream(0.04, 0.05, new Rng(8));
    let prev: [number, number] = [-Infinity, Infinity];
    for (let i = 0; i < 300; i++) {
      const ev = s.next();
      test.observePair(ev.xA, ev.xB);
      const cs = test.verdict().cs;
      expect(cs[0]).toBeGreaterThanOrEqual(prev[0]);
      expect(cs[1]).toBeLessThanOrEqual(prev[1]);
      prev = cs;
    }
  });

  it("excludes no-difference exactly when a winner is declared", () => {
    const { test } = run(flat, 0.02, 0.045, 6000, 12);
    const v = test.verdict();
    expect(v.decided).toBe(true);
    expect(v.winner).toBe("B");
    expect(v.cs[0]).toBeGreaterThan(-1e-9);
  });
});

describe("prior effects", () => {
  it("robust mixture never falls below (1 - trust) times the human-only e-value", () => {
    const rng = new Rng(77);
    const human = { mean: 0, sd: 0.4 };
    const mix = robustMixture({ mean: 0.8, sd: 0.05 }, human, 0.75);
    const a = new MixtureTest(mix);
    const b = new MixtureTest(single(betaFromNormal(human)));
    for (let i = 0; i < 400; i++) {
      const x = rng.next() < 0.35 ? 1 : 0;
      a.observePair(x ? 0 : 1, x as 0 | 1);
      b.observePair(x ? 0 : 1, x as 0 | 1);
      expect(a.logE0()).toBeGreaterThanOrEqual(Math.log(0.25) + b.logE0() - 1e-9);
    }
  });

  it("a right prior stops sooner than the flat one on average; a wrong one later", () => {
    const pA = 0.02;
    const pB = 0.028;
    const psi = Math.log(pB / (1 - pB)) - Math.log(pA / (1 - pA));
    const human = { mean: 0, sd: 0.4 };
    const priors = [
      single(betaFromNormal(human)),
      robustMixture({ mean: psi, sd: 0.1 }, human, 0.75),
      robustMixture({ mean: -psi, sd: 0.1 }, human, 0.75),
    ];
    const tot = [0, 0, 0];
    for (let s = 0; s < 400; s++) {
      const r = replay({ pA, pB, cap: 20000, priors, alpha: 0.05, fixedN: 1, peekEvery: 1e9, psiTrue: psi }, new Rng(s));
      r.seq.forEach((o, j) => (tot[j] += o.stopAt ?? 20000));
    }
    expect(tot[1]).toBeLessThan(0.9 * tot[0]);
    expect(tot[2]).toBeGreaterThan(tot[0]);
  });
});

describe("bookkeeping", () => {
  it("observeCounts equals pair-by-pair updates (order inside a batch does not matter)", () => {
    const mix = robustMixture({ mean: 0.2, sd: 0.2 }, { mean: 0, sd: 0.4 }, 0.5);
    const a = new MixtureTest(mix);
    const b = new MixtureTest(mix);
    const pairs: [0 | 1, 0 | 1][] = [[1, 1], [0, 1], [1, 0], [0, 0], [0, 1], [0, 1], [0, 0], [1, 0], [0, 1]];
    for (const [x, y] of pairs) a.observePair(x, y);
    b.observeCounts(1, 2, 4, 2);
    expect(b.logMix).toBeCloseTo(a.logMix, 10);
    expect(b.state).toEqual(a.state);
  });

  it("replay's decision matches MixtureTest fed the same humans", () => {
    const pA = 0.03;
    const pB = 0.05;
    const prior = single(betaFromNormal({ mean: 0, sd: 0.4 }));
    for (let seed = 0; seed < 30; seed++) {
      const r = replay({ pA, pB, cap: 3000, priors: [prior], alpha: 0.05, fixedN: 1, peekEvery: 1e9, psiTrue: 0 }, new Rng(seed));
      const test = new MixtureTest(prior);
      const s = new PairStream(pA, pB, new Rng(seed));
      let stop: number | null = null;
      for (;;) {
        const ev = s.next();
        if (ev.t > 3000) break;
        test.observePair(ev.xA, ev.xB);
        if (stop === null && test.verdict().decided) stop = ev.t;
      }
      expect(r.seq[0].stopAt).toBe(stop);
    }
  });

  it("theta is P(B converted | exactly one converted)", () => {
    expect(thetaOf(0.1, 0.1)).toBeCloseTo(0.5, 12);
    const pA = 0.02;
    const pB = 0.03;
    expect(Math.log(thetaOf(pA, pB) / (1 - thetaOf(pA, pB)))).toBeCloseTo(Math.log((pB / (1 - pB)) / (pA / (1 - pA))), 12);
  });

  it("rejects invalid priors", () => {
    expect(() => new MixtureTest([{ w: 0.5, a: 1, b: 1 }])).toThrow();
    expect(() => new MixtureTest({ a: -1, b: 1 })).toThrow();
  });
});
