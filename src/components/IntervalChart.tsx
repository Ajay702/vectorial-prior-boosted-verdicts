import { motion } from "motion/react";
import type { Interval } from "@/lib/data";
import { pp } from "@/lib/utils";

export type Row = { key: string; label: string; note: string; iv: Interval; tone: "accent" | "ink" | "light" };

const W = 700;
const PLOT_L = 178;
const PLOT_R = 600;
const ROW_H = 42;
const PAD_T = 24;

function niceStep(span: number) {
  const raw = span / 6;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
}

/** Horizontal 90% intervals on one axis, with the full-traffic truth as a dashed line. */
export function IntervalChart({ rows, truth }: { rows: Row[]; truth: number }) {
  const xs = rows.flatMap((r) => [r.iv.lo, r.iv.hi]).concat([0, truth]);
  let lo = Math.min(...xs);
  let hi = Math.max(...xs);
  const padding = (hi - lo) * 0.06 || 0.005;
  lo -= padding;
  hi += padding;
  const step = niceStep(hi - lo);
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-12; t += step) ticks.push(Math.abs(t) < 1e-12 ? 0 : t);
  const x = (v: number) => PLOT_L + ((v - lo) / (hi - lo)) * (PLOT_R - PLOT_L);
  const H = PAD_T + rows.length * ROW_H + 30;
  const digits = step * 100 < 1 ? 1 : 0;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="90% intervals for the lift of B over A">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={PAD_T - 4} y2={PAD_T + rows.length * ROW_H} stroke={t === 0 ? "#b9b6ae" : "#efede8"} />
          <text x={x(t)} y={13} textAnchor="middle" fontSize={12} fill="#8a8f99" className="tabular">
            {t === 0 ? "0" : `${t > 0 ? "+" : "−"}${Math.abs(t * 100).toFixed(digits)}`}
          </text>
        </g>
      ))}
      <motion.line
        initial={false}
        animate={{ x1: x(truth), x2: x(truth) }}
        y1={PAD_T - 4}
        y2={PAD_T + rows.length * ROW_H}
        stroke="#16181d"
        strokeDasharray="4 3"
      />
      {rows.map((r, i) => {
        const cy = PAD_T + i * ROW_H + ROW_H / 2;
        const fill = r.tone === "accent" ? "#1d4e89" : r.tone === "ink" ? "#4a4f59" : "#bfc2c8";
        const ok = r.iv.lo <= truth && truth <= r.iv.hi;
        return (
          <g key={r.key}>
            <text x={0} y={cy - 3} fontSize={14} fontWeight={r.tone === "accent" ? 600 : 500} fill={r.tone === "accent" ? "#1d4e89" : "#16181d"}>
              {r.label}
            </text>
            <text x={0} y={cy + 14} fontSize={12.5} fill="#8a8f99">
              {r.note}
            </text>
            <motion.rect
              initial={false}
              animate={{ x: x(r.iv.lo), width: Math.max(2, x(r.iv.hi) - x(r.iv.lo)) }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              y={cy - 5}
              height={10}
              rx={2}
              fill={fill}
            />
            <motion.rect
              initial={false}
              animate={{ x: x(r.iv.estimate) - 1 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              y={cy - 9}
              width={2}
              height={18}
              fill="#16181d"
            />
            <text x={PLOT_R + 18} y={cy + 5} fontSize={14} fill={ok ? "#5b616e" : "#a3361f"}>
              {ok ? "✓ covers" : "✕ misses"}
            </text>
          </g>
        );
      })}
      <text x={0} y={H - 6} fontSize={12.5} fill="#8a8f99">
        Lift of B over A, percentage points · bars are 90% intervals, ticks are estimates
      </text>
      <line x1={W - 150} x2={W - 128} y1={H - 10} y2={H - 10} stroke="#16181d" strokeDasharray="4 3" />
      <text x={W - 122} y={H - 6} fontSize={12.5} fill="#16181d">
        true lift {pp(truth)}
      </text>
    </svg>
  );
}
