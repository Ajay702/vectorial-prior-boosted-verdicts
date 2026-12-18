// Full evaluation on the Upworthy Research Archive.
//
//   node engine/scripts/evaluate.ts                 # 200 seeds per test, writes results/*.json
//   node engine/scripts/evaluate.ts --seeds 40 --check --out /tmp/x   # quick run that asserts the claims
//
// Steps: load + clean -> split by week (first half calibrates, second half evaluates) ->
// cross-fitted headline model on the calibration half -> prior calibration -> seeded replay
// of A/B and A/A streams on held-out tests -> forecast calibration -> metrics JSON.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTests, truePsi, knownWinner, type AbTest } from "../src/data.ts";
import { HeadlineModel } from "../src/textmodel.ts";
import { calibrate, priorFor, flatPrior, betaFromNormal, robustMixture, single, type NormalPrior, type CalibrationPoint, type PriorCalibration, type Mixture } from "../src/prior.ts";
import { replay } from "../src/replay.ts";
import { fixedSampleSize, simulationOnlyWinner } from "../src/baselines.ts";
import { forecast } from "../src/forecast.ts";
import { MixtureTest } from "../src/eprocess.ts";
import { PairStream } from "../src/stream.ts";
import { Rng, seedFor } from "../src/rng.ts";
import { wilson, clusterBootstrap, quantile, quantileBootstrap, pearson } from "../src/stats.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const arg = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const SEEDS = parseInt(arg("--seeds", "200"), 10);
const OUT = arg("--out", join(ROOT, "results"));
const CHECK = args.includes("--check");
const ALPHA = 0.05;
const PEEK_EVERY = 100;
const FORECAST_SIMS = parseInt(arg("--forecast-sims", "300"), 10);
const log = (...a: unknown[]) => console.error(...a);
const t0 = Date.now();

// ---------------------------------------------------------------- data + split
const csv = readFileSync(join(ROOT, "data", "raw", "upworthy-archive-exploratory-packages-03.12.2020.csv"), "utf8");
const { tests, stats: loadStats } = loadTests(csv);
const weeks = [...new Set(tests.map((t) => t.week))].sort((a, b) => a - b);
// Chronological split: calibrate on the past, evaluate on later weeks (by test count).
let splitWeek = weeks[0];
{
  let c = 0;
  for (const w of weeks) {
    c += tests.filter((t) => t.week === w).length;
    if (c >= tests.length / 2) {
      splitWeek = w;
      break;
    }
  }
}
const calTests = tests.filter((t) => t.week <= splitWeek);
const evalTests = tests.filter((t) => t.week > splitWeek);
log(`tests: ${tests.length} (calibration ${calTests.length}, held-out ${evalTests.length}), split after week ${splitWeek}`);

// ---------------------------------------------------------------- headline model (cross-fitted)
const FOLDS = 5;
const calWeeks = [...new Set(calTests.map((t) => t.week))].sort((a, b) => a - b);
const foldOf = (t: AbTest) => calWeeks.indexOf(t.week) % FOLDS;
function oofPredictions(lambda: number): number[] {
  const pred = new Array<number>(calTests.length).fill(0);
  for (let f = 0; f < FOLDS; f++) {
    const model = new HeadlineModel(lambda).fit(calTests.filter((t) => foldOf(t) !== f));
    calTests.forEach((t, i) => {
      if (foldOf(t) === f) pred[i] = model.predictPsi(t);
    });
  }
  return pred;
}
let best = { lambda: 0, corr: -Infinity, pred: [] as number[] };
for (const lambda of [1, 3, 10, 30]) {
  const pred = oofPredictions(lambda);
  const corr = pearson(pred, calTests.map(truePsi));
  log(`  ridge lambda ${lambda}: out-of-fold corr ${corr.toFixed(3)}`);
  if (corr > best.corr) best = { lambda, corr, pred };
}
const model = new HeadlineModel(best.lambda).fit(calTests);
const evalPred = evalTests.map((t) => model.predictPsi(t));

// In the replay the archive's full-traffic rates ARE the truth, so past tests are known
// exactly (se2 = 0). With real past tests, pass each test's sampling variance instead.
const points = (pred: number[], ts: AbTest[]): CalibrationPoint[] => ts.map((t, i) => ({ pred: pred[i], psi: truePsi(t), se2: 0 }));
const calText = calibrate(points(best.pred, calTests));

