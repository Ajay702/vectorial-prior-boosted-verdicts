import { useEffect, useState } from "react";

export type Ci = { value: number; ci: [number, number] };
export type MethodStats = {
  coverage: Ci;
  width: number;
  accuracy: Ci;
  wrong_call_rate: number;
  call_rate: number;
};
export type BudgetCell = {
  synthetic: MethodStats;
  pooled: MethodStats;
  anchored: MethodStats;
  effective_n: { ratio: number; ci: [number, number]; humans: number };
  flag_rate: Ci;
};
export type Calibration = {
  simulator: string;
  beta: number;
  kappa: number;
  corr: number;
  corr_ci: [number, number];
  effect_recovered: number;
  n_tests: number;
  informative: boolean;
};
export type EvalReport = {
  config: {
    level: number;
    budgets: number[];
    n_synthetic_per_arm: number;
    resamples: number;
    holdout_tests: number;
    exploratory_tests: number;
    plan_tests: number;
    plan_pilots: number;
    cleaning: Record<string, Record<string, number>>;
  };
  results: {
    budgets: number[];
    human: Record<string, MethodStats>;
    simulators: Record<string, { label: string; calibration: Calibration; by_budget: Record<string, BudgetCell> }>;
  };
  planner: {
    pilot: number;
    half_width: number;
    assurance: number;
    simulators: Record<
      string,
      { met: Ci; met_classical: Ci; median_n: number; median_n_classical: number; unreachable: number }
    >;
  };
};

export type Interval = { estimate: number; lo: number; hi: number };
export type Verdict = {
  level: number;
  prior: { mu: number; tau: number; simulated_lift: number };
  human_only: Interval;
  anchored: Interval;
  synthetic_only: Interval;
  naive_pool: Interval;
  effective_n_ratio: number;
  flag: { z: number; p_value: number; conflict: boolean; sign_conflict: boolean; status: string };
  plan: {
    target_half_width: number;
    n_total: number | null;
    n_more: number | null;
    n_classical: number | null;
    n_exclude_zero: number | null;
  };
  human_counts: [number, number, number, number];
  synthetic_counts: [number, number, number, number];
};
export type Arm = { headline: string; ctr: number; impressions: number; clicks: number };
export type ExampleTest = {
  id: string;
  short: string;
  date: string;
  a: Arm;
  b: Arm;
  true_lift: number;
  runs: Record<string, { sim_rate: [number, number]; by_budget: Record<string, Verdict[]> }>;
};
export type Examples = {
  half_width: number;
  n_synthetic_per_arm: number;
  simulators: Record<string, string>;
  budgets: number[];
  tests: ExampleTest[];
};

export type PairedCell = {
  scenario: string;
  n: number;
  reps: number;
  mean_lambda: number;
  person_corr: number;
  human: { coverage: number; coverage_ci: [number, number]; width: number };
  ppi: { coverage: number; coverage_ci: [number, number]; width: number };
  synthetic: { coverage: number; coverage_ci: [number, number]; width: number };
  pooled: { coverage: number; coverage_ci: [number, number]; width: number };
  effective_n_ratio: number;
};
export type Paired = {
  true_lift: number;
  n_synthetic_per_arm: number;
  reps: number;
  scenarios: Record<string, { label: string }>;
  cells: PairedCell[];
};

export type Bundle = { evalr: EvalReport; examples: Examples; paired: Paired };

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: Bundle };

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export function useResults(): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    const base = import.meta.env.BASE_URL;
    Promise.all([
      getJson<EvalReport>(`${base}eval.json`),
      getJson<Examples>(`${base}examples.json`),
      getJson<Paired>(`${base}paired.json`),
    ])
      .then(([evalr, examples, paired]) => alive && setState({ status: "ready", data: { evalr, examples, paired } }))
      .catch((e: Error) => alive && setState({ status: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export const SIM_ORDER = ["good", "attenuated", "text", "noise", "drifted"] as const;
export const SIM_SHORT: Record<string, string> = {
  good: "Good",
  attenuated: "Attenuated",
  text: "Text model",
  noise: "No signal",
  drifted: "Drifted",
};
export const SIM_NOTE: Record<string, string> = {
  good: "True click rate plus noise and a level bias. Predicted lift correlates 0.71 with the real one.",
  attenuated: "Same, but every effect shrunk to 39% of its size, as Spotify measured for LLM panels.",
  text: "A real TF-IDF + ridge headline model trained on the other split. Correlation 0.24.",
  noise: "Pure noise. Anything it adds comes from calibration alone (lifts are usually small).",
  drifted: "Calibrated as good on past tests, then predicts the opposite on new ones.",
};
