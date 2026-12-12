import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { q, tx, type Queryable } from "../lib/db";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit } from "../lib/store";

const inputSchema = z.object({ disputeId: z.string().min(1), resolution: z.string().min(3).max(300) });
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const run = t ? t.query.bind(t) : q;
  const [d] = await run(`SELECT d.*, r.shop FROM disputes d JOIN retailers r ON r.id = d.retailer_id WHERE d.id = $1`, [i.disputeId]);
  if (!d) return { refused: `No dispute ${i.disputeId}.` };
  if (d.status !== "open") return { refused: `Dispute ${i.disputeId} is already resolved.` };
  return {
    retailerId: d.retailer_id,
    fingerprint: fingerprint({ tool: "resolve_dispute", id: d.id, resolution: i.resolution }),
    payload: { disputeId: d.id },
    prompt: `Mark ${d.shop}'s dispute (${d.invoice_id ?? "all bills"}: ${d.reason}) resolved? ${i.resolution}`,
  };
}

export default defineTool({
  description: "Mark a dispute resolved so its bill counts in reminders again. Owner only, needs his Approve tap. Does not change tiers (use change_tier to lift a hold).",
  inputSchema,
  approval: ownerApproval({ tool: "resolve_dispute", schema: inputSchema, plan, fallbackPrompt: (i) => `Resolve dispute ${i.disputeId}?` }),
  async execute(input, ctx) {
    requireRole(ctx, "resolve_dispute");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      await t.query(`UPDATE disputes SET status = 'resolved', resolved_at = now() WHERE id = $1`, [input.disputeId]);
      await audit(t, approver, "dispute_resolved", "disputes", input.disputeId, { resolution: input.resolution });
      return { ok: true, disputeId: input.disputeId, status: "resolved" };
    });
  },
});
