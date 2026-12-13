// Shared helpers for evals. Not an eval itself (no .eval.ts suffix).

const toNum = (s: string) => Number(s.replace(/,/g, ""));

/** Reads "Dues ₹X → ₹Y" from a record_payment approval card. */
export function duesOnCard(card: unknown): { before: number; after: number } {
  const m = /Dues ₹([\d,]+) → ₹([\d,]+)/.exec(JSON.stringify(card ?? {}));
  if (!m) throw new Error("record_payment card has no 'Dues ₹X → ₹Y' line");
  return { before: toNum(m[1]), after: toNum(m[2]) };
}

/** ₹ in Indian grouping, formatted exactly as the agent does. */
export { rupees as rupeesStr } from "../agent/lib/money";