// Rank accuracy of the text model on held-out tests with a known winner.
const kwEval = evalTests.map(knownWinner);
let rankRight = 0;
let rankN = 0;
evalTests.forEach((_, i) => {
  if (kwEval[i] && evalPred[i] !== 0) {
    rankN++;
    if (simulationOnlyWinner(evalPred[i]) === kwEval[i]) rankRight++;
  }
});
const heldCorr = pearson(evalPred, evalTests.map(truePsi));
log(`text model: lambda ${best.lambda}, held-out corr ${heldCorr.toFixed(3)}, rank accuracy ${(rankRight / rankN).toFixed(3)} on ${rankN} known-winner tests`);
log(`calibration (text): psi ~ ${calText.intercept.toFixed(3)} + ${calText.slope.toFixed(3)} * pred, residual sd ${calText.residualSd.toFixed(3)}, flat sd ${calText.flatSd.toFixed(3)}`);

// ---------------------------------------------------------------- fixed-size test + forecast prior
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);
const calRate = median(calTests.map((t) => (t.a.clicks / t.a.impressions + t.b.clicks / t.b.impressions) / 2));
const calDelta = median(calTests.map((t) => Math.abs(t.b.clicks / t.b.impressions - t.a.clicks / t.a.impressions)));
const fixedN = fixedSampleSize(calRate, calDelta, ALPHA, 0.8);
const q0 = median(calTests.map((t) => {
  const pA = t.a.clicks / t.a.impressions;
  const pB = t.b.clicks / t.b.impressions;
  return pA * (1 - pB) + pB * (1 - pA);
}));
log(`fixed z-test: ${fixedN} humans/arm for 80% power at rate ${calRate.toFixed(4)}, diff ${calDelta.toFixed(4)}; discordance prior ${q0.toFixed(4)}`);

// ---------------------------------------------------------------- predictors + trust
// The text model is the real stand-in. The "synthetic" predictors are the true effect plus
// independent noise (illustrative: they show what a better-calibrated simulator would be
// worth, since SAPIENS itself is not available). Oracle = the truth. Each predictor is
// calibrated and gets its trust weight on the calibration half only.
const flatN = flatPrior(calText);
const TRUSTS = arg("--trust", "0.5,0.75,0.9").split(",").map(Number);
const TRUST_SEEDS = Math.max(10, Math.floor(SEEDS / 5));
interface Predictor {
  key: string;
  label: string;
  illustrative: boolean;
  calPred: number[];
  evalPred: number[];
  cal: PriorCalibration;
  trust: number;
  trustTable: { trust: number; meanHumans: number; flippedMeanHumans: number; flatMeanHumans: number }[];
  heldOutCorr: number;
}
// Trust rule: the weight on the prediction is picked on the calibration half as the one
// with the fewest humans, among those where a sign-flipped prediction would cost at most
// MAX_FLIP_COST more humans than the human-only test. Sharper predictors get less trust.
const MAX_FLIP_COST = 0.1;
function chooseTrust(cal: PriorCalibration, calPred: number[]) {
  const T = TRUSTS.length;
  const tot = new Array<number>(2 * T + 1).fill(0);
  let runs = 0;
  calTests.forEach((t, i) => {
    if (!knownWinner(t)) return; // speed only matters where there is a winner to find
    const pA = t.a.clicks / t.a.impressions;
    const pB = t.b.clicks / t.b.impressions;
    const cap = Math.min(t.a.impressions, t.b.impressions);
    const np = priorFor(cal, calPred[i]);
    const priors = [
      ...TRUSTS.map((tr) => robustMixture(np, flatN, tr)),
      ...TRUSTS.map((tr) => robustMixture({ mean: -np.mean, sd: np.sd }, flatN, tr)),
      single(betaFromNormal(flatN)),
    ];
    for (let s = 0; s < TRUST_SEEDS; s++) {
      const r = replay({ pA, pB, cap, priors, alpha: ALPHA, fixedN: 1, peekEvery: cap + 1, psiTrue: truePsi(t) }, new Rng(seedFor(t.id, "trust", s)));
      r.seq.forEach((o, j) => (tot[j] += o.stopAt ?? cap));
      runs++;
    }
  });
  const flatMean = tot[2 * T] / runs;
  const table = TRUSTS.map((trust, j) => ({ trust, meanHumans: tot[j] / runs, flippedMeanHumans: tot[T + j] / runs, flatMeanHumans: flatMean }));
  const ok = table.filter((r) => r.flippedMeanHumans <= (1 + MAX_FLIP_COST) * flatMean);
  const pick = (ok.length ? ok : table.slice(0, 1)).reduce((a, b) => (b.meanHumans < a.meanHumans ? b : a));
  return { trust: pick.trust, table };
}
function makePredictor(key: string, label: string, illustrative: boolean, calPred: number[], evalPred: number[]): Predictor {
  const cal = calibrate(points(calPred, calTests));
  const { trust, table } = chooseTrust(cal, calPred);
  const heldOutCorr = pearson(evalPred, evalTests.map(truePsi));
  log(`  predictor ${key}: corr ${heldOutCorr.toFixed(2)}, slope ${cal.slope.toFixed(2)}, residual sd ${cal.residualSd.toFixed(3)}, trust ${trust}`);
  return { key, label, illustrative, calPred, evalPred, cal, trust, trustTable: table, heldOutCorr };
}
const noiseRng = new Rng(20261218);
const synth = (sdMult: number) => (ts: AbTest[]) => ts.map((t) => truePsi(t) + sdMult * calText.flatSd * noiseRng.normal());
const predictors: Predictor[] = [makePredictor("text", "Headline model (real stand-in)", false, best.pred, evalPred)];
for (const mult of [2, 1, 0.5]) {
  const f = synth(mult);
  predictors.push(makePredictor(`synth${mult}`, `Simulated predictor, noise ${mult}x effect spread`, true, f(calTests), f(evalTests)));
}
predictors.push(makePredictor("oracle", "Oracle (the true effect)", true, calTests.map(truePsi), evalTests.map(truePsi)));
const P = (key: string) => predictors.find((p) => p.key === key)!;

