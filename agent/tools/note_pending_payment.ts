import { defineTool } from "eve/tools";
import { z } from "zod";

import { rupees } from "../lib/money";
import { db, newId, now, requireRetailer, save, today } from "../lib/store";

export default defineTool({
  description:
    "Note a payment a retailer CLAIMS to have made (e.g. 'bhej diya 25000' or a UPI screenshot) as PENDING. Does not change dues. Gurpreet confirms it later with record_payment after checking the bank.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    amount: z.number().positive(),
    note: z.string().max(300).optional(),
  }),
  async execute({ retailer, amount, note }) {
    const r = requireRetailer(retailer);
    const p = { id: newId("pay"), retailerId: r.id, amount, date: today(), method: "claimed", status: "pending" as const, note, createdAt: now() };
    db().payments.push(p);
    save();
    return { ok: true, pendingPaymentId: p.id, shop: r.shop, amount: rupees(amount), note: "Recorded as pending, not verified. Dues unchanged." };
  },
});
