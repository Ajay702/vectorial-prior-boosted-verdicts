import { useState } from "react";
import { AlertTriangle, CheckCircle2, Info, RefreshCw } from "lucide-react";
import { Section } from "@/components/Section";
import { IntervalChart, type Row } from "@/components/IntervalChart";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Bundle, Verdict } from "@/lib/data";
import { SIM_SHORT } from "@/lib/data";
import { cn, int, pp, rate, times } from "@/lib/utils";

const SIMS = ["good", "attenuated", "text", "drifted"];
const BUDGETS = ["50", "200", "1000", "5000"];

function round100(n: number) {
  return n < 1000 ? Math.ceil(n / 10) * 10 : Math.ceil(n / 100) * 100;
}

export function Example({ data }: { data: Bundle }) {
  const ex = data.examples;
  const [testId, setTestId] = useState(ex.tests[0].id);
  const [sim, setSim] = useState("good");
  const [budget, setBudget] = useState("200");
  const [slice, setSlice] = useState(0);
  const test = ex.tests.find((t) => t.id === testId) ?? ex.tests[0];
  const run = test.runs[sim];
  const slices = run.by_budget[budget];
  const v = slices[slice % slices.length];
  const nSyn = ex.n_synthetic_per_arm;

  const rows: Row[] = [
    { key: "syn", label: "Simulation only", note: `${int(nSyn)} simulated users / arm`, iv: v.synthetic_only, tone: "light" },
    { key: "pool", label: "Pooled", note: "humans + simulated users", iv: v.naive_pool, tone: "light" },
    { key: "hum", label: "Humans only", note: `${int(Number(budget))} humans / arm`, iv: v.human_only, tone: "ink" },
    { key: "anch", label: "Anchored", note: "humans + calibrated simulation", iv: v.anchored, tone: "accent" },
  ];

  return (
    <Section
      id="example"
      step="2 · The fix on one real test"
      title="One human slice, four verdicts: the anchored one is honest and shorter"
      lede="A real Upworthy headline test; the dashed line is the lift measured on its full traffic. Change the simulator or the number of humans, or draw a fresh slice."
    >
      <div className="grid grid-cols-[260px_1fr] gap-8">
        <div className="space-y-5">
          <Field label="Headline test">
            <div className="flex flex-col gap-1">
              {ex.tests.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setTestId(t.id);
                    setSlice(0);
                  }}
                  className={cn(
                    "flex items-center justify-between rounded-md border px-3 py-1.5 text-left text-sm transition-colors",
                    t.id === testId ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:bg-paper",
                  )}
                >
                  <span className="font-medium">{t.short}</span>
                  <span className={cn("tabular", t.id === testId ? "text-accent" : "text-faint")}>{t.date}</span>
                </button>
              ))}
            </div>
          </Field>
          <Field label="Simulator">
            <ToggleGroup type="single" value={sim} onValueChange={(x) => x && setSim(x)} className="grid grid-cols-2">
              {SIMS.map((k) => (
                <ToggleGroupItem key={k} value={k}>
                  {SIM_SHORT[k]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          <Field label="Humans per arm">
            <ToggleGroup type="single" value={budget} onValueChange={(x) => x && setBudget(x)} className="grid grid-cols-4">
              {BUDGETS.map((b) => (
                <ToggleGroupItem key={b} value={b} className="px-0 tabular">
                  {int(Number(b))}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          <Button onClick={() => setSlice((s) => s + 1)} className="w-full">
            <RefreshCw /> Draw a new human slice
          </Button>
        </div>

        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-3">
            <ArmCard tag="A" headline={test.a.headline} ctr={test.a.ctr} sim={run.sim_rate[0]} imps={test.a.impressions} />
            <ArmCard tag="B" headline={test.b.headline} ctr={test.b.ctr} sim={run.sim_rate[1]} imps={test.b.impressions} />
          </div>
          <div className="mt-3 rounded-lg border border-line bg-surface px-5 pb-2 pt-3">
            <IntervalChart rows={rows} truth={test.true_lift} />
          </div>
          <VerdictPanel v={v} budget={Number(budget)} halfWidth={ex.half_width} />
        </div>
      </div>
    </Section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-sm font-medium">{label}</div>
      {children}
    </div>
  );
}

function ArmCard({ tag, headline, ctr, sim, imps }: { tag: string; headline: string; ctr: number; sim: number; imps: number }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex gap-3">
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded border border-line text-sm font-medium">
          {tag}
        </span>
        <p className="line-clamp-2 text-[15px] leading-snug">{headline}</p>
      </div>
      <div className="mt-2 flex gap-4 pl-9 text-sm text-muted tabular">
        <span>
          Real <span className="font-medium text-ink">{rate(ctr)}</span>
          <span className="text-faint"> · {int(imps)} views</span>
        </span>
        <span>
          Simulated <span className="font-medium text-ink">{rate(sim)}</span>
        </span>
      </div>
    </div>
  );
}

function VerdictPanel({ v, budget, halfWidth }: { v: Verdict; budget: number; halfWidth: number }) {
  const a = v.anchored;
  const call =
    a.lo > 0
      ? { text: `B wins: lift between ${pp(a.lo)} and ${pp(a.hi)}`, decided: true }
      : a.hi < 0
        ? { text: `A wins: lift between ${pp(a.lo)} and ${pp(a.hi)}`, decided: true }
        : { text: `Too close to call: lift between ${pp(a.lo)} and ${pp(a.hi)}`, decided: false };
  const conflict = v.flag.conflict || v.flag.sign_conflict;
  const p = v.plan;
  const hw = (halfWidth * 100).toFixed(1);
  const planText =
    p.n_total == null
      ? `±${hw} pp is out of reach below 200,000 humans per arm.`
      : p.n_more === 0
        ? `Already within ±${hw} pp.`
        : `About ${int(round100(p.n_more ?? 0))} more humans per arm for ±${hw} pp.`;
  const zeroText =
    p.n_exclude_zero == null
      ? "The arms look too close to separate at any practical size."
      : p.n_exclude_zero <= budget
        ? "The interval already excludes zero."
        : `About ${int(round100(p.n_exclude_zero - budget))} more per arm to exclude zero.`;

  return (
    <div className="mt-3 grid grid-cols-3 gap-3">
      <Panel title="Verdict (90%)">
        <p className={cn("font-medium", call.decided ? "text-ink" : "text-muted")}>{call.text}</p>
        <p className="mt-1 flex items-center gap-1 text-sm text-muted">
          Worth {times(v.effective_n_ratio)} the humans
          <Tooltip>
            <TooltipTrigger aria-label="What this means">
              <Info className="size-3.5 text-faint" />
            </TooltipTrigger>
            <TooltipContent>
              The anchored interval is as narrow as a human-only test with{" "}
              {int(budget * v.effective_n_ratio)} people per arm would be.
            </TooltipContent>
          </Tooltip>
        </p>
      </Panel>
      <Panel title="Simulation vs humans">
        {conflict ? (
          <p className="flex gap-2 font-medium text-miss">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {v.flag.sign_conflict ? "Humans contradict its direction" : "Humans contradict it"}
          </p>
        ) : (
          <p className="flex gap-2 font-medium">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted" />
            No conflict
          </p>
        )}
        <p className="mt-1 text-sm text-muted tabular">
          p = {v.flag.p_value < 0.001 ? "<0.001" : v.flag.p_value.toFixed(3)}
          {conflict ? " · read the human-only interval" : " · flag fires at p < 0.01"}
        </p>
      </Panel>
      <Panel title="Humans still needed">
        <p className="font-medium">{planText}</p>
        <p className="mt-1 text-sm text-muted">{zeroText}</p>
      </Panel>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="mb-1 text-sm text-faint">{title}</div>
      {children}
    </div>
  );
}
