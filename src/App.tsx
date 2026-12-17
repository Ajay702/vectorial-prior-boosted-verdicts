import { Loader2 } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useResults } from "@/lib/data";
import { Hero } from "@/sections/Hero";
import { Problem } from "@/sections/Problem";
import { Example } from "@/sections/Example";
import { Results } from "@/sections/Results";
import { Guardrails } from "@/sections/Guardrails";
import { Planner } from "@/sections/Planner";
import { Twins } from "@/sections/Twins";
import { Limits } from "@/sections/Limits";

export default function App() {
  const state = useResults();
  return (
    <TooltipProvider delayDuration={150}>
      <div className="mx-auto max-w-[1100px] px-8">
        <nav className="flex h-14 items-center justify-between border-b border-line text-sm">
          <span className="font-medium">Anchored verdicts</span>
          <span className="text-muted">Unofficial demo for Vectorial, built from public information</span>
        </nav>
        {state.status === "loading" && (
          <div className="flex h-[60vh] items-center justify-center gap-2 text-muted">
            <Loader2 className="size-4 animate-spin" /> Loading evaluation results
          </div>
        )}
        {state.status === "error" && (
          <div className="mx-auto mt-24 max-w-lg rounded-lg border border-line bg-surface p-6">
            <div className="font-medium">Could not load the results</div>
            <p className="mt-1 text-sm text-muted">{state.message}</p>
            <p className="mt-3 text-sm text-muted">
              Run <code className="font-mono text-ink">npm run eval</code> to regenerate the files in{" "}
              <code className="font-mono text-ink">results/</code>, then reload.
            </p>
          </div>
        )}
        {state.status === "ready" && (
          <main>
            <Hero data={state.data} />
            <Problem data={state.data} />
            <Example data={state.data} />
            <Results data={state.data} />
            <Guardrails data={state.data} />
            <Planner data={state.data} />
            <Twins data={state.data} />
            <Limits />
            <footer className="border-t border-line py-10 text-sm text-muted">
              Data: The Upworthy Research Archive (Matias, Munger, Le Quere and Ebersole, Scientific Data 2021,{" "}
              <a className="text-accent hover:underline" href="https://doi.org/10.1038/s41597-021-00934-7">
                doi:10.1038/s41597-021-00934-7
              </a>
              ), CC BY 4.0. Not affiliated with Vectorial or Upworthy. Engine and evaluation code: MIT.
            </footer>
          </main>
        )}
      </div>
    </TooltipProvider>
  );
}
