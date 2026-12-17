import { ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Bundle } from "@/lib/data";
import { SIM_ORDER } from "@/lib/data";
import { int, pct, times } from "@/lib/utils";

export function Hero({ data }: { data: Bundle }) {
  const r = data.evalr.results;
  const budgets = Object.keys(r.human);
  const anch = SIM_ORDER.flatMap((k) => budgets.map((n) => r.simulators[k].by_budget[n].anchored.coverage.value));
  const syn = SIM_ORDER.map((k) => r.simulators[k].by_budget["1000"].synthetic.coverage.value);
  const good200 = r.simulators.good.by_budget["200"];
  return (
    <header className="pb-14 pt-16">
      <p className="mb-4 text-sm text-muted">For Vectorial · simulated A/B tests</p>
      <h1 className="max-w-[860px] text-[36px] font-semibold leading-[1.15] tracking-[-0.02em]">
        Turn a simulated A/B winner into a verdict with a confidence interval you can trust
      </h1>
      <p className="mt-5 max-w-[760px] text-[17px] leading-relaxed text-muted">
        Today a simulation says “B wins” and nobody can say how sure that is. This engine combines the simulation
        with a small human slice (a Prolific panel or 1–5% of traffic) into a lift estimate whose 90% interval stays
        correct even when the simulator is biased. It also says how many humans the simulation was worth, and how
        many more you still need.
      </p>
      <div className="mt-10 grid max-w-[980px] grid-cols-3 gap-4">
        <Stat
          value={`${pct(Math.min(...anch), 1)}–${pct(Math.max(...anch), 1)}`}
          label="coverage of the true lift at a 90% target, for all five simulators, including one that is confidently wrong"
        />
        <Stat
          value={`${pct(Math.min(...syn))}–${pct(Math.max(...syn))}`}
          label="coverage when simulated users are treated as real ones (the usual synthetic-only readout)"
        />
        <Stat
          value={times(good200.effective_n.ratio)}
          label={`effective humans with a good simulator at 200 per arm: right winner ${pct(good200.anchored.accuracy.value)} of the time vs ${pct(r.human["200"].accuracy.value)} for humans alone`}
        />
      </div>
      <div className="mt-8 flex items-center gap-4">
        <Button variant="primary" asChild>
          <a href="#example">
            See it on a real test <ArrowDown />
          </a>
        </Button>
        <span className="text-sm text-muted">
          Measured on {int(data.evalr.config.holdout_tests)} held-out headline A/B tests from the Upworthy Research
          Archive
        </span>
      </div>
    </header>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-5">
      <div className="text-[28px] font-semibold tracking-[-0.01em] tabular">{value}</div>
      <div className="mt-1.5 text-sm leading-snug text-muted">{label}</div>
    </div>
  );
}
