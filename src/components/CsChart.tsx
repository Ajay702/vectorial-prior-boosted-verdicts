import type { CsPoint } from "@/lib/useReplay";
import { int } from "@/lib/utils";

const W = 470;
const H = 220;
const PAD = { l: 44, r: 12, t: 10, b: 28 };
const YMAX = Math.log(8);

/**
 * Confidence sequence for B's odds relative to A's, against humans per arm.
 * Log scale: the band shrinks as humans arrive; a verdict lands when it leaves 1x.
 */
export function CsChart({
  history,
  n,
  cap,
  stoppedAt,
  psiTrue,
  priorMean,
  tone,
}: {
  history: CsPoint[];
  n: number;
  cap: number;
  stoppedAt: number | null;
  psiTrue: number;
  priorMean?: number;
  tone: "ink" | "accent";
}) {
  const x = (v: number) => PAD.l + (v / cap) * (W - PAD.l - PAD.r);
  const y = (v: number) => {
    const c = Math.max(-YMAX, Math.min(YMAX, v));
    return PAD.t + ((YMAX - c) / (2 * YMAX)) * (H - PAD.t - PAD.b);
  };
  const end = stoppedAt ?? n;
  // Step band: each point holds until the next one.
  const pts = history.filter((p) => p.n <= end);
  let top = "";
  let bot = "";
  pts.forEach((p, i) => {
    const nx = i + 1 < pts.length ? pts[i + 1].n : end;
    top += `${i ? "L" : "M"}${x(p.n)},${y(p.hi)} L${x(nx)},${y(p.hi)} `;
    bot = `L${x(nx)},${y(p.lo)} L${x(p.n)},${y(p.lo)} ` + bot;
  });
  const band = pts.length ? `${top}${bot}Z` : "";
  const color = tone === "accent" ? "var(--color-accent)" : "#3b4049";
  const fill = tone === "accent" ? "var(--color-accent-soft)" : "#ecebe6";
  const ticks = [0.125, 0.25, 0.5, 1, 2, 4, 8];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Confidence sequence for the odds ratio">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(Math.log(t))} y2={y(Math.log(t))} stroke={t === 1 ? "#9aa0a8" : "#eeece6"} strokeDasharray={t === 1 ? "0" : "0"} />
          <text x={PAD.l - 8} y={y(Math.log(t)) + 4} textAnchor="end" className="fill-faint font-mono text-[11px]">
            {t < 1 ? `1/${1 / t}` : t}×
          </text>
        </g>
      ))}
      {band && <path d={band} fill={fill} stroke={color} strokeWidth={1.25} />}
      <line x1={PAD.l} x2={W - PAD.r} y1={y(psiTrue)} y2={y(psiTrue)} stroke="#16181d" strokeDasharray="4 4" strokeWidth={1} />
      {priorMean !== undefined && <circle cx={PAD.l} cy={y(priorMean)} r={4} fill="var(--color-accent)" />}
      {stoppedAt !== null && (
        <g>
          <line x1={x(stoppedAt)} x2={x(stoppedAt)} y1={PAD.t} y2={H - PAD.b} stroke={color} strokeWidth={1.5} />
        </g>
      )}
      {stoppedAt === null && n > 0 && <line x1={x(n)} x2={x(n)} y1={PAD.t} y2={H - PAD.b} stroke="#c9c6bd" />}
      <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} stroke="#d6d3cb" />
      {[0, 0.5, 1].map((f) => (
        <text key={f} x={x(f * cap)} y={H - 8} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} className="fill-faint font-mono text-[11px]">
          {int(f * cap)}
        </text>
      ))}
    </svg>
  );
}
