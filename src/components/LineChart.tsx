export type Series = { key: string; label: string; values: number[]; color: string; dash?: string; width?: number };

export function LineChart({
  xLabels,
  series,
  yMin,
  yMax,
  yTicks,
  yFormat,
  refLine,
  height = 260,
}: {
  xLabels: string[];
  series: Series[];
  yMin: number;
  yMax: number;
  yTicks: number[];
  yFormat: (v: number) => string;
  refLine?: { y: number; label: string };
  height?: number;
}) {
  const W = 520;
  const H = height;
  const L = 44;
  const R = 26;
  const T = 12;
  const B = 30;
  const x = (i: number) => L + (i * (W - L - R)) / (xLabels.length - 1);
  const y = (v: number) => T + ((yMax - v) / (yMax - yMin)) * (H - T - B);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#efede8" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-[#8a8f99] text-[12px] tabular">
            {yFormat(t)}
          </text>
        </g>
      ))}
      {refLine && (
        <g>
          <line x1={L} x2={W - R} y1={y(refLine.y)} y2={y(refLine.y)} stroke="#16181d" strokeDasharray="4 3" />
          <text x={W - R} y={y(refLine.y) - 6} textAnchor="end" className="fill-[#16181d] text-[12px]">
            {refLine.label}
          </text>
        </g>
      )}
      {xLabels.map((l, i) => (
        <text key={l} x={x(i)} y={H - 8} textAnchor="middle" className="fill-[#8a8f99] text-[12px] tabular">
          {l}
        </text>
      ))}
      {series.map((s) => (
        <g key={s.key}>
          <polyline
            fill="none"
            stroke={s.color}
            strokeWidth={s.width ?? 2}
            strokeDasharray={s.dash}
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
          />
          {s.values.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color} />
          ))}
        </g>
      ))}
    </svg>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dash?: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-2">
          <svg width="22" height="8">
            <line x1="0" x2="22" y1="4" y2="4" stroke={it.color} strokeWidth="2" strokeDasharray={it.dash} />
          </svg>
          {it.label}
        </span>
      ))}
    </div>
  );
}
