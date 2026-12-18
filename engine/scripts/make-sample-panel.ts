// Writes data/sample-panel.csv: a synthetic Prolific-style panel, 6,000 humans (about 3,000 per arm) in arrival
// order, randomly assigned, true conversion 3.0% (A) and 5.0% (B). Seeded.
import { writeFileSync } from "node:fs";
import { Rng } from "../src/rng.ts";
const r = new Rng(2026);
const lines = ["arm,converted"];
for (let i = 0; i < 6000; i++) {
  const arm = r.next() < 0.5 ? "A" : "B";
  const p = arm === "A" ? 0.03 : 0.05;
  lines.push(`${arm},${r.next() < p ? 1 : 0}`);
}
writeFileSync(new URL("../../data/sample-panel.csv", import.meta.url), lines.join("\n") + "\n");
