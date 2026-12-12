import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { applyPayment } from "../lib/claims";
import { q, tx, type Queryable } from "../lib/db";
import { rupees } from "../lib/money";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit, loadRetailer, outstanding } from "../lib/store";

const inputSchema = z.object({
  claimId: z.string().min(1),
  amountReceived: z.number().int().positive().describe("What Gurpreet actually saw arrive; may be less than claimed"),
  method: z.enum(["cash", "upi", "bank", "cheque"]),
  reference: z.string().max(64).optional(),
  invoiceIds: z.array(z.string()).max(20).optional(),
});
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const run = t ? t.query.bind(t) : q;
  const [c] = await run(`SELECT * FROM payment_claims WHERE id = $1 ${t ? "FOR UPDATE" : ""}`, [i.claimId]);
  if (!c) return { refused: `No claim ${i.claimId}.` };
  if (c.status !== "pending") return { refused: `Claim ${i.claimId} is ${c.status}, not pending.` };
  if (!c.retailer_id) return { refused: "This claim came from an unknown number. Link the number to a shop first (approve_change)." };
  if (c.amount && i.amountReceived > Number(c.amount)) return { refused: `Received ${rupees(i.amountReceived)} is more than the ${rupees(Number(c.amount))} claimed. Record the extra with record_payment.` };
  const r = await loadRetailer(c.retailer_id, t);
  const due = outstanding(r!);
  if (i.amountReceived > due) return { refused: `${rupees(i.amountReceived)} is more than ${r!.shop}'s dues of ${rupees(due)}.` };
  const partial = c.amount && i.amountReceived < Number(c.amount) ? ` (claimed ${rupees(Number(c.amount))}: PARTIAL)` : "";
  return {
    retailerId: c.retailer_id,
    fingerprint: fingerprint({ tool: "confirm_claim", claimId: c.id, amount: i.amountReceived, method: i.method, reference: i.reference ?? c.reference ?? null, invoiceIds: i.invoiceIds ?? [], due }),
    payload: { claimId: c.id, amount: i.amountReceived },
    prompt: `Confirm you RECEIVED ${rupees(i.amountReceived)}${partial} from ${r!.shop} (${i.method})? Dues ${rupees(due)} → ${rupees(due - i.amountReceived)}.`,
  };
}

export default defineTool({
  description:
    "Confirm a pending payment claim after Gurpreet checked the bank/cash. Supports partial amounts. Owner only, needs his Approve tap. This is the ONLY way a claim changes dues.",
  inputSchema,
  approval: ownerApproval({ tool: "confirm_claim", schema: inputSchema, plan, fallbackPrompt: (i) => `Confirm claim ${i.claimId}: ${rupees(i.amountReceived)} received?` }),
  async execute(input, ctx) {
    requireRole(ctx, "confirm_claim");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      const [c] = await t.query(`SELECT * FROM payment_claims WHERE id = $1`, [input.claimId]);
      const out = await applyPayment(
        t,
        { retailerId: p.retailerId!, amount: input.amountReceived, method: input.method, reference: input.reference ?? c.reference ?? null, invoiceIds: input.invoiceIds, claimId: c.id },
        approver,
      );
      const status = c.amount && input.amountReceived < Number(c.amount) ? "partially_confirmed" : "confirmed";
      await t.query(`UPDATE payment_claims SET status = $2, confirmed_amount = $3, resolved_by = $4, resolved_at = now() WHERE id = $1`, [
        c.id, status, input.amountReceived, approver.id,
      ]);
      await audit(t, approver, `claim_${status}`, "payment_claims", c.id, { amount: input.amountReceived });
      return { ok: true, claim: c.id, status, ...out };
    });
  },
});
