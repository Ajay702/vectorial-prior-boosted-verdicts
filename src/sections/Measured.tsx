import { Section } from "@/components/Section";
import { method, type Results, type Rate } from "@/lib/data";
import { int, pct } from "@/lib/utils";

function R({ r, digits = 1, strong, runs }: { r: Rate; digits?: number; strong?: boolean; runs?: number }) {
  if (r.value === 0 && runs)
    return (
      <span className="tabular">
        <span className={strong ? "font-medium" : ""}>0%</span>
        <span className="ml-1.5 font-mono text-[12px] text-faint">none in {int(runs)}</span>
      </span>
    );
  return (
    <span className="tabular">
      <span className={strong ? "font-medium" : ""}>{pct(r.value, digits)}</span>
      <span className="ml-1.5 font-mono text-[12px] text-faint">
        {pct(r.ci[0], digits)}–{pct(r.ci[1], digits)}
      </span>
    </span>
  );
}

export function Measured({ data }: { data: Results }) {
  const m = data.metrics;
  const rows = [
    { key: "simOnly", label: "Ship the simulated winner" },
    { key: "peek", label: `z-test, checked every ${m.config.peekEvery}` },
    { key: "fixed", label: "z-test, fixed size (capped)" },
    { key: "flat", label: "Sequential, humans only" },
    { key: "boosted", label: "Sequential, from the prediction" },
  ];
  const sav = m.savings.boosted.knownWinner;
  return (
    <Section
      id="measured"
      step="3. The result"
      title={`Measured on ${int(m.data.heldOutTests)} held-out tests, ${m.config.seeds} replays each`}
      lede={
        <>
          Tests from weeks after {String(m.data.splitAfterWeek).slice(0, 4)}-w{String(m.data.splitAfterWeek).slice(4)}; the headline model and every
          calibration constant were fitted on the {int(m.data.calibrationTests)} earlier tests. Humans are replayed one by one at each headline's real
          click rate, up to its real traffic. Brackets: 95% cluster-bootstrap intervals over tests.
        </>
      }
    >
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[12px] uppercase tracking-wide text-faint">
              <th className="px-4 py-2.5 font-medium">Method</th>
              <th className="px-4 py-2.5 font-medium">False winner, A/A</th>
              <th className="px-4 py-2.5 font-medium">Wrong winner</th>
              <th className="px-4 py-2.5 font-medium">Verdict in budget</th>
              <th className="px-4 py-2.5 text-right font-medium">Humans / arm</th>
              <th className="px-4 py-2.5 font-medium">Interval held</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const x = method(m, r.key);
              const hl = r.key === "boosted";
              const seq = r.key === "flat" || r.key === "boosted";
              return (
                <tr key={r.key} className={`border-b border-line last:border-0 ${hl ? "bg-accent-soft/50" : ""}`}>
                  <td className={`px-4 py-3 ${hl ? "font-medium text-accent" : ""}`}>{r.label}</td>
                  <td className="px-4 py-3">
                    <R r={x.aa.wrong} strong={hl} />
                  </td>
                  <td className="px-4 py-3">
                    <R r={x.abKnown.wrong} runs={x.abKnown.runs} />
                  </td>
                  <td className="px-4 py-3">
                    <R r={x.abKnown.decided} digits={0} />
                  </td>
                  <td className="tabular px-4 py-3 text-right">{r.key === "simOnly" ? "0" : int(x.abKnown.meanHumans)}</td>
                  <td className="px-4 py-3">{seq ? <R r={x.abAll.covered} /> : <span className="text-faint">no interval</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-4 text-sm text-muted">
        <p>
          <span className="font-medium text-ink">False winner</span>: a winner named on an A/A replay. Must stay at or under 5%.
        </p>
        <p>
          <span className="font-medium text-ink">Wrong winner, verdict, humans</span>: on the {m.data.heldOutKnownWinner} tests whose full traffic shows a
          significant winner. Humans count the full budget when no verdict lands.
        </p>
        <p>
          With the real headline model, the boosted test used {pct(1 - sav.value, 1)} fewer humans than humans only ({pct(1 - sav.ci[1], 1)} to{" "}
          {pct(1 - sav.ci[0], 1)}). The model is weak (correlation {m.model.heldOutCorr.toFixed(2)}), so the gain is small; the next section shows how it
          grows.
        </p>
      </div>
    </Section>
  );
}
