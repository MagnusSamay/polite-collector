import { defineTool } from "eve/tools";
import { z } from "zod";

import { db, newId, now, requireRetailer, save } from "../lib/store";

export default defineTool({
  description:
    "Record that a retailer disputes a bill (damaged stock, wrong rate, short delivery). Puts reminders for that shop on hold.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    invoiceId: z.string().optional(),
    reason: z.string().min(3).max(500),
  }),
  async execute({ retailer, invoiceId, reason }, ctx) {
    const r = requireRetailer(retailer);
    const d = {
      id: newId("dp"),
      retailerId: r.id,
      invoiceId,
      reason,
      status: "open" as const,
      createdAt: now(),
      by: ctx.session.auth.current?.principalId ?? "unknown",
    };
    db().disputes.push(d);
    save();
    return { ok: true, dispute: d, note: `Reminders to ${r.shop} are paused until this is resolved.` };
  },
});
