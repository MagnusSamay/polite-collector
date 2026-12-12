import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval } from "../lib/approvals";
import { q, tx, type Queryable } from "../lib/db";
import { deliver, enqueue, prepare, templateKind } from "../lib/outbox";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit } from "../lib/store";

const inputSchema = z.object({
  outboxId: z.string().min(1),
  checkedNotReceived: z.boolean().optional().describe("For 'unknown' rows: Gurpreet confirmed the shop did NOT get it"),
});
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const run = t ? t.query.bind(t) : q;
  const [o] = await run(`SELECT o.*, r.shop FROM outbox o JOIN retailers r ON r.id = o.retailer_id WHERE o.id = $1`, [i.outboxId]);
  if (!o) return { refused: `No outbox entry ${i.outboxId}.` };
  if (o.status !== "failed" && o.status !== "unknown") return { refused: `Outbox ${o.id} is ${o.status}; only failed or unknown messages can be retried.` };
  if (o.status === "unknown" && !i.checkedNotReceived) {
    return { refused: `It may already have reached ${o.shop}. Check with the shop first, then retry with checkedNotReceived.` };
  }
  if (o.kind === "text") return { refused: "Free-text messages are not retried; draft a new one." };
  const p = await prepare(o.retailer_id, templateKind(o.template), undefined, t);
  if ("refused" in p) return p;
  if (p.fingerprint !== o.fingerprint) return { refused: "The ledger changed since this message was approved. Send a fresh reminder instead." };
  return {
    retailerId: o.retailer_id,
    fingerprint: p.fingerprint,
    payload: { outboxId: o.id },
    prompt: `Retry this WhatsApp to ${o.shop}? (last error: ${o.error_text ?? o.status})\n\n${o.preview}`,
  };
}

export default defineTool({
  description: "Retry a failed WhatsApp message, or an 'unknown' one after Gurpreet checked the shop did not get it. Owner only, needs his Approve tap; re-checks the ledger first.",
  inputSchema,
  approval: ownerApproval({ tool: "retry_outbox", schema: inputSchema, plan, fallbackPrompt: (i) => `Retry outbox ${i.outboxId}?` }),
  async execute(input, ctx) {
    requireRole(ctx, "retry_outbox");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    const entry = await tx(async (t) => {
      const [o] = await t.query(`SELECT * FROM outbox WHERE id = $1 FOR UPDATE`, [input.outboxId]);
      const pl = await plan(input, t);
      if ("refused" in pl) throw new Error(pl.refused);
      const approvalId = await consumeApproval(t, ctx, pl.fingerprint);
      await t.query(`UPDATE outbox SET status = 'cancelled', updated_at = now(), error_text = coalesce(error_text,'') || ' (replaced by retry)' WHERE id = $1`, [o.id]);
      await audit(t, approver, "outbox_retry", "outbox", o.id);
      const p = await prepare(o.retailer_id, templateKind(o.template), undefined, t);
      if ("refused" in p) throw new Error(p.refused);
      return enqueue(t, p, approvalId, approver);
    });
    const result = await deliver(entry.id);
    return { sent: result.delivered, outboxId: result.entry.id, status: result.entry.status, message: result.message };
  },
});
