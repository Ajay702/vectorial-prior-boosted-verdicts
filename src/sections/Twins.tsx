import { Section } from "@/components/Section";
import type { Bundle } from "@/lib/data";
import { pct, times } from "@/lib/utils";

export function Twins({ data }: { data: Bundle }) {
  const p = data.paired;
  const rows = ["strong", "weak", "none"].map((s) => p.cells.find((c) => c.scenario === s && c.n === 200)!);
  return (
    <Section
      id="twins"
      step="6 · Where bigger savings come from"
      title="With a simulated twin for each Prolific respondent, PPI++ adds per-person signal"
      lede="Aggregate counts cap the gain at 1.65×. If SAPIENS can simulate the same person who answered, each human brings their own prediction, and PPI++ uses it. Its tuning weight λ falls to zero by itself when twins carry no signal."
    >
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-[15px]">
          <thead className="border-b border-line bg-paper text-sm text-faint">
            <tr>
              <th className="px-5 py-2.5 font-normal">Twin quality</th>
              <th className="px-5 py-2.5 font-normal">Twin–person correlation</th>
              <th className="px-5 py-2.5 font-normal">Tuned weight λ</th>
              <th className="px-5 py-2.5 font-normal">Coverage, PPI++</th>
              <th className="px-5 py-2.5 font-normal">Coverage, sim only</th>
              <th className="px-5 py-2.5 font-normal">Effective humans</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {rows.map((c) => (
              <tr key={c.scenario} className="border-b border-line last:border-0">
                <td className="px-5 py-3 font-medium">{p.scenarios[c.scenario].label}</td>
                <td className="px-5 py-3">{c.person_corr.toFixed(2)}</td>
                <td className="px-5 py-3">{c.mean_lambda.toFixed(2)}</td>
                <td className="px-5 py-3">
                  {pct(c.ppi.coverage, 1)}{" "}
                  <span className="text-faint">
                    ({pct(c.ppi.coverage_ci[0], 0)}–{pct(c.ppi.coverage_ci[1], 0)})
                  </span>
                </td>
                <td className="px-5 py-3 text-miss">{pct(c.synthetic.coverage, 1)}</td>
                <td className="px-5 py-3 font-medium">{times(c.effective_n_ratio)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-muted">
        Labelled synthetic population (the archive has no per-person data): 200 humans per arm, {p.n_synthetic_per_arm.toLocaleString()} simulated
        personas per arm, {p.reps} resamples. The simulator over-predicts conversion and recovers only 39% of the effect, yet
        PPI++ stays at 90%. The gain grows with how well a twin predicts its person, which your Prolific integration can measure.
      </p>
    </Section>
  );
}
