import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A lift (difference in click rate) in percentage points, signed. */
export function pp(x: number, digits = 2) {
  const v = x * 100;
  const s = v.toFixed(digits);
  return (v > 0 ? "+" : v < 0 ? "−" : "") + s.replace("-", "") + " pp";
}

export function pct(x: number, digits = 0) {
  return (x * 100).toFixed(digits) + "%";
}

export function rate(x: number) {
  return (x * 100).toFixed(2) + "%";
}

export function int(n: number) {
  return Math.round(n).toLocaleString("en-US");
}

export function times(x: number) {
  return x.toFixed(2) + "×";
}

/** Odds ratio as a signed relative change, e.g. 1.23 -> "+23%". */
export function orPct(or: number, digits = 0) {
  if (!Number.isFinite(or)) return or > 0 ? "+∞" : "−100%";
  const v = (or - 1) * 100;
  return (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(digits) + "%";
}
