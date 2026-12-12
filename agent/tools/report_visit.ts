import { defineTool } from "eve/tools";
import { z } from "zod";

import { createClaim } from "../lib/claims";
import { tx } from "../lib/db";
import { rupees } from "../lib/money";
import { maskPhone, toE164 } from "../lib/phone";
import { requireRole } from "../lib/roles";
import { audit, newId, requireRetailer, today } from "../lib/store";

// Bittu's visit report. Notes and promises are saved at once. Anything that
// changes who we message (phone, WhatsApp consent) or money (a cash/UPI claim)
// only becomes a PENDING item for Gurpreet to approve.

export default defineTool({
  description:
    "Bittu's report after visiting a shop: met or not, notes, an optional promise (amount + date), a phone number he confirmed, WhatsApp consent, or money the shop says it paid. Phone, consent and payments become pending items for Gurpreet.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    met: z.boolean(),
    notes: z.string().min(1).max(1000),
    promise: z.object({ amount: z.number().int().positive(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional(),
    phone: z.string().max(20).optional().describe("Number Bittu confirmed with the shop owner"),
    whatsappConsent: z.enum(["yes", "no"]).optional().describe("Did the owner agree to WhatsApp updates?"),
    claimedPayment: z.object({ amount: z.number().int().positive(), reference: z.string().max(64).optional() }).optional(),
  }),
  async execute(input, ctx) {
    const actor = requireRole(ctx, "report_visit");
    return tx(async (t) => {
      const r = await requireRetailer(input.retailer, t);
      const visitId = newId("vs");
      await t.query(`INSERT INTO visits (id, retailer_id, met, notes, by) VALUES ($1,$2,$3,$4,$5)`, [visitId, r.id, input.met, input.notes, actor.id]);
      const done: string[] = [`Visit to ${r.shop} saved.`];
      const pending: string[] = [];

      if (input.promise) {
        if (input.promise.dueDate < today()) throw new Error("The promise date is in the past.");
        await t.query(
          `INSERT INTO promises (id, retailer_id, amount, due_date, source, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
          [newId("pr"), r.id, input.promise.amount, input.promise.dueDate, actor.role === "salesman" ? "bittu" : "gurpreet", actor.id],
        );
        done.push(`Promise ${rupees(input.promise.amount)} by ${input.promise.dueDate} recorded.`);
      }
      if (input.phone) {
        const e164 = toE164(input.phone);
        if (!e164) throw new Error(`"${input.phone}" is not a valid phone number.`);
        await t.query(`INSERT INTO pending_changes (id, retailer_id, kind, value, proposed_by) VALUES ($1,$2,'phone',$3,$4)`, [
          newId("chg"), r.id, JSON.stringify({ phone: e164, confirmedInPerson: input.met }), actor.id,
        ]);
        pending.push(`New number ${maskPhone(e164)} waits for Gurpreet's approval.`);
      }
      if (input.whatsappConsent) {
        const kind = input.whatsappConsent === "yes" ? "optIn" : "optOut";
        await t.query(`INSERT INTO pending_changes (id, retailer_id, kind, value, proposed_by) VALUES ($1,$2,$3,$4,$5)`, [
          newId("chg"), r.id, kind, JSON.stringify({ askedInPerson: input.met }), actor.id,
        ]);
        pending.push(`WhatsApp ${input.whatsappConsent === "yes" ? "consent" : "opt-out"} waits for Gurpreet's approval.`);
      }
      if (input.claimedPayment) {
        const c = await createClaim(
          t,
          { retailerId: r.id, amount: input.claimedPayment.amount, reference: input.claimedPayment.reference ?? null, source: "salesman", rawText: input.notes },
          actor,
        );
        pending.push(`Payment claim ${rupees(input.claimedPayment.amount)} (${c.status}) waits for Gurpreet to check the bank.`);
      }
      await audit(t, actor, "visit_reported", "visits", visitId, { retailerId: r.id, met: input.met, pending: pending.length });
      return { ok: true, visitId, shop: r.shop, done, pendingForGurpreet: pending };
    });
  },
});
