// Load and clean the Upworthy Research Archive (exploratory packages file).
//
// Cleaning rules:
//  * drop tests created 2013-06-25 .. 2014-01-10, the window the archive documents as having
//    unreliable randomisation (a caching problem caused sample-ratio mismatch);
//  * drop exact duplicate packages inside a test, packages with no impressions or no clicks;
//  * keep text comparisons: arm A is the first-created package, arm B is the first later
//    package with the same image and a different headline. Both are fixed before looking at
//    any outcome, so there is no winner's-curse selection.
// Ground truth for the replay is each arm's full-traffic click rate.

import { zTestP } from "./baselines.ts";

export interface Arm {
  headline: string;
  impressions: number;
  clicks: number;
}

export interface AbTest {
  id: string;
  week: number;
  created: string;
  a: Arm;
  b: Arm;
  /** All clean arms of the test (for training the headline model). */
  arms: Arm[];
}

/** RFC 4180 CSV parser (quoted fields, embedded commas, quotes and newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let quoted = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      quoted = true;
      i++;
    } else if (c === ",") {
      row.push(field);
      field = "";
      i++;
    } else if (c === "\n" || c === "\r") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
      if (c === "\r" && text[i + 1] === "\n") i++;
      i++;
    } else {
      field += c;
      i++;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const SRM_START = "2013-06-25";
const SRM_END = "2014-01-10";

export interface LoadStats {
  testsRaw: number;
  srmDropped: number;
  singleArm: number;
  noTextPair: number;
  kept: number;
}

export function loadTests(csvText: string): { tests: AbTest[]; stats: LoadStats } {
  const rows = parseCsv(csvText);
  const head = rows[0];
  const col = (name: string) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`missing column ${name}`);
    return i;
  };
  const I = {
    created: col("created_at"),
    test: col("clickability_test_id"),
    headline: col("headline"),
    image: col("eyecatcher_id"),
    excerpt: col("excerpt"),
    lede: col("lede"),
    share: col("share_text"),
    imp: col("impressions"),
    clk: col("clicks"),
    week: col("test_week"),
  };
  const groups = new Map<string, string[][]>();
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length < head.length) continue;
    const id = row[I.test];
    let g = groups.get(id);
    if (!g) groups.set(id, (g = []));
    g.push(row);
  }
  const stats: LoadStats = { testsRaw: groups.size, srmDropped: 0, singleArm: 0, noTextPair: 0, kept: 0 };
  const tests: AbTest[] = [];
  for (const [id, g] of groups) {
    g.sort((x, y) => (x[I.created] < y[I.created] ? -1 : x[I.created] > y[I.created] ? 1 : 0));
    const created = g[0][I.created].slice(0, 10);
    if (created >= SRM_START && created <= SRM_END) {
      stats.srmDropped++;
      continue;
    }
    const seen = new Set<string>();
    const arms: (Arm & { image: string })[] = [];
    for (const r of g) {
      const key = [r[I.headline], r[I.image], r[I.excerpt], r[I.lede], r[I.share]].join("\u0001");
      if (seen.has(key)) continue;
      seen.add(key);
      const impressions = parseInt(r[I.imp] || "0", 10);
      const clicks = parseInt(r[I.clk] || "0", 10);
      if (!(impressions > 0) || !(clicks > 0) || clicks >= impressions) continue;
      arms.push({ headline: r[I.headline].trim(), image: r[I.image], impressions, clicks });
    }
    if (arms.length < 2) {
      stats.singleArm++;
      continue;
    }
    const a = arms[0];
    const b = arms.slice(1).find((x) => x.image === a.image && x.headline && x.headline !== a.headline);
    if (!b || !a.headline) {
      stats.noTextPair++;
      continue;
    }
    const strip = (x: Arm & { image: string }): Arm => ({ headline: x.headline, impressions: x.impressions, clicks: x.clicks });
    tests.push({ id, week: parseInt(g[0][I.week], 10), created, a: strip(a), b: strip(b), arms: arms.map(strip) });
  }
  tests.sort((x, y) => (x.created < y.created ? -1 : x.created > y.created ? 1 : x.id < y.id ? -1 : 1));
  stats.kept = tests.length;
  return { tests, stats };
}

/** True log odds ratio of B vs A at the full-traffic rates. */
export function truePsi(t: AbTest): number {
  const pA = t.a.clicks / t.a.impressions;
  const pB = t.b.clicks / t.b.impressions;
  return Math.log(pB / (1 - pB)) - Math.log(pA / (1 - pA));
}

/** Sampling variance of the observed log odds ratio. */
export function psiVar(t: AbTest): number {
  const v = (c: number, n: number) => 1 / c + 1 / (n - c);
  return v(t.a.clicks, t.a.impressions) + v(t.b.clicks, t.b.impressions);
}

/** "Known winner": the full-traffic difference is significant at 5% (two-sided). */
export function knownWinner(t: AbTest): "A" | "B" | null {
  const p = zTestP(t.a.clicks, t.a.impressions, t.b.clicks, t.b.impressions);
  if (p >= 0.05) return null;
  return t.b.clicks / t.b.impressions > t.a.clicks / t.a.impressions ? "B" : "A";
}
