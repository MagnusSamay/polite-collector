import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { applyPayment } from "../lib/claims";
import { tx, type Queryable } from "../lib/db";
import { rupees } from "../lib/money";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { outstanding, requireRetailer } from "../lib/store";

const inputSchema = z.object({
  retailer: z.string().min(1),
  amount: z.number().int().positive(),
  method: z.enum(["cash", "upi", "bank", "cheque"]),
  reference: z.string().max(64).optional().describe("UPI ref / cheque no., if any"),
  invoiceIds: z.array(z.string()).max(20).optional().describe("Bills this pays, if the retailer said; otherwise oldest first"),
});
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const r = await requireRetailer(i.retailer, t);
  const due = outstanding(r);
  if (i.amount > due) return { refused: `${rupees(i.amount)} is more than ${r.shop}'s dues of ${rupees(due)}.` };
  return {
    retailerId: r.id,
    fingerprint: fingerprint({ tool: "record_payment", retailerId: r.id, amount: i.amount, method: i.method, reference: i.reference ?? null, invoiceIds: i.invoiceIds ?? [], due }),
    payload: { amount: i.amount, method: i.method },
    prompt: `Record ${rupees(i.amount)} RECEIVED (${i.method}${i.reference ? `, ref ${i.reference}` : ""}) from ${r.shop}? Dues ${rupees(due)} → ${rupees(due - i.amount)}.`,
  };
}

export default defineTool({
  description:
    "Record a payment Gurpreet has CONFIRMED himself (seen in the bank or cash in hand). Owner only, needs his Approve tap. Never use this for a retailer's claim or a screenshot alone: those are claims (note_pending_payment / confirm_claim).",
  inputSchema,
  approval: ownerApproval({ tool: "record_payment", schema: inputSchema, plan, fallbackPrompt: (i) => `Record ${rupees(i.amount)} from ${i.retailer}?` }),
  async execute(input, ctx) {
    requireRole(ctx, "record_payment");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      const out = await applyPayment(t, { retailerId: p.retailerId!, amount: input.amount, method: input.method, reference: input.reference ?? null, invoiceIds: input.invoiceIds }, approver);
      return { ok: true, ...out };
    });
  },
});
