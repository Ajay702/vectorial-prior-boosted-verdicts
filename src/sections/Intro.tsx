import { Section } from "@/components/Section";
import { method, type Results } from "@/lib/data";
import { int, pct } from "@/lib/utils";

export function Hero({ data }: { data: Results }) {
  const m = data.metrics;
  const boosted = method(m, "boosted");
  const peek = method(m, "peek");
  const synth = m.savings["synth1"]?.knownWinner.value ?? 1;
  return (
    <header className="pb-14 pt-16">
      <p className="text-sm text-muted">Verdict engine for Vectorial A/B simulations</p>
      <h1 className="mt-3 max-w-[820px] text-[36px] font-semibold leading-[1.15] tracking-[-0.015em]">
        Use the SAPIENS prediction to need fewer humans, without ever raising the chance of shipping a false winner
      </h1>
      <p className="mt-5 max-w-[720px] text-[17px] leading-relaxed text-muted">
        A simulated A/B test gives a likely winner but no error rate, so teams either ignore it and run a full human test, or trust it blindly. This
        engine starts the human test from the prediction, stops as soon as the humans settle it, and says how many more humans it needs.
      </p>
      <div className="mt-10 grid grid-cols-3 gap-4">
        <Stat value={pct(boosted.aa.wrong.value, 1)} label={`false winners on ${int(m.data.heldOutTests)} held-out A/A tests, checked after every human`} />
        <Stat value={pct(peek.aa.wrong.value, 0)} label="false winners with the usual z-test checked every 100 humans" />
        <Stat value={pct(1 - synth, 0) + " fewer"} label="humans per arm with a predictor at 0.76 correlation; 1% with our weak headline model" />
      </div>
    </header>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-5 py-4">
      <div className="tabular text-[26px] font-semibold tracking-[-0.01em]">{value}</div>
      <div className="mt-1 text-sm text-muted">{label}</div>
    </div>
  );
}

export function Problem({ data }: { data: Results }) {
  const m = data.metrics;
  const rows = [
    { key: "simOnly", label: "Ship the simulated winner" },
    { key: "peek", label: `z-test, checked every ${m.config.peekEvery} humans` },
    { key: "fixed", label: `z-test, fixed size, checked once` },
    { key: "flat", label: "This engine, humans only" },
    { key: "boosted", label: "This engine, starting from the prediction" },
  ];
  const sim = method(m, "simOnly");
  const fixed = method(m, "fixed");
  const max = 1;
  return (
    <Section
      id="problem"
      step="1. The problem"
      title="A predicted winner has no error rate, and peeking breaks the usual fix"
      lede={
        <>
          On {int(m.data.heldOutTests)} held-out Upworthy headline tests replayed as A/A tests (both headlines given the same true click rate), how often
          does each approach still name a winner? Anything above the 5% line ships changes that do nothing.
        </>
      }
    >
      <div className="rounded-lg border border-line bg-surface px-6 py-5">
        <div className="grid grid-cols-[300px_1fr_88px] items-center gap-y-3.5 text-sm">
          {rows.map((r) => {
            const v = method(m, r.key).aa.wrong.value;
            const good = v <= 0.05 + 1e-9;
            return (
              <div key={r.key} className="contents">
                <div className={r.key === "boosted" ? "font-medium" : ""}>{r.label}</div>
                <div className="relative h-5">
                  <div className="absolute inset-y-0 left-0 right-0 rounded-[3px] bg-[#f3f2ee]" />
                  <div
                    className={`absolute inset-y-0 left-0 rounded-[3px] ${good ? (r.key === "boosted" ? "bg-accent" : "bg-[#7d828b]") : "bg-miss"}`}
                    style={{ width: `${Math.max(0.4, (100 * v) / max)}%` }}
                  />
                  <div className="absolute inset-y-[-4px] border-l border-dashed border-ink" style={{ left: "5%" }} />
                </div>
                <div className="tabular text-right font-mono">{pct(v, 1)}</div>
              </div>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-[300px_1fr_88px] text-[13px] text-faint">
          <div />
          <div style={{ paddingLeft: "calc(5% - 14px)" }}>5% limit</div>
        </div>
      </div>
      <p className="mt-4 max-w-[860px] text-muted">
        On the {m.data.heldOutKnownWinner} held-out tests with a real winner, shipping the predicted winner picked the wrong headline{" "}
        {pct(sim.abKnown.wrong.value, 0)} of the time. The fixed-size z-test is valid but needs {int(m.config.fixedN)} humans per arm for 80% power at
        the typical effect, about {Math.round(m.config.fixedN / m.data.medianHumansPerArm)} times the traffic these tests had; capped at the real
        traffic it decided {pct(fixed.abKnown.decided.value, 0)} of tests with a winner, and only by running every test to the end.
      </p>
    </Section>
  );
}
