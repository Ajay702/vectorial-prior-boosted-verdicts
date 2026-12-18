// Stand-in for SAPIENS: a cheap headline click-rate model.
//
// TF-IDF on word unigrams and bigrams, ridge regression on the within-test centred logit
// click rate. Features are centred within each test the same way (a fixed-effects
// regression), so the model learns what makes one headline beat its siblings, not which week
// or image drew more traffic. Rows are weighted by the inverse sampling variance of their
// logit, capped so a few huge tests don't dominate. The ridge system is solved by conjugate
// gradients on sparse rows.

import type { AbTest } from "./data.ts";

const TOK = /[a-z0-9']+/g;

export function tokens(headline: string): string[] {
  const t = headline.toLowerCase().match(TOK) ?? [];
  const out = t.slice();
  for (let i = 0; i + 1 < t.length; i++) out.push(t[i] + " " + t[i + 1]);
  // A few shape features copywriters care about.
  if (/\?/.test(headline)) out.push("#question");
  if (/\d/.test(headline)) out.push("#number");
  if (/\b(you|your)\b/i.test(headline)) out.push("#you");
  out.push(`#len${Math.min(6, Math.floor(t.length / 4))}`);
  return out;
}

interface SparseRow {
  idx: Int32Array;
  val: Float64Array;
}

export class HeadlineModel {
  readonly lambda: number;
  readonly minDf: number;
  vocab = new Map<string, number>();
  idf: number[] = [];
  w: Float64Array = new Float64Array(0);

  constructor(lambda = 2, minDf = 3) {
    this.lambda = lambda;
    this.minDf = minDf;
  }

  private vec(headline: string): Map<number, number> {
    const tf = new Map<number, number>();
    for (const tok of tokens(headline)) {
      const j = this.vocab.get(tok);
      if (j !== undefined) tf.set(j, (tf.get(j) ?? 0) + 1);
    }
    let norm = 0;
    for (const [j, c] of tf) {
      const x = (1 + Math.log(c)) * this.idf[j];
      tf.set(j, x);
      norm += x * x;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [j, x] of tf) tf.set(j, x / norm);
    return tf;
  }

  fit(tests: AbTest[]): this {
    const df = new Map<string, number>();
    let docs = 0;
    for (const t of tests)
      for (const a of t.arms) {
        docs++;
        for (const tok of new Set(tokens(a.headline))) df.set(tok, (df.get(tok) ?? 0) + 1);
      }
    const kept = [...df.entries()].filter(([, c]) => c >= this.minDf).map(([tok]) => tok).sort();
    this.vocab = new Map(kept.map((tok, i) => [tok, i]));
    this.idf = kept.map((tok) => Math.log((1 + docs) / (1 + df.get(tok)!)) + 1);

    const rows: SparseRow[] = [];
    const ys: number[] = [];
    const ws: number[] = [];
    for (const t of tests) {
      const vs = t.arms.map((a) => this.vec(a.headline));
      const ls = t.arms.map((a) => Math.log((a.clicks + 0.5) / (a.impressions - a.clicks + 0.5)));
      const k = t.arms.length;
      const mv = new Map<number, number>();
      for (const v of vs) for (const [j, x] of v) mv.set(j, (mv.get(j) ?? 0) + x / k);
      const ml = ls.reduce((s, x) => s + x, 0) / k;
      t.arms.forEach((a, i) => {
        const row = new Map<number, number>();
        for (const [j, x] of mv) row.set(j, -x);
        for (const [j, x] of vs[i]) row.set(j, (row.get(j) ?? 0) + x);
        const ent = [...row.entries()].filter(([, x]) => Math.abs(x) > 1e-12);
        rows.push({ idx: Int32Array.from(ent.map((e) => e[0])), val: Float64Array.from(ent.map((e) => e[1])) });
        ys.push(ls[i] - ml);
        const v = 1 / (a.clicks + 0.5) + 1 / (a.impressions - a.clicks + 0.5);
        ws.push(Math.min(1 / v, 150) / 150);
      });
    }
    this.w = this.solve(rows, ys, ws, kept.length);
    return this;
  }

  /** (X'WX + lambda I) w = X'Wy by conjugate gradients. */
  private solve(rows: SparseRow[], ys: number[], ws: number[], p: number): Float64Array {
    const lam = this.lambda;
    const mul = (v: Float64Array): Float64Array => {
      const out = new Float64Array(p);
      for (let j = 0; j < p; j++) out[j] = lam * v[j];
      for (let r = 0; r < rows.length; r++) {
        const { idx, val } = rows[r];
        let s = 0;
        for (let q = 0; q < idx.length; q++) s += val[q] * v[idx[q]];
        s *= ws[r];
        if (s !== 0) for (let q = 0; q < idx.length; q++) out[idx[q]] += val[q] * s;
      }
      return out;
    };
    const b = new Float64Array(p);
    rows.forEach(({ idx, val }, r) => {
      for (let q = 0; q < idx.length; q++) b[idx[q]] += val[q] * ys[r] * ws[r];
    });
    const w = new Float64Array(p);
    const res = Float64Array.from(b);
    const d = Float64Array.from(b);
    const dot = (x: Float64Array, y: Float64Array) => {
      let s = 0;
      for (let i = 0; i < x.length; i++) s += x[i] * y[i];
      return s;
    };
    let rr = dot(res, res);
    const bn = Math.sqrt(rr) || 1;
    for (let it = 0; it < 400; it++) {
      const ad = mul(d);
      const alpha = rr / (dot(d, ad) || 1e-300);
      for (let i = 0; i < p; i++) {
        w[i] += alpha * d[i];
        res[i] -= alpha * ad[i];
      }
      const rn = dot(res, res);
      if (Math.sqrt(rn) < 1e-7 * bn) break;
      const beta = rn / rr;
      for (let i = 0; i < p; i++) d[i] = res[i] + beta * d[i];
      rr = rn;
    }
    return w;
  }

  /** Relative logit click rate. Only differences between headlines of one test mean anything. */
  score(headline: string): number {
    let s = 0;
    for (const [j, x] of this.vec(headline)) s += this.w[j] * x;
    return s;
  }

  /** Predicted log odds ratio of B over A. */
  predictPsi(t: { a: { headline: string }; b: { headline: string } }): number {
    return this.score(t.b.headline) - this.score(t.a.headline);
  }
}
