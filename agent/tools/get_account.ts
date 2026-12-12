import { defineTool } from "eve/tools";
import { z } from "zod";

import { rupees } from "../lib/money";
import { maskPhone } from "../lib/phone";
import { daysBetween, db, hasOpenDispute, openInvoices, outstanding, requireRetailer, today } from "../lib/store";

export default defineTool({
  description:
    "Look up one retailer's account: tier, dues, open bills, promises, disputes, WhatsApp opt-in. Accepts shop name, owner name or id (e.g. 'Arora').",
  inputSchema: z.object({ retailer: z.string().min(1) }),
  async execute({ retailer }) {
    const r = requireRetailer(retailer);
    const s = db();
    return {
      id: r.id,
      shop: r.shop,
      owner: r.owner,
      area: r.area,
      tier: r.tier,
      due: rupees(outstanding(r)),
      dueAmount: outstanding(r),
      openBills: openInvoices(r).map((i) => ({
        bill: i.id,
        date: i.date,
        amount: rupees(i.amount - i.paid),
        ageDays: daysBetween(i.date, today()),
      })),
      promises: s.promises.filter((p) => p.retailerId === r.id).map((p) => ({ ...p, amount: rupees(p.amount) })),
      pendingPayments: s.payments
        .filter((p) => p.retailerId === r.id && p.status === "pending")
        .map((p) => ({ id: p.id, amount: rupees(p.amount), note: p.note })),
      openDispute: hasOpenDispute(r.id),
      phone: maskPhone(r.phone),
      phoneVerified: r.phoneVerified,
      whatsappOptIn: r.whatsappOptIn,
      ownerChanged: r.ownerChanged ?? false,
      notes: r.notes ?? "",
    };
  },
});
