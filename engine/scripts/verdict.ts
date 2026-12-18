// One verdict from a stream of human responses plus a simulated prediction.
//
//   node engine/scripts/verdict.ts data/sample-panel.csv --pred-a 0.031 --pred-b 0.036 --budget 4000
//
// The CSV has one row per human, in arrival order: arm (A or B), converted (0 or 1).
// --pred-a / --pred-b are the simulator's predicted conversion rates per variant.
// The prior map (intercept, slope, residual sd, trust) comes from results/calibration.json,
// fitted on past tests; pass --calibration to use your own.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MixtureTest, PairBuffer, oddsRatio } from "../src/eprocess.ts";
import { robustMixture, priorFor, type PriorCalibration } from "../src/prior.ts";
import { forecast } from "../src/forecast.ts";
import { parseCsv } from "../src/data.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
if (!file) {
  console.error("usage: node engine/scripts/verdict.ts <responses.csv> [--pred-a 0.031 --pred-b 0.036] [--budget N] [--calibration file]");
  process.exit(2);
}
const cal = JSON.parse(readFileSync(opt("--calibration") ?? join(ROOT, "results", "calibration.json"), "utf8")) as {
  text: PriorCalibration;
  flatSd: number;
  trust: number;
  alpha: number;
};
const alpha = cal.alpha ?? 0.05;
const human = { mean: 0, sd: cal.flatSd };
const predA = opt("--pred-a");
const predB = opt("--pred-b");
const lg = (p: number) => Math.log(p / (1 - p));
const predPsi = predA && predB ? lg(parseFloat(predB)) - lg(parseFloat(predA)) : null;
// The calibration maps the simulator's predicted lift to a prior on the true lift.
const prior = predPsi === null ? human : priorFor(cal.text, predPsi);
const mix = robustMixture(prior, human, predPsi === null ? 0 : cal.trust);
const test = new MixtureTest(mix, alpha);
const buf = new PairBuffer(test);

const rows = parseCsv(readFileSync(file, "utf8")).filter((r) => r.length >= 2 && r[0].trim());
const start = /^[AB]$/i.test(rows[0][0].trim()) ? 0 : 1;
let stoppedAt: number | null = null;
for (let i = start; i < rows.length; i++) {
  const arm = rows[i][0].trim().toUpperCase();
  const x = rows[i][1].trim() === "1" ? 1 : 0;
  if (arm !== "A" && arm !== "B") throw new Error(`row ${i + 1}: arm must be A or B`);
  buf.push(arm, x);
  if (stoppedAt === null && test.verdict().decided) stoppedAt = test.state.n;
}
const v = test.verdict();
const st = test.state;
const [orLo, orHi] = oddsRatio(v.cs);
const f = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : x > 0 ? "inf" : "0");
console.log(`humans per arm (paired): ${st.n}   conversions A ${st.convA}, B ${st.convB}`);
if (predPsi !== null) console.log(`prediction: odds ratio ${Math.exp(predPsi).toFixed(3)} -> prior on true odds ratio ${Math.exp(prior.mean).toFixed(3)} (sd ${prior.sd.toFixed(3)} on log scale), trust ${cal.trust}`);
console.log(`e-value vs no difference: ${v.eValue.toFixed(2)} (verdict at ${(1 / alpha).toFixed(0)})`);
console.log(`odds ratio B/A, ${(100 * (1 - alpha)).toFixed(0)}% anytime-valid: ${f(orLo)} to ${f(orHi)}`);
console.log(v.decided ? `verdict: ${v.winner} wins (reached at ${stoppedAt} humans per arm)` : "verdict: not yet");
const budget = parseInt(opt("--budget") ?? "0", 10);
if (!v.decided && budget > st.n) {
  const q0 = st.n > 0 ? Math.max(0.002, st.m / st.n) : 0.02;
  const fc = forecast({ prior: mix, alpha, n: st.n, m: st.m, k: st.k, componentLogs: test.componentLogs, budget, q0, qWeight: 200, sims: 2000 });
  const r = (x: number | null) => (x === null ? `more than ${budget - st.n}` : String(x));
  console.log(`humans still needed per arm: median ${r(fc.median)} (80%: ${r(fc.q10)} to ${r(fc.q90)}); P(verdict within budget ${budget}) = ${(100 * fc.pVerdict).toFixed(0)}%`);
}
const w = buf.waiting;
if (w.A || w.B) console.log(`waiting to be paired: A ${w.A}, B ${w.B}`);
