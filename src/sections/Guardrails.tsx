import { Section } from "@/components/Section";
import type { Bundle } from "@/lib/data";
import { SIM_ORDER, SIM_SHORT } from "@/lib/data";
import { pct, times } from "@/lib/utils";

export function Guardrails({ data }: { data: Bundle }) {
  const r = data.evalr.results;
  return (
    <Section
      id="guardrails"
      step="4 · When the simulator is wrong"
      title="A bad simulator costs you some width, never a wrong answer, and it gets flagged"
      lede="A confidently wrong call is a 90% interval that excludes zero on the wrong side. That is what ships the losing variant. The drifted simulator passed calibration and then flipped on new tests."
    >
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-[15px]">
          <thead className="border-b border-line bg-paper text-sm text-faint">
            <tr>
              <th className="px-5 py-2.5 font-normal">Simulator</th>
              <th className="px-5 py-2.5 font-normal">Back-test correlation</th>
              <th className="px-5 py-2.5 font-normal">Wrong calls, sim only</th>
              <th className="px-5 py-2.5 font-normal">Wrong calls, anchored</th>
              <th className="px-5 py-2.5 font-normal">Coverage, anchored</th>
              <th className="px-5 py-2.5 font-normal">Conflict flag fires</th>
              <th className="px-5 py-2.5 font-normal">Effective humans</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {SIM_ORDER.map((k) => {
              const s = r.simulators[k];
              const c = s.by_budget["5000"];
              return (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="px-5 py-3 font-medium">{SIM_SHORT[k]}</td>
                  <td className="px-5 py-3 text-muted">{Math.abs(s.calibration.corr) < 0.005 ? "0.00" : s.calibration.corr.toFixed(2)}</td>
                  <td className={c.synthetic.wrong_call_rate > 0.05 ? "px-5 py-3 text-miss" : "px-5 py-3"}>
                    {pct(c.synthetic.wrong_call_rate, 1)}
                  </td>
                  <td className="px-5 py-3">{pct(c.anchored.wrong_call_rate, 1)}</td>
                  <td className="px-5 py-3">{pct(c.anchored.coverage.value, 1)}</td>
                  <td className="px-5 py-3">{pct(c.flag_rate.value, 1)}</td>
                  <td className={c.effective_n.ratio < 1 ? "px-5 py-3 text-miss" : "px-5 py-3"}>{times(c.effective_n.ratio)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-sm text-muted">
        All at 5,000 humans per arm, where humans are strong enough to contradict a simulator. Humans alone:{" "}
        {pct(r.human["5000"].wrong_call_rate, 1)} wrong calls. The flag is a 1% test, so about 1 in 100 tests fires by
        chance when the simulator behaves as calibrated.
      </p>
    </Section>
  );
}
