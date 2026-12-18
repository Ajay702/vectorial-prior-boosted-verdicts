// Replayed human visitors. Arm A's i-th visitor and arm B's i-th visitor form pair i;
// each converts independently at its arm's rate. Most pairs have no conversion at all,
// so the stream jumps straight to the next pair where somebody converted (a geometric
// gap), which is exact and keeps thousands of replays per test cheap.

import { Rng } from "./rng.ts";

export interface PairEvent {
  /** 1-based index of the pair (= humans per arm so far, including this pair). */
  t: number;
  xA: 0 | 1;
  xB: 0 | 1;
}

export class PairStream {
  private readonly rng: Rng;
  private readonly r: number;
  private readonly pOnlyA: number;
  private readonly pOnlyB: number;
  private t = 0;

  constructor(pA: number, pB: number, rng: Rng) {
    this.rng = rng;
    this.r = 1 - (1 - pA) * (1 - pB);
    this.pOnlyA = (pA * (1 - pB)) / this.r;
    this.pOnlyB = ((1 - pA) * pB) / this.r;
  }

  /** Next pair in which at least one human converted. */
  next(): PairEvent {
    this.t += 1 + this.rng.geometric(this.r);
    const u = this.rng.next();
    if (u < this.pOnlyA) return { t: this.t, xA: 1, xB: 0 };
    if (u < this.pOnlyA + this.pOnlyB) return { t: this.t, xA: 0, xB: 1 };
    return { t: this.t, xA: 1, xB: 1 };
  }
}
