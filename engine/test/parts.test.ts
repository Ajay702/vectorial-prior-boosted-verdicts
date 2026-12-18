import { describe, it, expect } from "vitest";
import { lgamma, digamma, trigamma, normCdf, normQuantile } from "../src/special.ts";
import { betaFromNormal, normalFromBeta, calibrate, priorFor } from "../src/prior.ts";
import { Rng } from "../src/rng.ts";
import { PairStream } from "../src/stream.ts";
import { forecast } from "../src/forecast.ts";
import { MixtureTest } from "../src/eprocess.ts";
import { fixedSampleSize, zTestP } from "../src/baselines.ts";
import { parseCsv } from "../src/data.ts";
import { HeadlineModel } from "../src/textmodel.ts";
import { wilson } from "../src/stats.ts";

describe("special functions", () => {
  it("lgamma, digamma, trigamma match known values", () => {
    expect(lgamma(1)).toBeCloseTo(0, 12);
    expect(lgamma(10)).toBeCloseTo(Math.log(362880), 10);
    expect(lgamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 10);
    expect(digamma(1)).toBeCloseTo(-0.5772156649015329, 10);
    expect(trigamma(1)).toBeCloseTo((Math.PI * Math.PI) / 6, 10);
  });
  it("normal quantile inverts the CDF", () => {
    for (const p of [0.001, 0.025, 0.2, 0.5, 0.8, 0.975, 0.999]) expect(normCdf(normQuantile(p))).toBeCloseTo(p, 6);
    expect(normQuantile(0.975)).toBeCloseTo(1.959964, 5);
  });
});

describe("priors", () => {
  it("betaFromNormal matches the mean and sd of logit(theta)", () => {
    for (const [mean, sd] of [[0, 0.4], [0.3, 0.1], [-1.2, 0.8], [0.05, 0.03], [2, 1.5]]) {
      const back = normalFromBeta(betaFromNormal({ mean, sd }));
      expect(back.mean).toBeCloseTo(mean, 6);
      expect(back.sd).toBeCloseTo(sd, 6);
    }
  });
  it("calibration recovers a planted linear relation and spread", () => {
    const rng = new Rng(3);
    const pts = Array.from({ length: 4000 }, () => {
      const pred = 0.2 * rng.normal();
      const se2 = 0.01;
      return { pred, psi: 0.05 + 1.5 * pred + 0.3 * rng.normal() + Math.sqrt(se2) * rng.normal(), se2 };
    });
    const c = calibrate(pts);
    expect(c.slope).toBeCloseTo(1.5, 1);
    expect(c.intercept).toBeCloseTo(0.05, 1);
    expect(c.residualSd).toBeCloseTo(0.3, 1);
    expect(priorFor(c, 0.1).mean).toBeCloseTo(0.05 + 0.15, 1);
  });
});

describe("replay stream", () => {
  it("produces each arm's conversion rate", () => {
    const s = new PairStream(0.03, 0.07, new Rng(1));
    let a = 0;
    let b = 0;
    let t = 0;
    for (;;) {
      const ev = s.next();
      if (ev.t > 200000) break;
      a += ev.xA;
      b += ev.xB;
      t = ev.t;
    }
    expect(a / t).toBeCloseTo(0.03, 2);
    expect(b / t).toBeCloseTo(0.07, 2);
  });
  it("binomial and beta samplers have the right means", () => {
    const r = new Rng(2);
    let s = 0;
    let sb = 0;
    for (let i = 0; i < 4000; i++) {
      s += r.binomial(500, 0.03);
      sb += r.beta(2, 6);
    }
    expect(s / 4000).toBeCloseTo(15, 0);
    expect(sb / 4000).toBeCloseTo(0.25, 2);
  });
});

describe("humans-still-needed forecast", () => {
  const prior = [{ w: 1, ...betaFromNormal({ mean: 0, sd: 0.4 }) }];
  it("returns zero once the verdict is in", () => {
    const t = new MixtureTest(prior);
    t.observeCounts(0, 0, 40, 0);
    const f = forecast({ prior, alpha: 0.05, n: 40, m: 40, k: 40, componentLogs: t.componentLogs, budget: 1000, q0: 0.05 });
    expect(f.pVerdict).toBe(1);
    expect(f.median).toBe(0);
  });
  it("is more hopeful with more budget and after evidence for a winner", () => {
    const base = { prior, alpha: 0.05, n: 0, m: 0, k: 0, componentLogs: [0], q0: 0.05, sims: 600, seed: 4 };
    const small = forecast({ ...base, budget: 500 });
    const big = forecast({ ...base, budget: 20000 });
    expect(big.pVerdict).toBeGreaterThan(small.pVerdict);
    const t = new MixtureTest(prior);
    t.observeCounts(0, 10, 25, 965);
    const lean = forecast({ ...base, n: 1000, m: 35, k: 25, componentLogs: t.componentLogs, budget: 3000 });
    const t2 = new MixtureTest(prior);
    t2.observeCounts(0, 17, 18, 965);
    const even = forecast({ ...base, n: 1000, m: 35, k: 18, componentLogs: t2.componentLogs, budget: 3000 });
    expect(lean.pVerdict).toBeGreaterThan(even.pVerdict);
  });
});

describe("baselines and helpers", () => {
  it("fixed sample size matches the textbook formula", () => {
    // p = 0.10 vs 0.12, alpha 0.05, power 0.8: about 3,841 per arm.
    expect(Math.abs(fixedSampleSize(0.1, 0.02) - 3841)).toBeLessThan(5);
  });
  it("z-test p-value", () => {
    expect(zTestP(100, 1000, 100, 1000)).toBeCloseTo(1, 6);
    expect(zTestP(100, 1000, 140, 1000)).toBeLessThan(0.01);
  });
  it("Wilson interval brackets the proportion", () => {
    const [lo, hi] = wilson(5, 100);
    expect(lo).toBeLessThan(0.05);
    expect(hi).toBeGreaterThan(0.05);
    expect(lo).toBeGreaterThan(0);
  });
  it("CSV parser handles quotes, commas and newlines", () => {
    const rows = parseCsv('a,b,c\n1,"x, ""y""",3\n2,"line\nbreak",4\n');
    expect(rows).toEqual([["a", "b", "c"], ["1", 'x, "y"', "3"], ["2", "line\nbreak", "4"]]);
  });
  it("headline model learns a planted word effect", () => {
    const rng = new Rng(6);
    const words = ["cats", "dogs", "news", "today", "story", "city", "plan", "money", "school", "game"];
    const tests = Array.from({ length: 300 }, (_, i) => {
      const arms = Array.from({ length: 3 }, () => {
        const h = Array.from({ length: 5 }, () => words[Math.floor(rng.next() * words.length)]).join(" ") + (rng.next() < 0.5 ? " amazing" : "");
        const p = h.includes("amazing") ? 0.03 : 0.015;
        return { headline: h, impressions: 20000, clicks: rng.binomial(20000, p) };
      });
      return { id: String(i), week: 1, created: "", a: arms[0], b: arms[1], arms };
    });
    const m = new HeadlineModel(1, 2).fit(tests);
    expect(m.score("cats news amazing") - m.score("cats news")).toBeGreaterThan(0.3);
  });
});
