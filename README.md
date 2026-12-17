# Anchored verdicts for simulated A/B tests

A verdict engine that turns a simulated A/B result plus a small human slice into a lift estimate with a 90% interval that stays valid however biased the simulator is. It also says how many humans the simulation was worth, and how many more you need. Unofficial demo for [Vectorial](https://runvectorial.com), built only from public information.

**The problem.** Vectorial runs [A/B testing simulations before a traffic split](https://runvectorial.com/release-notes) and has a Prolific integration to "ground, benchmark and calibrate SAPIENS". Buyers keep hearing that synthetic verdicts are biased: Spotify's LLM panels [recovered only 39% of the human effect](https://engineering.atspotify.com/2026/8/when-can-llms-replace-humans-in-a-b-tests/), and NN/g says to [treat synthetic findings as a starting point rather than as evidence](https://www.nngroup.com/articles/synthetic-users-vs-human-respondents/). A confidence flag doesn't say how far to trust a winner, or how many people would settle it.

**What the demo shows** (2,028 held-out [Upworthy](https://upworthy.natematias.com) headline tests × 4 human budgets × 200 resamples; 95% bootstrap intervals over tests are in `results/eval.json`):

| | Synthetic only (2,000 sim users/arm) | Anchored (this engine) |
|---|---|---|
| Coverage of the true lift, 90% target | 40–79% depending on simulator | 90.0–98.8% for all 5 simulators, all budgets |
| Confidently wrong calls (interval excludes 0 on the wrong side) | 3–41% | 0.2–2.1% (humans alone: 0.2–1.2%) |
| Effective humans, good simulator, 50 / 200 / 1,000 / 5,000 per arm | n/a | 1.64× / 1.58× / 1.44× / 1.23× |
| Right winner at 200 humans/arm (good simulator) | 74% | 79% (humans alone 63%) |

A simulator that passed calibration and then flipped on new tests (`drifted`) still gets 90.0% coverage. It costs width (0.88× at 5,000/arm), and the conflict flag fires on 21% of its tests, against about 1% for a well-behaved simulator. The planner's plans reached their ±0.3 pp target 90–93% of the time (79% when drifted). Paired mode (PPI++, labelled synthetic population, 200 humans per arm) stays at 90–92% coverage and gives 1.40× effective humans when twins correlate 0.56 with their person. Misses: with the good simulator at 1,000 humans per arm, no single test is covered less than 83% of the time (the five worst are listed under `misses` in `results/eval.json`); these are tests whose true lift sits just outside a short, prior-centred interval.

**Run it.** `npm install && npm run dev`, then open the printed URL. Results are committed, so it runs offline with no keys.
Rebuild every number: `npm run eval` (about 5 minutes, Python 3.12+ stdlib only). Checks: `npm run check` (unit tests, a 150-test eval subset, UI build).
One verdict from your own numbers: `cd engine && python3 -m verdict.cli --human 4/200 9/200 --sim 0.021 0.028 --half-width 0.005`

## How it works (`engine/verdict/`)

- `fab.py`: the interval. The simulation gives a prior guess for the lift, N(mu, tau²); the human slice gives y ~ N(theta, sigma²). A Bayesian interval is only right if the prior is. The FAB interval (Pratt 1963; Yu & Hoff 2018) uses the prior only to decide where to spend the 10% error, so coverage is exactly 90% for every true lift. A good prior makes it shorter; a wrong one makes it longer, never wrong. Endpoints come from one monotone root-find each.
- `calibrate.py`: back-test on past tests. It fits true lift = beta × simulated lift (beta undoes attenuation: 39% becomes beta ≈ 1.8) and the error scale tau. The text model is cross-fitted, so the back-test never sees its own training data.
- `flag.py`: falsification flag. Prior-predictive z = (y − mu) / sqrt(sigma² + tau²), flagged at p < 1%, plus a sign check against the human-only interval.
- `planner.py`: humans still needed. It integrates the interval width over the predictive distribution of the final estimate, plans on a pessimistic click rate, and returns the smallest n with 90% assurance.
- `ppi.py`: PPI++ with per-arm power tuning, λ* = Cov(Y,f) / ((1 + n/N) Var f), clipped to [0, 1]. For when each human has a simulated twin.
- `simulators.py`, `textmodel.py`: stand-ins. `good` (truth + noise, corr 0.71), `attenuated` (39% of effect), `text` (TF-IDF + ridge by conjugate gradients, trained on the exploratory split only, corr 0.24), `noise`, `drifted`.
- `evaluate.py`, `paired.py`, `examples.py`: the evaluation and the data behind the page. Tests are in `tests/` (`python3 -m unittest discover -s tests`).

One finding shaped the design. With aggregate counts, no always-valid interval can be shorter than ±z(0.90)σ, so a simulation is worth at most 1.65× the humans. PPI++ needs per-person predictions; on aggregate data it reduces exactly to the human-only test. Bigger savings need SAPIENS twins of the actual Prolific respondents.

## How it would plug into Vectorial

After an A/B simulation, pass the per-variant predicted conversion (the mean over personas) and whatever human data exists (a Prolific panel or a 1–5% traffic slice). Show the anchored interval, "worth N humans", the conflict flag and "recruit N more" next to the synthetic winner. Calibrate once per product area from past A/B results; the customer back-tests Vectorial already offers are exactly that. If the Prolific panel is simulated person by person, switch to paired mode (`ppi.py`).

## Limits

- `good` and `attenuated` are built from the true rates plus noise, to show what a calibrated SAPIENS would give. Only the text model is a real predictor.
- Truth is each headline's full-traffic CTR in the archive (about 3,000 views per arm), itself an estimate.
- Headline click-through is not Vectorial's use case (landing pages, ads, onboarding). The method carries over; the numbers won't.
- The point estimate leans toward the simulation (forced-choice accuracy drops when drifted); the interval and flag are what's protected.
- The paired-mode results use a labelled synthetic population (`paired.py` explains how it is generated), not Prolific data. At 50 humans per arm PPI++ dips to 87–88% coverage (λ is estimated from very few people).
- No model API calls were needed; nothing here uses Vectorial's code, data or branding.

Data: The Upworthy Research Archive, Matias, Munger, Le Quere and Ebersole, *Scientific Data* 2021, [doi:10.1038/s41597-021-00934-7](https://doi.org/10.1038/s41597-021-00934-7), CC BY 4.0 (see `data/ATTRIBUTION.md`). Code: MIT.
