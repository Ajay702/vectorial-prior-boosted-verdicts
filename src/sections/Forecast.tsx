import { Section } from "@/components/Section";
import type { Results, ForecastCal } from "@/lib/data";
import { int, pct } from "@/lib/utils";

const S = 300;
const PAD = 40;

export function Forecast({ data }: { data: Results }) {
  const f = data.metrics.forecast;
  const p = (v: number) => PAD + v * (S - PAD - 12);
  const q = (v: number) => S - PAD - v * (S - PAD - 12);
  const series: { cal: ForecastCal; color: string; label: string }[] = [
    { cal: f.start, color: "#7d828b", label: "Before the first human" },
    { cal: f.quarter, color: "var(--color-accent)", label: "After a quarter of the budget" },
  ];
  return (
    <Section
      id="forecast"
      step="5. Humans still needed"
      title="The 'humans still needed' forecast matches what then happened"
      lede="At each moment the engine simulates the rest of the test from its current state and reports the chance of a verdict within budget and the humans it expects to need. Checked on one fresh replay of every held-out test."
    >
      <div className="grid grid-cols-[340px_1fr] gap-10">
        <div className="rounded-lg border border-line bg-surface p-3">
          <svg viewBox={`0 0 ${S} ${S}`} className="w-full" role="img" aria-label="Forecast reliability">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={p(0)} x2={p(1)} y1={q(t)} y2={q(t)} stroke="#eeece6" />
                <text x={p(0) - 6} y={q(t) + 4} textAnchor="end" className="fill-faint font-mono text-[10px]">
                  {t * 100}%
                </text>
                <text x={p(t)} y={S - PAD + 16} textAnchor="middle" className="fill-faint font-mono text-[10px]">
                  {t * 100}%
                </text>
              </g>
            ))}
            <line x1={p(0)} y1={q(0)} x2={p(1)} y2={q(1)} stroke="#9aa0a8" strokeDasharray="4 4" />
            {series.map((s) =>
              s.cal.bins.map((b) => (
                <g key={s.label + b.lo}>
                  <line x1={p(b.predicted)} x2={p(b.predicted)} y1={q(b.ci[0])} y2={q(b.ci[1])} stroke={s.color} />
                  <circle cx={p(b.predicted)} cy={q(b.observed)} r={Math.min(7, 2.5 + Math.sqrt(b.n) / 5)} fill={s.color} fillOpacity={0.85} />
                </g>
              )),
            )}
            <text x={(p(0) + p(1)) / 2} y={S - 6} textAnchor="middle" className="fill-muted text-[11px]">
              forecast chance of a verdict in budget
            </text>
            <text transform={`translate(11 ${(q(0) + q(1)) / 2}) rotate(-90)`} textAnchor="middle" className="fill-muted text-[11px]">
              share that got one
            </text>
          </svg>
        </div>
        <div className="space-y-5 text-[15px]">
          {series.map((s) => (
            <div key={s.label} className="flex gap-3">
              <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <div>
                <div className="font-medium">{s.label}</div>
                <p className="mt-1 text-muted">
                  {int(s.cal.n)} forecasts. Brier score {s.cal.brier.toFixed(3)} against {s.cal.brierBaseline.toFixed(3)} for always saying the
                  average rate. The 80% range for humans still needed held the real answer {pct(s.cal.interval80.value, 0)} of the time (
                  {pct(s.cal.interval80.ci[0], 0)}–{pct(s.cal.interval80.ci[1], 0)}): a little wide, so it errs on the side of asking for more.
                </p>
              </div>
            </div>
          ))}
          <p className="text-sm text-muted">
            Dots near the dashed line mean the stated chance is the chance you get. The start-of-test forecast assumes you know your current conversion
            rate (variant A's), which a team running the test does. Bars: 95% Wilson intervals.
          </p>
        </div>
      </div>
    </Section>
  );
}
