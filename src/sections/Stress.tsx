import { Section } from "@/components/Section";
import { method, type Results } from "@/lib/data";
import { pct } from "@/lib/utils";

const W = 520;
const H = 300;
const PAD = { l: 48, r: 16, t: 16, b: 40 };

export function Stress({ data }: { data: Results }) {
  const m = data.metrics;
  const keyOf = (p: string) => (p === "text" ? "boosted" : p);
  const invOf = (p: string) => (p === "text" ? "inverted" : p + "Inv");
  const rows = m.predictors.map((p) => ({
    ...p,
    right: m.savings[keyOf(p.key)].knownWinner,
    flipped: m.savings[invOf(p.key)].knownWinner,
    aa: Math.max(method(m, keyOf(p.key)).aa.wrong.value, method(m, invOf(p.key)).aa.wrong.value),
    decided: method(m, keyOf(p.key)).abKnown.decided.value,
  }));
  const shuffled = m.savings.shuffled.knownWinner.value;
  const flatDecided = method(m, "flat").abKnown.decided.value;
  const x = (c: number) => PAD.l + ((c - 0.2) / 0.82) * (W - PAD.l - PAD.r);
  const Y0 = -0.2;
  const Y1 = 0.1;
  const y = (r: number) => PAD.t + ((Y1 - (r - 1)) / (Y1 - Y0)) * (H - PAD.t - PAD.b);
  const line = (vals: number[]) => rows.map((r, i) => `${i ? "L" : "M"}${x(r.heldOutCorr)},${y(vals[i])}`).join(" ");
  return (
    <Section
      id="stress"
      step="4. When the prediction is wrong"
      title="A better prediction saves more humans; a wrong one costs a bounded amount"
      lede="The same held-out tests with predictors of known quality. Simulated predictors are the true effect plus noise, built only to show what a better-calibrated simulator would be worth. Flipped = the prediction's sign inverted, the worst case."
    >
      <div className="grid grid-cols-[520px_1fr] items-start gap-8">
        <div className="rounded-lg border border-line bg-surface p-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Humans needed versus predictor quality">
            {[-0.2, -0.1, 0, 0.1].map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(1 + t)} y2={y(1 + t)} stroke={t === 0 ? "#9aa0a8" : "#eeece6"} />
                <text x={PAD.l - 8} y={y(1 + t) + 4} textAnchor="end" className="fill-faint font-mono text-[11px]">
                  {t > 0 ? "+" : t < 0 ? "−" : ""}
                  {Math.abs(t * 100)}%
                </text>
              </g>
            ))}
            {[0.2, 0.4, 0.6, 0.8, 1.0].map((c) => (
              <text key={c} x={x(c)} y={H - 20} textAnchor="middle" className="fill-faint font-mono text-[11px]">
                {c.toFixed(1)}
              </text>
            ))}
            <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" className="fill-muted text-[12px]">
              correlation of prediction with the true effect (held out)
            </text>
            <path d={line(rows.map((r) => r.flipped.value))} fill="none" stroke="var(--color-miss)" strokeWidth={1.5} />
            <path d={line(rows.map((r) => r.right.value))} fill="none" stroke="var(--color-accent)" strokeWidth={1.75} />
            {rows.map((r) => (
              <g key={r.key}>
                <line x1={x(r.heldOutCorr)} x2={x(r.heldOutCorr)} y1={y(r.right.ci[0])} y2={y(r.right.ci[1])} stroke="var(--color-accent)" />
                <circle cx={x(r.heldOutCorr)} cy={y(r.right.value)} r={r.key === "text" ? 5 : 3.5} fill={r.key === "text" ? "white" : "var(--color-accent)"} stroke="var(--color-accent)" strokeWidth={1.5} />
                <circle cx={x(r.heldOutCorr)} cy={y(r.flipped.value)} r={3} fill="var(--color-miss)" />
              </g>
            ))}
            <text x={x(rows[0].heldOutCorr) + 8} y={y(rows[0].right.value) + 18} className="fill-ink text-[12px]">
              headline model
            </text>
            <text x={W - PAD.r} y={y(rows[rows.length - 1].right.value) - 10} textAnchor="end" className="fill-accent text-[12px]">
              prediction as given
            </text>
            <text x={W - PAD.r} y={y(rows[rows.length - 1].flipped.value) - 10} textAnchor="end" className="fill-miss text-[12px]">
              prediction flipped
            </text>
          </svg>
          <div className="px-2 pb-1 pt-2 text-[13px] text-muted">Humans per arm relative to the humans-only sequential test, tests with a real winner.</div>
        </div>
        <div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[12px] uppercase tracking-wide text-faint">
                <th className="py-2 pr-3 font-medium">Predictor</th>
                <th className="py-2 pr-3 text-right font-medium">Corr.</th>
                <th className="py-2 pr-3 text-right font-medium">Humans</th>
                <th className="py-2 pr-3 text-right font-medium">Flipped</th>
                <th className="py-2 text-right font-medium">A/A</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-line last:border-0">
                  <td className="py-2.5 pr-3">{r.key === "text" ? "Headline model" : r.key === "oracle" ? "Oracle" : "Simulated"}</td>
                  <td className="tabular py-2.5 pr-3 text-right">{r.heldOutCorr.toFixed(2)}</td>
                  <td className="tabular py-2.5 pr-3 text-right text-accent">{signed(r.right.value - 1)}</td>
                  <td className="tabular py-2.5 pr-3 text-right text-miss">{signed(r.flipped.value - 1)}</td>
                  <td className="tabular py-2.5 text-right">{pct(r.aa, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-sm text-muted">
            A/A is the worse of the two directions; every one stays under 5%. Shuffling the headline model's predictions across tests changed humans by{" "}
            {signed(shuffled - 1)}. Verdicts within budget rise from {pct(flatDecided, 0)} (humans only) to {pct(rows[2]?.decided ?? 0, 0)} at 0.76 and{" "}
            {pct(rows[rows.length - 1].decided, 0)} with the oracle.
          </p>
          <p className="mt-3 text-sm text-muted">
            Why the cost is bounded: the engine mixes the prediction-centred prior with the humans-only one. The trust weight is fitted on the
            calibration half so that a flipped prediction costs at most 10% more humans there; sharper predictors get less trust.
          </p>
        </div>
      </div>
    </Section>
  );
}

function signed(x: number) {
  const v = Math.round(x * 1000) / 10;
  return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%";
}
