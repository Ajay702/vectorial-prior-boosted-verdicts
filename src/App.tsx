import { Loader2 } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useResults } from "@/lib/data";
import { Hero, Problem } from "@/sections/Intro";
import { Playground } from "@/sections/Playground";
import { Measured } from "@/sections/Measured";
import { Stress } from "@/sections/Stress";
import { Forecast } from "@/sections/Forecast";
import { Misses, Plug } from "@/sections/Plug";

export default function App() {
  const state = useResults();
  return (
    <TooltipProvider delayDuration={150}>
      <div className="mx-auto max-w-[1100px] px-8">
        <nav className="flex h-14 items-center justify-between border-b border-line text-sm">
          <span className="font-medium">Prior-boosted A/B verdicts</span>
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
            <Playground data={state.data} />
            <Measured data={state.data} />
            <Stress data={state.data} />
            <Forecast data={state.data} />
            <Misses data={state.data} />
            <Plug data={state.data} />
            <footer className="border-t border-line py-10 text-sm text-muted">
              Data: The Upworthy Research Archive (Matias, Munger, Le Quere and Ebersole, Scientific Data 2021,{" "}
              <a className="text-accent hover:underline" href="https://doi.org/10.1038/s41597-021-00934-7">
                doi:10.1038/s41597-021-00934-7
              </a>
              ), CC BY 4.0. Code MIT. Not affiliated with Vectorial; SAPIENS is their product and is not used here.
            </footer>
          </main>
        )}
      </div>
    </TooltipProvider>
  );
}
