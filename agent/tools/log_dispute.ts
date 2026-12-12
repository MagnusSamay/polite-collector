import { defineTool } from "eve/tools";
import { z } from "zod";

import { tx } from "../lib/db";
import { requireRole } from "../lib/roles";
import { audit, newId, requireRetailer } from "../lib/store";

export default defineTool({
  description:
    "Record that a retailer disputes a bill (damaged stock, wrong rate, short delivery). That bill is left out of reminders; a dispute with no bill number pauses all reminders for the shop.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    invoiceId: z.string().optional(),
    reason: z.string().min(3).max(500),
  }),
  async execute({ retailer, invoiceId, reason }, ctx) {
    const actor = requireRole(ctx, "log_dispute");
    return tx(async (t) => {
      const r = await requireRetailer(retailer, t);
      const bill = invoiceId ? r.invoices.find((i) => i.id.toUpperCase() === invoiceId.trim().toUpperCase()) : undefined;
      if (invoiceId && !bill) throw new Error(`${r.shop} has no bill ${invoiceId}. Bills: ${r.invoices.map((i) => i.id).join(", ")}`);
      const id = newId("dp");
      await t.query(`INSERT INTO disputes (id, retailer_id, invoice_id, reason, created_by) VALUES ($1,$2,$3,$4,$5)`, [
        id, r.id, bill?.id ?? null, reason, actor.id,
      ]);
      await audit(t, actor, "dispute_logged", "disputes", id, { retailerId: r.id, invoiceId: bill?.id ?? null });
      return {
        ok: true,
        dispute: { id, shop: r.shop, bill: bill?.id ?? "all bills", reason },
        note: bill ? `${bill.id} is left out of reminders to ${r.shop} until resolved.` : `Reminders to ${r.shop} are paused until this is resolved.`,
      };
    });
  },
});
