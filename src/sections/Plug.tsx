import { Section } from "@/components/Section";
import type { Results } from "@/lib/data";
import { int, orPct, pct } from "@/lib/utils";

export function Misses({ data }: { data: Results }) {
  const ms = data.metrics.misses.slowest.slice(0, 3);
  const worstAa = data.metrics.misses.aaFalseWinners[0];
  return (
    <Section
      id="misses"
      step="6. Where it does worst"
      title="When the prediction points the wrong way, the test runs longer"
      lede="The three held-out tests where starting from the headline model cost the most humans compared with humans only, averaged over 200 replays. The verdicts stayed right; they came later."
    >
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[12px] uppercase tracking-wide text-faint">
              <th className="px-4 py-2.5 font-medium">Headlines (A, then B)</th>
              <th className="px-4 py-2.5 text-right font-medium">Predicted</th>
              <th className="px-4 py-2.5 text-right font-medium">Actual</th>
              <th className="px-4 py-2.5 text-right font-medium">Extra humans</th>
            </tr>
          </thead>
          <tbody>
            {ms.map((r) => (
              <tr key={r.id} className="border-b border-line align-top last:border-0">
                <td className="px-4 py-3">
                  <div>{r.headlineA}</div>
                  <div className="mt-1 text-muted">{r.headlineB}</div>
                </td>
                <td className="tabular px-4 py-3 text-right">{orPct(Math.exp(r.priorMean))}</td>
                <td className="tabular px-4 py-3 text-right">{orPct(Math.exp(r.psiTrue))}</td>
                <td className="tabular px-4 py-3 text-right">+{int(r.extraHumans)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {worstAa && (
        <p className="mt-4 text-sm text-muted">
          On A/A replays, the worst single held-out test named a false winner in {pct(worstAa.falseWinnerRate, 1)} of its 200 replays. The bound holds
          for every test; with {int(data.metrics.data.heldOutTests)} tests, the highest of their 200-replay estimates is expected to land a little above
          the true rate by chance alone.
        </p>
      )}
    </Section>
  );
}

const SNIPPET = `// After an A/B simulation (sim = predicted conversion per variant)
const predicted = logit(sim.b) - logit(sim.a);
const prior = robustMixture(
  priorFor(cal, predicted),         // fitted on past tests
  { mean: 0, sd: cal.flatSd },      // humans-only prior
  cal.trust,
);
const test = new MixtureTest(prior, 0.05);
const panel = new PairBuffer(test);

// Each Prolific response or live visitor, as it arrives:
panel.push("B", 1);
const v = test.verdict(); // decided, winner, eValue, cs`;

export function Plug({ data }: { data: Results }) {
  const m = data.metrics;
  return (
    <Section id="plug" step="7. Fit and limits" title="How it would plug into Vectorial, and what this demo does not show">
      <div className="grid grid-cols-2 gap-8">
        <div>
          <pre className="overflow-x-auto rounded-lg border border-line bg-surface p-4 font-mono text-[13px] leading-relaxed text-ink">{SNIPPET}</pre>
          <p className="mt-3 text-sm text-muted">
            Calibration needs past tests where both a simulation and a human result exist: the back-tests Vectorial already runs. It fits three numbers
            (how the predicted lift maps to the real one, how far off it tends to be, and how much to trust it). Nothing here needs SAPIENS internals.
          </p>
        </div>
        <ul className="space-y-3 text-[15px] text-muted">
          <li>
            <span className="font-medium text-ink">The stand-in is weak.</span> A TF-IDF headline model (correlation {m.model.heldOutCorr.toFixed(2)},
            right winner {pct(m.model.rankAccuracy.value, 0)} of the time) plays SAPIENS. The stronger predictors are built from the truth plus noise, to
            show the trend, not a claim about SAPIENS.
          </li>
          <li>
            <span className="font-medium text-ink">Headline clicks, not product flows.</span> Rates near {pct(m.data.medianClickRate, 1)} and about{" "}
            {int(m.data.medianHumansPerArm)} visitors per arm. The guarantee carries over to any yes/no outcome; the savings will differ.
          </li>
          <li>
            <span className="font-medium text-ink">Truth is the archive's full-traffic rate</span>, itself an estimate. Tests from the archive's
            documented randomisation-problem window were dropped.
          </li>
          <li>
            <span className="font-medium text-ink">Validity needs random assignment</span> and outcomes that don't depend on arrival order. Humans are
            paired in arrival order; unpaired ones wait.
          </li>
          <li>
            <span className="font-medium text-ink">Anytime validity has a price.</span> If you always run to the full budget, the fixed-size test
            decides more often; the sequential test wins when stopping early matters.
          </li>
        </ul>
      </div>
    </Section>
  );
}
