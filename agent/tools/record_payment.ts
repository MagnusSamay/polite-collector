import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { rupees } from "../lib/money";
import { db, newId, now, openInvoices, outstanding, requireRetailer, save, today } from "../lib/store";

export default defineTool({
  description:
    "Record a payment Gurpreet has CONFIRMED (seen in the bank or cash in hand). Applies it to the oldest open bills. Never use this for a retailer's claim or a screenshot alone: use note_pending_payment for those.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    amount: z.number().positive(),
    method: z.enum(["cash", "upi", "bank", "cheque"]),
    pendingPaymentId: z.string().optional().describe("If this confirms a pending claim, its id."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) => `Record ${rupees(input.amount)} received (${input.method}) from ${input.retailer}?`,
  },
  async execute({ retailer, amount, method, pendingPaymentId }) {
    const r = requireRetailer(retailer);
    const due = outstanding(r);
    if (amount > due) throw new Error(`${rupees(amount)} is more than ${r.shop}'s dues of ${rupees(due)}.`);
    let left = amount;
    for (const inv of openInvoices(r).sort((a, b) => a.date.localeCompare(b.date))) {
      const take = Math.min(left, inv.amount - inv.paid);
      inv.paid += take;
      left -= take;
      if (left <= 0) break;
    }
    const s = db();
    const pending = pendingPaymentId ? s.payments.find((p) => p.id === pendingPaymentId) : undefined;
    if (pending) {
      pending.status = "confirmed";
      pending.amount = amount;
      pending.method = method;
    } else {
      s.payments.push({ id: newId("pay"), retailerId: r.id, amount, date: today(), method, status: "confirmed", createdAt: now() });
    }
    save();
    return { ok: true, shop: r.shop, received: rupees(amount), nowDue: rupees(outstanding(r)) };
  },
});
