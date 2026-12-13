import { defineTool } from "eve/tools";
import { z } from "zod";

import { q } from "../lib/db";
import { rupees } from "../lib/money";
import { maskPhone } from "../lib/phone";
import { requireRole } from "../lib/roles";
import { collectible, daysBetween, openInvoices, outstanding, requireRetailer, today } from "../lib/store";

export default defineTool({
  description:
    "Look up one retailer's account: tier, dues (total and undisputed), open bills, promises, disputes, unverified payment claims, WhatsApp opt-in. Accepts shop name, owner name or id (e.g. 'Arora').",
  inputSchema: z.object({ retailer: z.string().min(1) }),
  async execute({ retailer }, ctx) {
    const { role } = requireRole(ctx, "get_account");
    const r = await requireRetailer(retailer);
    const promises = await q(`SELECT id, amount, due_date::text AS due_date, status, source FROM promises WHERE retailer_id = $1 ORDER BY created_at`, [r.id]);
    const claims = await q(`SELECT id, amount, reference, status, created_at FROM payment_claims WHERE retailer_id = $1 AND status = 'pending' ORDER BY created_at`, [r.id]);
    const disputes = await q(`SELECT id, invoice_id, reason FROM disputes WHERE retailer_id = $1 AND status = 'open'`, [r.id]);
    return {
      id: r.id,
      shop: r.shop,
      owner: r.owner,
      area: r.area,
      tier: r.tier,
      due: rupees(outstanding(r)),
      dueAmount: outstanding(r),
      undisputedDue: rupees(collectible(r)),
      openBills: openInvoices(r).map((i) => ({
        bill: i.id,
        date: i.date,
        amount: rupees(i.amount - i.paid),
        ageDays: daysBetween(i.date, today()),
        disputed: i.disputed,
      })),
      promises: promises.map((p) => ({ id: p.id, amount: rupees(Number(p.amount)), dueDate: p.due_date, status: p.status, source: p.source })),
      unverifiedClaims: claims.map((c) => ({ id: c.id, amount: c.amount ? rupees(Number(c.amount)) : "?", reference: c.reference })),
      openDisputes: disputes.map((d) => ({ id: d.id, bill: d.invoice_id ?? "all bills", reason: d.reason })),
      phone: maskPhone(r.phone),
      phoneVerified: r.phoneVerified,
      whatsappLinked: !!r.waId,
      whatsappOptIn: r.whatsappOptIn,
      ownerChanged: r.ownerChanged,
      creditLimit: (role === "owner" || role === "judge") && r.creditLimit !== null ? rupees(r.creditLimit) : undefined,
      notes: r.notes,
    };
  },
});
