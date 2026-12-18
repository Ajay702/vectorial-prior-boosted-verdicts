# Prior-boosted A/B verdicts for Vectorial

A verdict engine that starts a human A/B test from a simulated prediction, stops as soon as the humans settle it, and keeps the false-winner rate at or below 5% however wrong the prediction is. Unofficial demo for [Vectorial](https://runvectorial.com), built only from public information.

**The problem.** Vectorial's [A/B testing simulation](https://runvectorial.com/release-notes) picks "the likely winner before a traffic split", and its Prolific integration lets teams "anchor, benchmark, and calibrate SAPIENS" with real panels. But nothing turns the two into a verdict: NN/g's point that [research with synthetic users is still not user research](https://www.nngroup.com/articles/synthetic-users-vs-human-respondents/) leaves teams choosing between ignoring the prediction and trusting it blindly, with no "you need N more humans" answer.

**What the demo shows** (972 held-out [Upworthy](https://upworthy.natematias.com) headline tests, 200 seeded replays each, A/B and A/A; 95% cluster-bootstrap intervals in `results/metrics.json`):

| | False winner (A/A) | Wrong winner | Verdict within budget | Humans/arm |
|---|---|---|---|---|
| Ship the simulated winner | 98.5% | 37.8% | 99% | 0 |
| z-test, checked every 100 humans | 24.8% | 0.8% | 86% | 1,526 |
| z-test, fixed size (capped at real traffic) | 4.9% | 0% | 78% | 3,689 |
| Sequential, humans only | 0.7% | 0% | 48% | 2,900 |
| **Sequential, from the prediction** | **0.8%** | **0%** | **49%** | **2,867** |

The headline model standing in for SAPIENS is weak (correlation 0.25 with the true effect), so it saves only 1.1% of humans (0.5–1.7%). With predictors of known quality the saving grows: 3.7% at correlation 0.50, 6.8% at 0.76, 11.2% at 0.93, 15.2% for an oracle, and verdicts within budget rise from 48% to 56% (0.76) and 65% (oracle). Flipping the prediction's sign costs 2–6% more humans. Every prior, including shuffled and flipped ones, keeps A/A false winners at 0.7–0.8% and interval coverage at 98.4–99.4%. The "humans still needed" forecast is calibrated (Brier 0.090 after a quarter of the budget, against 0.120 for the base rate). Misses: the tests where the prediction cost most are listed on the page and in `misses`.

**Run it.** `npm install && npm run dev`. Results are committed; it runs offline with no keys (Node 23.6+).
`npm run eval` rebuilds every number (about 20 s). `npm run check` runs the unit tests, a 40-seed eval that asserts the claims, and the UI build.
One verdict from your own panel: `npm run verdict -- data/sample-panel.csv --pred-a 0.031 --pred-b 0.036 --budget 4000`

## How it works (`engine/src/`)

- `eprocess.ts`: pair the i-th human of each arm. Among pairs where exactly one converted, P(B converted) = θ = expit(log odds ratio), and θ = 1/2 exactly when the rates are equal, with no normal approximation. A Beta-mixture likelihood ratio against θ = 1/2 is a nonnegative martingale under the null for *any* fixed prior, so by Ville's inequality the chance it ever reaches 20 is at most 5%, however often you look. Inverting it gives an anytime-valid confidence sequence. O(1) update per human.
- `prior.ts`: the prediction becomes N(a + b·predicted, τ²) on the log odds ratio (a, b, τ fitted on past tests), moment-matched to a Beta. The engine mixes it with the humans-only prior: the e-value is always at least (1 − trust) times the humans-only one, which bounds what a wrong prediction can cost.
- `forecast.ts`: humans still needed. Simulates the rest of the test from the current state, with empirical-Bayes draws of the effect (prediction + past residuals) reweighted by the data so far.
- `replay.ts`, `stream.ts`: seeded visitor streams that jump between pairs with a conversion (exact geometric gaps); every method sees the same humans.
- `textmodel.ts`: the SAPIENS stand-in, TF-IDF + ridge (conjugate gradients) on within-test centred logit click rate.
- `engine/scripts/evaluate.ts`: split by week (986 calibration tests before 2014-w33, 972 held out), 5-fold cross-fitted model, calibration, trust choice (fewest humans on calibration tests with a winner, subject to a flipped prediction costing at most 10% more), replay, forecast check. Tests: `engine/test/` (vitest, including Monte Carlo checks that the e-process stays valid under confidently wrong priors).

## How it would plug into Vectorial

After an A/B simulation, pass SAPIENS's predicted conversion per variant as the prior, then stream Prolific responses or a live traffic slice into the test (`PairBuffer`). Show the verdict, the interval and "humans still needed" next to the simulated winner. Fit the calibration once per product area from back-tests where both a simulation and a human result exist.

## Limits

- The stand-in is a weak text model; the stronger predictors are the truth plus noise, to show the trend, not a claim about SAPIENS.
- Headline clicks (~1.3%, ~3,000 visitors per arm), not product flows; the guarantee carries over to any yes/no outcome, the savings won't.
- Truth is each headline's full-traffic rate in the archive, itself an estimate. Validity needs random assignment.
- Anytime validity costs power: if you always run to the full budget, the fixed-size test decides more often.
- The start-of-test forecast assumes you know variant A's current conversion rate. Its 80% range is a little wide (held 92–94%).

Data: The Upworthy Research Archive, Matias, Munger, Le Quere and Ebersole, *Scientific Data* 2021, [doi:10.1038/s41597-021-00934-7](https://doi.org/10.1038/s41597-021-00934-7), CC BY 4.0 (see `data/ATTRIBUTION.md`). Code: MIT. Nothing here uses Vectorial's code, data or branding; no model API calls were made.