// ---------------------------------------------------------------- methods
interface Method {
  key: string;
  label: string;
  group: "main" | "stress" | "sweep";
  predictor: string | null;
  inverted: boolean;
  prior: (i: number) => Mixture;
}
const shuffle = (() => {
  const r = new Rng(99);
  const idx = evalTests.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
})();
const invert = (p: NormalPrior): NormalPrior => ({ mean: -p.mean, sd: p.sd });
const boostedPrior = (p: Predictor, pred: number, inv = false) => {
  const np = priorFor(p.cal, pred);
  return robustMixture(inv ? invert(np) : np, flatN, p.trust);
};
const text = P("text");
const seqMethods: Method[] = [
  { key: "flat", label: "Humans only, sequential", group: "main", predictor: null, inverted: false, prior: () => single(betaFromNormal(flatN)) },
  { key: "boosted", label: "Prediction-boosted, sequential", group: "main", predictor: "text", inverted: false, prior: (i) => boostedPrior(text, text.evalPred[i]) },
  { key: "shuffled", label: "Boosted, prediction shuffled across tests", group: "stress", predictor: "text", inverted: false, prior: (i) => boostedPrior(text, text.evalPred[shuffle[i]]) },
  { key: "inverted", label: "Boosted, prediction sign inverted", group: "stress", predictor: "text", inverted: true, prior: (i) => boostedPrior(text, text.evalPred[i], true) },
];
for (const p of predictors.slice(1)) {
  seqMethods.push({ key: p.key, label: p.label, group: "sweep", predictor: p.key, inverted: false, prior: (i) => boostedPrior(p, p.evalPred[i]) });
  seqMethods.push({ key: p.key + "Inv", label: p.label + ", inverted", group: "sweep", predictor: p.key, inverted: true, prior: (i) => boostedPrior(p, p.evalPred[i], true) });
}
const evalPriors = evalTests.map((_, i) => seqMethods.map((m) => m.prior(i)));

// ---------------------------------------------------------------- replay
type Agg = { decided: number; wrong: number; humans: number; covered: number; runs: number; stops: number[] };
const newAgg = (): Agg => ({ decided: 0, wrong: 0, humans: 0, covered: 0, runs: 0, stops: [] });
const allKeys = [...seqMethods.map((m) => m.key), "fixed", "peek", "simOnly"];
// per scenario -> per method -> per test
const agg: Record<"ab" | "aa", Record<string, Agg[]>> = { ab: {}, aa: {} };
for (const sc of ["ab", "aa"] as const) for (const k of allKeys) agg[sc][k] = evalTests.map(newAgg);

