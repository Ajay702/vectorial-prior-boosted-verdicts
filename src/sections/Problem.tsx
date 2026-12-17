import { Section } from "@/components/Section";
import type { Bundle } from "@/lib/data";
import { SIM_ORDER, SIM_SHORT } from "@/lib/data";
import { int, pct } from "@/lib/utils";

const QUOTES = [
  {
    text: "Recovered only 39% of the observed human treatment effect.",
    who: "Spotify Engineering, 2026",
    href: "https://engineering.atspotify.com/2026/8/when-can-llms-replace-humans-in-a-b-tests/",
  },
  {
    text: "Treat synthetic findings as a starting point rather than as evidence.",
    who: "Nielsen Norman Group",
    href: "https://www.nngroup.com/articles/synthetic-users-vs-human-respondents/",
  },
];

export function Problem({ data }: { data: Bundle }) {
  const r = data.evalr.results;
  const n = data.evalr.config.n_synthetic_per_arm;
  return (
    <Section
      id="problem"
      step="1 · The problem"
      title="A synthetic winner comes without an error bar, and the obvious one is wrong"
      lede={`If you compute a normal A/B interval on ${int(n)} simulated users per arm, it looks precise, but it inherits every bias of the simulator. On real tests it misses the true lift far more often than the 10% it promises.`}
    >
      <div className="grid grid-cols-[1fr_1.15fr] gap-10">
        <div className="space-y-4">
          {QUOTES.map((q) => (
            <figure key={q.href} className="border-l-2 border-line pl-4">
              <blockquote className="text-[17px] leading-snug">“{q.text}”</blockquote>
              <figcaption className="mt-1.5 text-sm text-muted">
                <a className="text-accent underline-offset-2 hover:underline" href={q.href} target="_blank" rel="noreferrer">
                  {q.who}
                </a>
              </figcaption>
            </figure>
          ))}
          <p className="text-muted">
            Your buyers hear this from their own researchers. A qualitative confidence flag doesn’t tell them how much
            to trust a result, or how many real people would settle it.
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-6">
          <div className="mb-4 flex items-baseline justify-between">
            <div className="font-medium">How often the synthetic-only 90% interval contains the true lift</div>
          </div>
          <div className="space-y-3">
            {SIM_ORDER.map((k) => {
              const v = r.simulators[k].by_budget["1000"].synthetic.coverage.value;
              return (
                <div key={k} className="grid grid-cols-[110px_1fr_48px] items-center gap-3">
                  <div className="text-sm">{SIM_SHORT[k]}</div>
                  <div className="relative h-3 rounded-sm bg-paper">
                    <div className="absolute inset-y-0 left-0 rounded-sm bg-[#bfc2c8]" style={{ width: `${v * 100}%` }} />
                    <div className="absolute -inset-y-1.5 w-px bg-ink" style={{ left: "90%" }} />
                  </div>
                  <div className="text-right text-sm tabular">{pct(v)}</div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 text-sm text-faint">
            Vertical line: the promised 90%. {int(data.evalr.config.holdout_tests)} held-out tests, {data.evalr.config.resamples} resamples
            each.
          </div>
        </div>
      </div>
    </Section>
  );
}
