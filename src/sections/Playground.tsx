import { useState } from "react";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CsChart } from "@/components/CsChart";
import { useReplay, type Side } from "@/lib/useReplay";
import type { Example, Results } from "@/lib/data";
import { cn, int, orPct } from "@/lib/utils";

const TAB_LABELS = ["Prediction right", "Humans alone run out", "Prediction wrong"];

export function Playground({ data }: { data: Results }) {
  const exs = data.examples.examples;
  const [idx, setIdx] = useState(0);
  if (!exs.length) {
    return (
      <Section id="replay" title="Watch it decide on a real held-out test">
        <p className="text-muted">No examples in results/examples.json. Run npm run eval.</p>
      </Section>
    );
  }
  const ex = exs[Math.min(idx, exs.length - 1)];
  return (
    <Section
      id="replay"
      step="2. The fix, running"
      title="Watch it decide on a real held-out headline test"
      lede="The same visitors go to both tests. The left one uses humans only. The right one starts from the prediction and is otherwise identical."
      aside={
        <ToggleGroup type="single" value={String(idx)} onValueChange={(v) => v && setIdx(Number(v))} aria-label="Example test">
          {exs.map((_, i) => (
            <ToggleGroupItem key={i} value={String(i)}>
              {TAB_LABELS[i] ?? `Test ${i + 1}`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      <Replay key={ex.id} ex={ex} data={data} />
    </Section>
  );
}

function Replay({ ex, data }: { ex: Example; data: Results }) {
  const r = useReplay(ex, data.examples.forecastResiduals, data.examples.alpha, data.examples.calRate);
  const predOr = Math.exp(ex.priorMean);
  const trueOr = Math.exp(ex.psiTrue);
  return (
    <div>
      <div className="grid grid-cols-[1fr_auto] items-start gap-8 rounded-lg border border-line bg-surface px-5 py-4">
        <div className="space-y-1.5 text-[15px]">
          <Headline arm="A" text={ex.headlineA} />
          <Headline arm="B" text={ex.headlineB} />
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Prediction, B vs A</dt>
          <dd className="tabular text-right font-medium text-accent">{orPct(predOr)} odds</dd>
          <dt className="text-muted">Full-traffic result</dt>
          <dd className="tabular text-right font-medium">{orPct(trueOr)} odds</dd>
          <dt className="text-muted">Budget</dt>
          <dd className="tabular text-right">{int(ex.cap)} per arm</dd>
        </dl>
      </div>

      <div className="mt-4 flex items-center gap-2">
        {r.playing ? (
          <Button variant="primary" onClick={r.pause}>
            <Pause /> Pause
          </Button>
        ) : (
          <Button variant="primary" onClick={r.play} disabled={r.done}>
            <Play /> {r.n === 0 ? "Send humans" : r.done ? "Finished" : "Resume"}
          </Button>
        )}
        <Button onClick={r.finish} disabled={r.done}>
          <SkipForward /> Skip to end
        </Button>
        <Button variant="ghost" onClick={r.reset} disabled={r.n === 0}>
          <RotateCcw /> Reset
        </Button>
        <span className="tabular ml-auto text-sm text-muted">
          {int(r.n)} of {int(ex.cap)} humans per arm
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <Panel title="Humans only" side={r.flat} n={r.n} ex={ex} tone="ink" />
        <Panel title="Starts from the prediction" side={r.boosted} n={r.n} ex={ex} tone="accent" priorMean={ex.priorMean} forecast={r.forecast} />
      </div>
      <p className="mt-3 text-sm text-muted">
        Band: 95% anytime-valid interval for B's click odds relative to A's (log scale). Dashed line: the full-traffic result. A verdict lands when the band
        leaves 1×. {ex.why}
      </p>
    </div>
  );
}

function Headline({ arm, text }: { arm: "A" | "B"; text: string }) {
  return (
    <div className="flex gap-3">
      <span className="w-4 shrink-0 font-mono text-sm text-faint">{arm}</span>
      <span>{text}</span>
    </div>
  );
}

function Panel({
  title,
  side,
  n,
  ex,
  tone,
  priorMean,
  forecast,
}: {
  title: string;
  side: Side;
  n: number;
  ex: Example;
  tone: "ink" | "accent";
  priorMean?: number;
  forecast?: { median: number | null; q10: number | null; q90: number | null; pVerdict: number } | null;
}) {
  const decided = side.stoppedAt !== null;
  const outOfBudget = !decided && n >= ex.cap;
  const ev = Math.min(side.eValue, 20);
  return (
    <div className={cn("rounded-lg border bg-surface p-4", tone === "accent" ? "border-[#c7d5e6]" : "border-line")}>
      <div className="flex items-baseline justify-between">
        <h3 className="font-medium">{title}</h3>
        <span className={cn("text-sm", decided ? "font-medium" : "text-muted", decided && tone === "accent" && "text-accent")}>
          {decided
            ? `${side.winner} wins at ${int(side.stoppedAt!)} per arm`
            : outOfBudget
              ? "No verdict within budget"
              : n === 0
                ? "Waiting for humans"
                : "Collecting"}
        </span>
      </div>
      <CsChart history={side.history} n={n} cap={ex.cap} stoppedAt={side.stoppedAt} psiTrue={ex.psiTrue} priorMean={priorMean} tone={tone} />
      <div className="mt-1 grid grid-cols-2 gap-4 text-sm">
        <div>
          <div className="text-muted">Evidence against "no difference"</div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 rounded-full bg-[#eeece6]">
              <div
                className={cn("h-1.5 rounded-full", tone === "accent" ? "bg-accent" : "bg-[#3b4049]")}
                style={{ width: `${(100 * Math.log(Math.max(1, ev))) / Math.log(20)}%` }}
              />
            </div>
            <span className="tabular w-14 text-right font-mono text-[13px]">{side.eValue >= 20 ? "≥ 20" : side.eValue.toFixed(1)}</span>
          </div>
        </div>
        {forecast !== undefined ? (
          <div>
            <div className="text-muted">Humans still needed</div>
            <div className="tabular mt-0.5">{forecastText(decided, outOfBudget, forecast ?? null, ex.cap - n)}</div>
          </div>
        ) : (
          <div>
            <div className="text-muted">Clicks so far</div>
            <div className="tabular mt-0.5">
              A {side.convA} · B {side.convB}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function forecastText(decided: boolean, out: boolean, f: { median: number | null; q10: number | null; q90: number | null; pVerdict: number } | null, room: number) {
  if (decided) return "None, verdict reached";
  if (out) return "Budget used up";
  if (!f) return "…";
  const pct = `${Math.round(100 * f.pVerdict)}% chance within budget`;
  if (f.median === null) return `More than ${int(room)} · ${pct}`;
  return `About ${int(f.median)} per arm · ${pct}`;
}
