import { Section } from "@/components/Section";

const LIMITS = [
  "The good and attenuated simulators are built from the true click rates plus noise, to show what a well-calibrated SAPIENS would give. Only the text model is a real predictor, and it is weak (correlation 0.24).",
  "Ground truth is each headline’s full-traffic click rate in the archive, which is itself an estimate from about 3,000 views per arm.",
  "Upworthy headlines and click-through are not Vectorial’s use cases (landing pages, ads, onboarding). The method carries over; the numbers will not.",
  "The interval is valid for any simulator, but the prior is calibrated per simulator and product area. A new domain needs its own back-test of past A/B results.",
  "The point estimate is pulled toward the simulation. When the flag fires, read the human-only interval.",
  "The per-person (PPI++) results use a labelled synthetic population, not real Prolific data.",
];

export function Limits() {
  return (
    <Section id="limits" step="7 · Limits" title="What this does not show">
      <ul className="grid max-w-[980px] grid-cols-2 gap-x-10 gap-y-3 text-muted">
        {LIMITS.map((l) => (
          <li key={l} className="border-l-2 border-line pl-4">
            {l}
          </li>
        ))}
      </ul>
    </Section>
  );
}
