import { defineTool } from "eve/tools";
import { z } from "zod";

import { rupees } from "../lib/money";
import { roleOf } from "../lib/roles";
import { db, newId, now, requireRetailer, save } from "../lib/store";

export default defineTool({
  description: "Record a retailer's promise to pay an amount by a date (e.g. 'agle Somvaar 50k').",
  inputSchema: z.object({
    retailer: z.string().min(1),
    amount: z.number().positive(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
  }),
  async execute({ retailer, amount, dueDate }, ctx) {
    const r = requireRetailer(retailer);
    const role = roleOf(ctx.session.auth.current as never);
    const p = {
      id: newId("pr"),
      retailerId: r.id,
      amount,
      dueDate,
      source: role === "salesman" ? ("bittu" as const) : ("gurpreet" as const),
      status: "open" as const,
      createdAt: now(),
    };
    db().promises.push(p);
    save();
    return { ok: true, promise: { ...p, amount: rupees(amount) } };
  },
});
