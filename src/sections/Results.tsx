import { useState } from "react";
import { Section } from "@/components/Section";
import { Legend, LineChart } from "@/components/LineChart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Bundle } from "@/lib/data";
import { SIM_NOTE, SIM_ORDER, SIM_SHORT } from "@/lib/data";
import { int, pct, times } from "@/lib/utils";

const C = { anch: "#1d4e89", human: "#4a4f59", pool: "#9a9ea6", syn: "#c4c7cc" };

export function Results({ data }: { data: Bundle }) {
  const [sim, setSim] = useState("good");
  const r = data.evalr.results;
  const budgets = data.evalr.config.budgets.map(String);
  const s = r.simulators[sim];
  const cov = (m: "synthetic" | "pooled" | "anchored") => budgets.map((n) => s.by_budget[n][m].coverage.value);
  const neff = budgets.map((n) => s.by_budget[n].effective_n);
  const maxN = 1.8;

  return (
    <Section
      id="results"
      step="3 · The result"
      title={`Across ${int(data.evalr.config.holdout_tests)} held-out tests, the anchored interval keeps its promise`}
      lede="Every test, four human budgets, 200 fresh human slices each. Truth is each headline’s full-traffic click rate. Each simulator was calibrated only on the other half of the archive."
    >
      <div className="-mt-1 mb-5 flex items-center gap-5">
        <ToggleGroup type="single" value={sim} onValueChange={(x) => x && setSim(x)}>
          {SIM_ORDER.map((k) => (
            <ToggleGroupItem key={k} value={k}>
              {SIM_SHORT[k]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-sm text-muted">{SIM_NOTE[sim]}</p>
      </div>
      <div className="grid grid-cols-2 gap-6">
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="font-medium">Coverage of the true lift</div>
          <div className="mb-3 text-sm text-muted">Share of 90% intervals that contain it, by humans per arm</div>
          <LineChart
            xLabels={budgets.map((b) => int(Number(b)))}
            yMin={0.3}
            yMax={1.0}
            yTicks={[0.3, 0.5, 0.7, 0.9, 1.0]}
            yFormat={(v) => pct(v)}
            refLine={{ y: 0.9, label: "promised 90%" }}
            series={[
              { key: "syn", label: "Simulation only", values: cov("synthetic"), color: C.syn, dash: "2 3" },
              { key: "pool", label: "Pooled", values: cov("pooled"), color: C.pool, dash: "6 4" },
              { key: "hum", label: "Humans only", values: budgets.map((n) => r.human[n].coverage.value), color: C.human },
              { key: "anch", label: "Anchored", values: cov("anchored"), color: C.anch, width: 2.5 },
            ]}
          />
          <Legend
            items={[
              { label: "Anchored", color: C.anch },
              { label: "Humans only", color: C.human },
              { label: "Pooled", color: C.pool, dash: "6 4" },
              { label: "Simulation only", color: C.syn, dash: "2 3" },
            ]}
          />
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <div className="font-medium">What the simulation was worth</div>
          <div className="mb-3 text-sm text-muted">
            Effective humans: the human-only test size with the same interval width
          </div>
          <div className="space-y-4 pt-2">
            {budgets.map((n, i) => {
              const e = neff[i];
              return (
                <div key={n} className="grid grid-cols-[64px_1fr_120px] items-center gap-3">
                  <div className="text-sm text-muted tabular">{int(Number(n))}</div>
                  <div className="relative h-4 rounded-sm bg-paper">
                    <div
                      className="absolute inset-y-0 left-0 rounded-sm"
                      style={{ width: `${(e.ratio / maxN) * 100}%`, background: e.ratio >= 1 ? C.anch : "#a3361f" }}
                    />
                    <div className="absolute -inset-y-1 w-px bg-ink" style={{ left: `${(1 / maxN) * 100}%` }} />
                    <div
                      className="absolute -inset-y-1 w-px border-l border-dashed border-faint"
                      style={{ left: `${(1.645 / maxN) * 100}%` }}
                    />
                  </div>
                  <div className="text-right text-sm tabular">
                    <span className="font-medium">{times(e.ratio)}</span>{" "}
                    <span className="text-faint">≈ {int(e.humans)}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 space-y-1.5 text-sm text-muted">
            <p>Solid line: 1× (no help). Dashed: 1.65×, the most any always-valid interval can gain from aggregate counts.</p>
            <p>
              Right winner at 200 humans per arm:{" "}
              <span className="font-medium text-ink">{pct(s.by_budget["200"].anchored.accuracy.value)}</span> anchored vs{" "}
              {pct(r.human["200"].accuracy.value)} humans only.
            </p>
          </div>
        </div>
      </div>
    </Section>
  );
}