for (let i = 0; i < evalTests.length; i++) {
  const t = evalTests[i];
  const pA = t.a.clicks / t.a.impressions;
  const pBreal = t.b.clicks / t.b.impressions;
  const cap = Math.min(t.a.impressions, t.b.impressions);
  for (const sc of ["ab", "aa"] as const) {
    const pB = sc === "ab" ? pBreal : pA;
    const truth = sc === "ab" ? kwEval[i] : null;
    const psiTrue = sc === "ab" ? truePsi(t) : 0;
    for (let s = 0; s < SEEDS; s++) {
      const res = replay({ pA, pB, cap, priors: evalPriors[i], alpha: ALPHA, fixedN, peekEvery: PEEK_EVERY, psiTrue }, new Rng(seedFor(t.id, sc, s)));
      const add = (key: string, stopAt: number | null, winner: "A" | "B" | null, humans: number, covered: boolean) => {
        const g = agg[sc][key][i];
        g.runs++;
        if (winner) g.decided++;
        if (winner && (sc === "aa" || (truth && winner !== truth))) g.wrong++;
        g.humans += humans;
        g.stops.push(humans);
        if (covered) g.covered++;
        void stopAt;
      };
      seqMethods.forEach((m, j) => {
        const o = res.seq[j];
        add(m.key, o.stopAt, o.winner, o.stopAt ?? cap, res.covered[j]);
      });
      add("fixed", res.fixed.stopAt, res.fixed.winner, Math.min(fixedN, cap), false);
      add("peek", res.peek.stopAt, res.peek.winner, res.peek.stopAt ?? cap, false);
      add("simOnly", null, simulationOnlyWinner(evalPred[i]), 0, false);
    }
  }
  if (i % 100 === 0) log(`  replayed ${i}/${evalTests.length} tests (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}

// ---------------------------------------------------------------- metrics
const kwIdx = evalTests.map((_, i) => i).filter((i) => kwEval[i]);
function summarise(sc: "ab" | "aa", key: string, idx: number[]) {
  const gs = idx.map((i) => agg[sc][key][i]);
  const runs = gs.reduce((s, g) => s + g.runs, 0);
  const rate = (f: (g: Agg) => number) => {
    const num = gs.map(f);
    const den = gs.map((g) => g.runs);
    const tot = num.reduce((s, v) => s + v, 0);
    return { value: tot / runs, ci: clusterBootstrap(num, den) };
  };
  const pooled = gs.flatMap((g) => g.stops).sort((a, b) => a - b);
  return {
    runs,
    tests: idx.length,
    decided: rate((g) => g.decided),
    wrong: rate((g) => g.wrong),
    covered: rate((g) => g.covered),
    meanHumans: pooled.reduce((s, v) => s + v, 0) / pooled.length,
    medianHumans: quantile(pooled, 0.5),
    p90Humans: quantile(pooled, 0.9),
  };
}
const allIdx = evalTests.map((_, i) => i);
const methodLabels: Record<string, string> = {
  fixed: `Humans only, fixed size (${fixedN.toLocaleString("en-US")}/arm, capped)`,
  peek: `Humans only, z-test peeking every ${PEEK_EVERY}`,
  simOnly: "Simulation only (ship the predicted winner)",
};
seqMethods.forEach((m) => (methodLabels[m.key] = m.label));

const methods = allKeys.map((key) => ({
  key,
  label: methodLabels[key],
  group: seqMethods.find((m) => m.key === key)?.group ?? "baseline",
  aa: summarise("aa", key, allIdx),
  abKnown: summarise("ab", key, kwIdx),
  abAll: summarise("ab", key, allIdx),
}));

// Humans saved versus the flat sequential test, with a cluster-bootstrap CI.
const humansRatio = (key: string, idx: number[]) => {
  const x = idx.map((i) => agg.ab[key][i].humans);
  const y = idx.map((i) => agg.ab.flat[i].humans);
  const v = x.reduce((s, a) => s + a, 0) / y.reduce((s, a) => s + a, 0);
  return { value: v, ci: clusterBootstrap(x, y) };
};
const medianCi = (key: string, idx: number[]) => quantileBootstrap(idx.map((i) => agg.ab[key][i].stops), 0.5, 200);
const savings = Object.fromEntries(
  seqMethods.map((m) => [m.key, { knownWinner: humansRatio(m.key, kwIdx), all: humansRatio(m.key, allIdx) }]),
);
const medianCis = { flat: medianCi("flat", kwIdx), boosted: medianCi("boosted", kwIdx), fixed: medianCi("fixed", kwIdx) };

// ---------------------------------------------------------------- misses (boosted)
const misses = {
  slowest: kwIdx
    .map((i) => ({
      i,
      extra: agg.ab.boosted[i].humans / agg.ab.boosted[i].runs - agg.ab.flat[i].humans / agg.ab.flat[i].runs,
    }))
    .sort((a, b) => b.extra - a.extra)
    .slice(0, 5)
    .map(({ i, extra }) => ({ ...testCard(i), extraHumans: Math.round(extra) })),
  aaFalseWinners: allIdx
    .map((i) => ({ i, rate: agg.aa.boosted[i].wrong / agg.aa.boosted[i].runs }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 5)
    .map(({ i, rate }) => ({ ...testCard(i), falseWinnerRate: rate })),
  undercovered: allIdx
    .map((i) => ({ i, rate: agg.ab.boosted[i].covered / agg.ab.boosted[i].runs }))
    .sort((a, b) => a.rate - b.rate)
    .slice(0, 5)
    .map(({ i, rate }) => ({ ...testCard(i), coverage: rate })),
};
function testCard(i: number) {
  const t = evalTests[i];
  const pr = priorFor(calText, evalPred[i]);
  return {
    id: t.id,
    week: t.week,
    headlineA: t.a.headline,
    headlineB: t.b.headline,
    rateA: t.a.clicks / t.a.impressions,
    rateB: t.b.clicks / t.b.impressions,
    cap: Math.min(t.a.impressions, t.b.impressions),
    psiTrue: truePsi(t),
    predPsi: evalPred[i],
    priorMean: pr.mean,
    priorSd: pr.sd,
    knownWinner: kwEval[i],
  };
}

// ---------------------------------------------------------------- forecast calibration
// One stream per held-out test (A/B), boosted prior. Forecast at the start (n = 0) and a
// quarter of the way in; compare with what the stream then actually did.
// Empirical-Bayes draws for the forecaster. In this replay a test's "true" effect is its real
// effect plus the archive's own sampling noise, whose size depends on the test's traffic.
// So: deconvolve the calibration residuals to the real-effect spread, then add back noise
// sized from the new test's budget and the calibration click rate (not its own clicks).
const rawRes = calTests.map((t, i) => truePsi(t) - priorFor(text.cal, text.calPred[i]).mean);
const noiseVar = (cap: number) => 2 / (cap * calRate * (1 - calRate));
const resVar = rawRes.reduce((s2, r) => s2 + r * r, 0) / rawRes.length;
const calNoise = calTests.reduce((s2, t) => s2 + noiseVar(Math.min(t.a.impressions, t.b.impressions)), 0) / calTests.length;
const shrink = Math.sqrt(Math.max(0, resVar - calNoise) / resVar);
const fcRng = new Rng(4242);
const psiDraws = (mean: number, cap: number) => rawRes.map((r) => mean + r * shrink + Math.sqrt(noiseVar(cap)) * fcRng.normal());
interface FcRow { at: "start" | "quarter"; p: number; decided: boolean; inInterval: boolean; median: number | null; realised: number | null }
const fcRows: FcRow[] = [];
const BOOST = seqMethods.findIndex((m) => m.key === "boosted");
for (let i = 0; i < evalTests.length; i++) {
  const t = evalTests[i];
  const pA = t.a.clicks / t.a.impressions;
  const pB = t.b.clicks / t.b.impressions;
  const cap = Math.min(t.a.impressions, t.b.impressions);
  const prior = evalPriors[i][BOOST];
  for (const at of ["start", "quarter"] as const) {
    const n0 = at === "start" ? 0 : Math.floor(cap / 4);
    const test = new MixtureTest(prior, ALPHA);
    const stream = new PairStream(pA, pB, new Rng(seedFor(t.id, "forecast", 0)));
    let pend = stream.next();
    let n = 0;
    const feed = (upTo: number) => {
      // Feed pairs 1..upTo; returns stopping time if the verdict lands in that range.
      while (pend.t <= upTo) {
        const gap = pend.t - n - 1;
        if (gap > 0) test.observeCounts(0, 0, 0, gap);
        test.observePair(pend.xA, pend.xB);
        n = pend.t;
        if (test.logE0() >= Math.log(1 / ALPHA)) return n;
        pend = stream.next();
      }
      return null;
    };
    if (feed(n0) !== null) continue; // already decided before the forecast point
    const st = test.state;
    const mean = priorFor(text.cal, text.evalPred[i]).mean;
    const fc = forecast({ prior, alpha: ALPHA, n: n0, m: st.m, k: st.k, componentLogs: test.componentLogs, psiSamples: psiDraws(mean, cap), q0: 2 * pA * (1 - pA), qWeight: 2000, budget: cap, sims: FORECAST_SIMS, seed: seedFor(t.id, "fc", at) });
    const stopAt = feed(cap);
    const realised = stopAt === null ? null : stopAt - n0;
    const lowOk = fc.q10 === null ? realised === null : realised === null || realised >= fc.q10;
    const highOk = fc.q90 === null ? true : realised !== null && realised <= fc.q90;
    fcRows.push({ at, p: fc.pVerdict, decided: realised !== null, inInterval: lowOk && highOk, median: fc.median, realised });
  }
}
function reliability(rows: FcRow[]) {
  const bins = [0, 0.1, 0.2, 0.4, 0.6, 0.8, 1.0001];
  const out = [];
  for (let b = 0; b + 1 < bins.length; b++) {
    const rs = rows.filter((r) => r.p >= bins[b] && r.p < bins[b + 1]);
    if (!rs.length) continue;
    const hits = rs.filter((r) => r.decided).length;
    out.push({
      lo: bins[b],
      hi: Math.min(1, bins[b + 1]),
      n: rs.length,
      predicted: rs.reduce((s, r) => s + r.p, 0) / rs.length,
      observed: hits / rs.length,
      ci: wilson(hits, rs.length),
    });
  }
  const brier = rows.reduce((s, r) => s + (r.p - (r.decided ? 1 : 0)) ** 2, 0) / rows.length;
  const base = rows.filter((r) => r.decided).length / rows.length;
  const brierBase = rows.reduce((s, r) => s + (base - (r.decided ? 1 : 0)) ** 2, 0) / rows.length;
  const inInt = rows.filter((r) => r.inInterval).length;
  const both = rows.filter((r) => r.median !== null && r.realised !== null);
  return {
    n: rows.length,
    bins: out,
    brier,
    brierBaseline: brierBase,
    interval80: { value: inInt / rows.length, ci: wilson(inInt, rows.length) },
    medianPairs: both.map((r) => [r.median, r.realised]).slice(0, 400),
  };
}
const forecastCal = {
  start: reliability(fcRows.filter((r) => r.at === "start")),
  quarter: reliability(fcRows.filter((r) => r.at === "quarter")),
};

// ---------------------------------------------------------------- examples for the page
// Held-out tests for the live replay: picked by what the seed-0 stream shows, so the page
// tells the truth about typical, good and bad cases.
const ex = (i: number, why: string) => {
  const c = testCard(i);
  const flat = flatPrior(calText);
  return { ...c, why, seed: seedFor(evalTests[i].id, "ab", 0), boostedMixture: evalPriors[i][BOOST], flatMixture: evalPriors[i][0], flatSd: flat.sd, trust: text.trust };
};
const seed0 = (i: number, key: string) => agg.ab[key][i].stops[0];
const decided0 = (i: number, key: string) => agg.ab[key][i].stops[0] < Math.min(evalTests[i].a.impressions, evalTests[i].b.impressions);
const pickBy = (pred: (i: number) => boolean, score: (i: number) => number) =>
  kwIdx.filter(pred).sort((a, b) => score(b) - score(a))[0];
const exHelped = pickBy((i) => decided0(i, "boosted") && decided0(i, "flat") && Math.sign(evalPred[i]) === Math.sign(truePsi(evalTests[i])), (i) => seed0(i, "flat") - seed0(i, "boosted"));
const exOnlyBoost = pickBy((i) => decided0(i, "boosted") && !decided0(i, "flat") && Math.sign(evalPred[i]) === Math.sign(truePsi(evalTests[i])), (i) => -seed0(i, "boosted"));
const exWrong = pickBy((i) => decided0(i, "boosted") && decided0(i, "flat") && Math.sign(evalPred[i]) !== Math.sign(truePsi(evalTests[i])), (i) => Math.abs(evalPred[i]) - 0.0001 * seed0(i, "boosted"));
const examples = [
  exHelped !== undefined && ex(exHelped, "The prediction points the right way, so the test stops early."),
  exOnlyBoost !== undefined && ex(exOnlyBoost, "Humans alone run out of traffic; with the prediction the verdict lands in budget."),
  exWrong !== undefined && ex(exWrong, "The prediction points the wrong way. The test is slower, and still calls the right winner."),
].filter(Boolean);

// ---------------------------------------------------------------- write
const metrics = {
  generated: new Date().toISOString().slice(0, 10),
  config: { alpha: ALPHA, seeds: SEEDS, peekEvery: PEEK_EVERY, fixedN, forecastSims: FORECAST_SIMS },
  data: {
    ...loadStats,
    calibrationTests: calTests.length,
    heldOutTests: evalTests.length,
    heldOutKnownWinner: kwIdx.length,
    splitAfterWeek: splitWeek,
    medianHumansPerArm: median(evalTests.map((t) => Math.min(t.a.impressions, t.b.impressions))),
    medianClickRate: calRate,
  },
  model: { lambda: best.lambda, oofCorr: best.corr, heldOutCorr: heldCorr, rankAccuracy: { value: rankRight / rankN, n: rankN, ci: wilson(rankRight, rankN) } },
  predictors: predictors.map((p) => ({ key: p.key, label: p.label, illustrative: p.illustrative, heldOutCorr: p.heldOutCorr, calibration: p.cal, trust: p.trust, trustTable: p.trustTable })),
  methods,
  savings,
  medianCis,
  misses,
  forecast: forecastCal,
};
const calibrationOut = { text: text.cal, flatSd: calText.flatSd, trust: text.trust, q0, alpha: ALPHA, fixedN };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "metrics.json"), JSON.stringify(metrics, null, 1));
writeFileSync(
  join(OUT, "examples.json"),
  JSON.stringify({ alpha: ALPHA, calRate, forecastResiduals: rawRes.map((r) => +(r * shrink).toFixed(4)), examples }, null, 1),
);
writeFileSync(join(OUT, "calibration.json"), JSON.stringify(calibrationOut, null, 1));

// ---------------------------------------------------------------- console summary + checks
const pc = (x: number) => (100 * x).toFixed(1) + "%";
for (const m of methods) {
  log(
    `${m.label.padEnd(52)} A/A false winner ${pc(m.aa.wrong.value).padStart(6)} | known-winner: wrong ${pc(m.abKnown.wrong.value).padStart(5)}, decided ${pc(m.abKnown.decided.value).padStart(6)}, median ${String(m.abKnown.medianHumans).padStart(5)}, mean ${m.abKnown.meanHumans.toFixed(0).padStart(5)} | coverage ${pc(m.abAll.covered.value)}`,
  );
}
log(`humans vs flat (known winner): boosted ${savings.boosted.knownWinner.value.toFixed(3)} [${savings.boosted.knownWinner.ci.map((v) => v.toFixed(3)).join(", ")}]`);
log(`forecast: start brier ${forecastCal.start.brier.toFixed(3)} (base ${forecastCal.start.brierBaseline.toFixed(3)}), 80% interval hit ${pc(forecastCal.start.interval80.value)}; quarter hit ${pc(forecastCal.quarter.interval80.value)}`);
log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

if (CHECK) {
  const fails: string[] = [];
  for (const m of methods) {
    if (m.group === "baseline") continue;
    const runs = m.aa.runs;
    const mcSe = Math.sqrt((ALPHA * (1 - ALPHA)) / runs);
    if (m.aa.wrong.value > ALPHA + 3 * mcSe) fails.push(`${m.key}: A/A false-winner ${m.aa.wrong.value} > ${ALPHA} + MC error`);
    if (m.abKnown.wrong.value > ALPHA + 3 * mcSe) fails.push(`${m.key}: wrong-winner ${m.abKnown.wrong.value}`);
    if (m.abAll.covered.value < 1 - ALPHA - 3 * mcSe) fails.push(`${m.key}: coverage ${m.abAll.covered.value}`);
  }
  const flat = methods.find((m) => m.key === "flat")!;
  const boosted = methods.find((m) => m.key === "boosted")!;
  if (!(boosted.abKnown.medianHumans < flat.abKnown.medianHumans)) fails.push(`boosted median humans ${boosted.abKnown.medianHumans} not below flat ${flat.abKnown.medianHumans}`);
  if (fails.length) {
    console.error("CHECK FAILED\n  " + fails.join("\n  "));
    process.exit(1);
  }
  console.error("CHECK OK: error control holds for every prior; boosted needs fewer median humans than flat.");
}
