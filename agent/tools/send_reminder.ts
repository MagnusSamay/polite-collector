import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval } from "../lib/approvals";
import { tx } from "../lib/db";
import { rupees } from "../lib/money";
import { deliver, enqueue, prepare } from "../lib/outbox";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { kindSchema } from "../lib/schemas";
import { requireRetailer } from "../lib/store";
import type { Queryable } from "../lib/db";

const inputSchema = z.object({
  retailer: z.string().min(1),
  kind: kindSchema.default("reminder"),
  draft: z.string().max(600).optional(),
});
type Input = z.output<typeof inputSchema>;

async function plan(input: Input, t: Queryable | null): Promise<Plan & { prepared?: unknown }> {
  const r = await requireRetailer(input.retailer, t);
  const p = await prepare(r.id, input.kind, input.draft, t);
  if ("refused" in p) return p;
  const amount = p.message.amount !== undefined ? `\nAmount: ${rupees(p.message.amount)}` : "";
  return {
    retailerId: r.id,
    fingerprint: p.fingerprint,
    payload: { template: p.message.template ?? "text", amount: p.message.amount ?? null, preview: p.message.preview },
    prompt: `Send this WhatsApp to ${r.shop}?${amount}\n\n${p.message.preview}`,
  };
}

export default defineTool({
  description:
    "Send a WhatsApp message to a retailer. Picks the approved template from the retailer's tier and fills amounts from the ledger. Owner only; always needs Gurpreet's Approve tap. Refused for family/hold tiers, disputes, unverified claims or numbers, and retailers without opt-in.",
  inputSchema,
  approval: ownerApproval({
    tool: "send_reminder",
    schema: inputSchema,
    plan,
    fallbackPrompt: (i) => `Send WhatsApp to ${i.retailer}?`,
  }),
  async execute(input, ctx) {
    requireRole(ctx, "send_reminder");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    // Re-check at send time inside one transaction: the ledger may have
    // changed while the card waited. Approval use + outbox row commit together.
    const entry = await tx(async (t) => {
      const r = await requireRetailer(input.retailer, t);
      await t.query(`SELECT id FROM retailers WHERE id = $1 FOR UPDATE`, [r.id]);
      const p = await prepare(r.id, input.kind, input.draft, t);
      if ("refused" in p) throw new Error(p.refused);
      const approvalId = await consumeApproval(t, ctx, p.fingerprint);
      return enqueue(t, p, approvalId, approver);
    });
    const result = await deliver(entry.id);
    return {
      sent: result.delivered,
      outboxId: result.entry.id,
      status: result.entry.status,
      text: result.entry.preview,
      message: result.message,
    };
  },
});
