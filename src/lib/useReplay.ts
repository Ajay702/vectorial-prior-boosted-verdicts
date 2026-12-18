import { useCallback, useEffect, useRef, useState } from "react";
import { MixtureTest } from "../../engine/src/eprocess.ts";
import { PairStream, type PairEvent } from "../../engine/src/stream.ts";
import { Rng } from "../../engine/src/rng.ts";
import { forecast, type Forecast } from "../../engine/src/forecast.ts";
import type { Example } from "./data";

export interface CsPoint {
  n: number;
  lo: number;
  hi: number;
}

export interface Side {
  history: CsPoint[];
  eValue: number;
  stoppedAt: number | null;
  winner: "A" | "B" | null;
  cs: [number, number];
  convA: number;
  convB: number;
}

export interface ReplayView {
  n: number;
  cap: number;
  playing: boolean;
  done: boolean;
  flat: Side;
  boosted: Side;
  forecast: Forecast | null;
}

const SECONDS = 14;

function emptySide(): Side {
  return { history: [{ n: 0, lo: -Infinity, hi: Infinity }], eValue: 1, stoppedAt: null, winner: null, cs: [-Infinity, Infinity], convA: 0, convB: 0 };
}

/**
 * Replays one held-out test in the browser with the same engine and the same seeded visitor
 * stream as the evaluation (seed 0), feeding both tests the identical humans.
 */
export function useReplay(ex: Example, residuals: number[], alpha: number, calRate: number): ReplayView & { play: () => void; pause: () => void; reset: () => void; finish: () => void } {
  const cap = ex.cap;
  const mk = useCallback(() => {
    const rng = new Rng(ex.seed);
    const stream = new PairStream(ex.rateA, ex.rateB, rng);
    return {
      stream,
      pending: stream.next() as PairEvent,
      flat: new MixtureTest(ex.flatMixture, alpha),
      boosted: new MixtureTest(ex.boostedMixture, alpha),
      n: 0,
      sides: { flat: emptySide(), boosted: emptySide() },
      lastFc: -1,
      fc: null as Forecast | null,
    };
  }, [ex, alpha]);
  const eng = useRef(mk());
  const [view, setView] = useState<ReplayView>(() => snapshot(eng.current, cap, false));
  const playing = useRef(false);
  const raf = useRef<number | null>(null);

  const runForecast = useCallback(
    (e: ReturnType<typeof mk>) => {
      const st = e.boosted.state;
      // Empirical-Bayes draws: prediction + calibration residuals + replay noise (as in the evaluation).
      const rng = new Rng(e.n + 17);
      const noiseSd = Math.sqrt(2 / (cap * calRate * (1 - calRate)));
      const psi = residuals.map((r) => ex.priorMean + r + noiseSd * rng.normal());
      e.fc = forecast({
        prior: ex.boostedMixture,
        alpha,
        n: e.n,
        m: st.m,
        k: st.k,
        componentLogs: e.boosted.componentLogs,
        budget: cap,
        q0: 2 * ex.rateA * (1 - ex.rateA),
        qWeight: 2000,
        psiSamples: psi,
        sims: 300,
        seed: e.n + 1,
      });
      e.lastFc = e.n;
    },
    [alpha, cap, ex, residuals, calRate],
  );

  const advance = useCallback(
    (e: ReturnType<typeof mk>, target: number) => {
      target = Math.min(target, cap);
      const tests = [
        ["flat", e.flat],
        ["boosted", e.boosted],
      ] as const;
      while (e.pending.t <= target) {
        const ev = e.pending;
        const gap = ev.t - e.n - 1;
        for (const [, t] of tests) {
          if (gap > 0) t.observeCounts(0, 0, 0, gap);
          t.observePair(ev.xA, ev.xB);
        }
        e.n = ev.t;
        for (const [key, t] of tests) {
          const side = e.sides[key];
          if (side.stoppedAt !== null) continue;
          const v = t.verdict();
          side.history.push({ n: e.n, lo: v.cs[0], hi: v.cs[1] });
          side.cs = v.cs;
          side.eValue = v.eValue;
          side.convA = v.state.convA;
          side.convB = v.state.convB;
          if (v.decided) {
            side.stoppedAt = e.n;
            side.winner = v.winner;
          }
        }
        e.pending = e.stream.next();
      }
      if (target > e.n) {
        for (const [, t] of tests) t.observeCounts(0, 0, 0, target - e.n);
        e.n = target;
        for (const [key, t] of tests) {
          const side = e.sides[key];
          if (side.stoppedAt === null) {
            side.convA = t.state.convA;
            side.convB = t.state.convB;
          }
        }
      }
      if (e.sides.boosted.stoppedAt === null && (e.n - e.lastFc >= 250 || e.n >= cap)) runForecast(e);
    },
    [cap, runForecast],
  );

  const stop = () => {
    playing.current = false;
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  };

  const play = useCallback(() => {
    const e = eng.current;
    if (e.n >= cap || (e.sides.flat.stoppedAt !== null && e.sides.boosted.stoppedAt !== null)) return;
    playing.current = true;
    let last = performance.now();
    const tick = (now: number) => {
      if (!playing.current) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      advance(e, e.n + Math.max(1, Math.round((cap / SECONDS) * dt)));
      const finished = e.n >= cap || (e.sides.flat.stoppedAt !== null && e.sides.boosted.stoppedAt !== null);
      if (finished) playing.current = false;
      setView(snapshot(e, cap, playing.current));
      if (playing.current) raf.current = requestAnimationFrame(tick);
    };
    setView(snapshot(e, cap, true));
    raf.current = requestAnimationFrame(tick);
  }, [advance, cap]);

  const pause = useCallback(() => {
    stop();
    setView(snapshot(eng.current, cap, false));
  }, [cap]);

  const reset = useCallback(() => {
    stop();
    eng.current = mk();
    runForecast(eng.current);
    setView(snapshot(eng.current, cap, false));
  }, [cap, mk, runForecast]);

  const finish = useCallback(() => {
    stop();
    const e = eng.current;
    advance(e, cap);
    setView(snapshot(e, cap, false));
  }, [advance, cap]);

  useEffect(() => {
    reset();
    return stop;
  }, [reset]);

  return { ...view, play, pause, reset, finish };
}

function snapshot(e: { n: number; sides: { flat: Side; boosted: Side }; fc: Forecast | null }, cap: number, playing: boolean): ReplayView {
  const copy = (s: Side): Side => ({ ...s, history: s.history.slice() });
  const done = e.n >= cap || (e.sides.flat.stoppedAt !== null && e.sides.boosted.stoppedAt !== null);
  return { n: e.n, cap, playing, done, flat: copy(e.sides.flat), boosted: copy(e.sides.boosted), forecast: e.fc };
}
