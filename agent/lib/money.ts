const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** 185000 -> "₹1,85,000" (Indian digit grouping). */
export function rupees(amount: number): string {
  return `₹${inr.format(Math.round(amount))}`;
}

/** Round up to the next multiple of `step`. */
export function roundUp(amount: number, step: number): number {
  return Math.ceil(amount / step) * step;
}
