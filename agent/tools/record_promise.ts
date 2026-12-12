import { defineTool } from "eve/tools";
import { z } from "zod";

import { tx } from "../lib/db";
import { rupees } from "../lib/money";
import { requireRole } from "../lib/roles";
import { audit, newId, requireRetailer, today } from "../lib/store";

export default defineTool({
  description: "Record a retailer's promise to pay an amount by a date (e.g. 'agle Somvaar 50k'). A promise is not a payment.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    amount: z.number().int().positive(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
  }),
  async execute({ retailer, amount, dueDate }, ctx) {
    const actor = requireRole(ctx, "record_promise");
    if (dueDate < today()) throw new Error("The promise date is in the past.");
    return tx(async (t) => {
      const r = await requireRetailer(retailer, t);
      const id = newId("pr");
      const source = actor.role === "salesman" ? "bittu" : "gurpreet";
      await t.query(
        `INSERT INTO promises (id, retailer_id, amount, due_date, source, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, r.id, amount, dueDate, source, actor.id],
      );
      await audit(t, actor, "promise_recorded", "promises", id, { retailerId: r.id, amount, dueDate });
      return { ok: true, promise: { id, shop: r.shop, amount: rupees(amount), dueDate, source } };
    });
  },
});
