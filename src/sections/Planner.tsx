import { Section } from "@/components/Section";
import type { Bundle } from "@/lib/data";
import { SIM_ORDER, SIM_SHORT } from "@/lib/data";
import { int, pct } from "@/lib/utils";

export function Planner({ data }: { data: Bundle }) {
  const p = data.evalr.planner;
  const hw = (p.half_width * 100).toFixed(1);
  return (
    <Section
      id="planner"
      step="5 · Humans still needed"
      title="The planner says how many more people to recruit, and its plans hold up"
      lede={`From a ${p.pilot}-person-per-arm pilot it plans the total needed for a ±${hw} pp interval with 90% assurance. We then recruited that many (fresh draws from the real click rates) and checked.`}
    >
      <div className="grid grid-cols-[1.2fr_1fr] gap-10">
        <div className="rounded-lg border border-line bg-surface p-6">
          <div className="mb-4 font-medium">Plans that reached the target</div>
          <div className="space-y-3">
            {SIM_ORDER.map((k) => {
              const s = p.simulators[k];
              return (
                <div key={k} className="grid grid-cols-[100px_1fr_52px] items-center gap-3">
                  <div className="text-sm">{SIM_SHORT[k]}</div>
                  <div className="relative h-3 rounded-sm bg-paper">
                    <div
                      className="absolute inset-y-0 left-0 rounded-sm"
                      style={{ width: `${s.met.value * 100}%`, background: s.met.value >= 0.85 ? "#1d4e89" : "#a3361f" }}
                    />
                    <div className="absolute -inset-y-1.5 w-px bg-ink" style={{ left: "85%" }} />
                    <div
                      className="absolute -inset-y-1 w-0.5 bg-[#9a9ea6]"
                      style={{ left: `${s.met_classical.value * 100}%` }}
                      title="plug-in human-only formula"
                    />
                  </div>
                  <div className="text-right text-sm tabular">{pct(s.met.value)}</div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-sm text-faint">
            Black line: 85% goal. Grey tick: the textbook sample-size formula on the same pilots.
          </p>
        </div>
        <div className="space-y-4 text-muted">
          <p>
            The interval’s width depends on where the final estimate lands, so the planner averages over the predictive
            distribution of the final result instead of plugging in a single guess. It plans on a pessimistic click rate,
            because a 200-person pilot often under-reads a 1% rate.
          </p>
          <p>
            Median plan with the good simulator: <span className="font-medium text-ink">{int(p.simulators.good.median_n)}</span>{" "}
            per arm. When the simulator has drifted, plans fall short more often ({pct(p.simulators.drifted.met.value)}). The
            conflict flag is the signal to re-plan with the human-only formula.
          </p>
        </div>
      </div>
    </Section>
  );
}
