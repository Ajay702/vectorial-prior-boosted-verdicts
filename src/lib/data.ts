import { useEffect, useState } from "react";
import type { Mixture, PriorCalibration } from "../../engine/src/prior.ts";

export type CI = [number, number];
export interface Rate {
  value: number;
  ci: CI;
}
export interface Summary {
  runs: number;
  tests: number;
  decided: Rate;
  wrong: Rate;
  covered: Rate;
  meanHumans: number;
  medianHumans: number;
  p90Humans: number;
}
export interface MethodResult {
  key: string;
  label: string;
  group: "main" | "stress" | "sweep" | "baseline";
  aa: Summary;
  abKnown: Summary;
  abAll: Summary;
}
export interface TestCard {
  id: string;
  week: number;
  headlineA: string;
  headlineB: string;
  rateA: number;
  rateB: number;
  cap: number;
  psiTrue: number;
  predPsi: number;
  priorMean: number;
  priorSd: number;
  knownWinner: "A" | "B" | null;
}
export interface Bin {
  lo: number;
  hi: number;
  n: number;
  predicted: number;
  observed: number;
  ci: CI;
}
export interface ForecastCal {
  n: number;
  bins: Bin[];
  brier: number;
  brierBaseline: number;
  interval80: Rate;
}
export interface Metrics {
  generated: string;
  config: { alpha: number; seeds: number; peekEvery: number; fixedN: number; forecastSims: number };
  data: {
    testsRaw: number;
    srmDropped: number;
    kept: number;
    calibrationTests: number;
    heldOutTests: number;
    heldOutKnownWinner: number;
    splitAfterWeek: number;
    medianHumansPerArm: number;
    medianClickRate: number;
  };
  model: { lambda: number; oofCorr: number; heldOutCorr: number; rankAccuracy: { value: number; n: number; ci: CI } };
  predictors: {
    key: string;
    label: string;
    illustrative: boolean;
    heldOutCorr: number;
    calibration: PriorCalibration;
    trust: number;
  }[];
  methods: MethodResult[];
  savings: Record<string, { knownWinner: Rate; all: Rate }>;
  medianCis: Record<string, CI>;
  misses: {
    slowest: (TestCard & { extraHumans: number })[];
    aaFalseWinners: (TestCard & { falseWinnerRate: number })[];
    undercovered: (TestCard & { coverage: number })[];
  };
  forecast: { start: ForecastCal; quarter: ForecastCal };
}
export interface Example extends TestCard {
  why: string;
  seed: number;
  boostedMixture: Mixture;
  flatMixture: Mixture;
  flatSd: number;
  trust: number;
}
export interface Examples {
  alpha: number;
  calRate: number;
  forecastResiduals: number[];
  examples: Example[];
}
export interface Results {
  metrics: Metrics;
  examples: Examples;
}

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: Results };

export function useResults(): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let live = true;
    const get = async (name: string) => {
      const r = await fetch(`${import.meta.env.BASE_URL}${name}`);
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    };
    Promise.all([get("metrics.json"), get("examples.json")])
      .then(([metrics, examples]) => live && setState({ status: "ready", data: { metrics, examples } }))
      .catch((e: Error) => live && setState({ status: "error", message: e.message }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export function method(m: Metrics, key: string): MethodResult {
  const r = m.methods.find((x) => x.key === key);
  if (!r) throw new Error(`missing method ${key}`);
  return r;
}
