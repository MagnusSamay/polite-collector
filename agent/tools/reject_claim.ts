import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { q, tx, type Queryable } from "../lib/db";
import { rupees } from "../lib/money";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit } from "../lib/store";

const inputSchema = z.object({ claimId: z.string().min(1), reason: z.string().min(3).max(300) });
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const run = t ? t.query.bind(t) : q;
  const [c] = await run(`SELECT * FROM payment_claims WHERE id = $1`, [i.claimId]);
  if (!c) return { refused: `No claim ${i.claimId}.` };
  if (c.status !== "pending" && c.status !== "duplicate") return { refused: `Claim ${i.claimId} is already ${c.status}.` };
  return {
    retailerId: c.retailer_id,
    fingerprint: fingerprint({ tool: "reject_claim", claimId: c.id, status: c.status, reason: i.reason }),
    payload: { claimId: c.id },
    prompt: `Reject claim ${c.id} (${c.amount ? rupees(Number(c.amount)) : "no amount"})? Reason: ${i.reason}. Dues stay unchanged.`,
  };
}

export default defineTool({
  description: "Reject a payment claim that did not arrive or is a duplicate. Owner only, needs his Approve tap. Dues are unchanged.",
  inputSchema,
  approval: ownerApproval({ tool: "reject_claim", schema: inputSchema, plan, fallbackPrompt: (i) => `Reject claim ${i.claimId}?` }),
  async execute(input, ctx) {
    requireRole(ctx, "reject_claim");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      await t.query(`UPDATE payment_claims SET status = 'rejected', resolved_by = $2, resolved_at = now() WHERE id = $1`, [input.claimId, approver.id]);
      await audit(t, approver, "claim_rejected", "payment_claims", input.claimId, { reason: input.reason });
      return { ok: true, claim: input.claimId, status: "rejected" };
    });
  },
});
