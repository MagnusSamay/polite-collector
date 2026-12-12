import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { isUniqueViolation, q, tx, type Queryable } from "../lib/db";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { maskPhone } from "../lib/phone";
import { requireRole } from "../lib/roles";
import { audit, newId } from "../lib/store";

const inputSchema = z.object({ changeId: z.string().min(1), decision: z.enum(["approve", "reject"]) });
type Input = z.output<typeof inputSchema>;

function describe(c: any): string {
  const v = typeof c.value === "string" ? JSON.parse(c.value) : c.value;
  if (c.kind === "phone") return `set phone to ${maskPhone(v.phone)} (verified)`;
  if (c.kind === "optIn") return "record WhatsApp consent";
  return "record WhatsApp opt-out (no more messages)";
}

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const run = t ? t.query.bind(t) : q;
  const [c] = await run(`SELECT p.*, r.shop FROM pending_changes p JOIN retailers r ON r.id = p.retailer_id WHERE p.id = $1`, [i.changeId]);
  if (!c) return { refused: `No pending change ${i.changeId}.` };
  if (c.status !== "pending") return { refused: `Change ${i.changeId} is already ${c.status}.` };
  return {
    retailerId: c.retailer_id,
    fingerprint: fingerprint({ tool: "approve_change", id: c.id, kind: c.kind, value: c.value, decision: i.decision }),
    payload: { kind: c.kind, shop: c.shop },
    prompt: `${i.decision === "approve" ? "Approve" : "Reject"} for ${c.shop}: ${describe(c)} (proposed by ${c.proposed_by})?`,
  };
}

export default defineTool({
  description:
    "Approve or reject a pending change Bittu proposed (new phone number, WhatsApp consent or opt-out). Owner only, needs his Approve tap. Only an approved phone becomes the verified number.",
  inputSchema,
  approval: ownerApproval({ tool: "approve_change", schema: inputSchema, plan, fallbackPrompt: (i) => `${i.decision} change ${i.changeId}?` }),
  async execute(input, ctx) {
    requireRole(ctx, "approve_change");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      const [c] = await t.query(`SELECT * FROM pending_changes WHERE id = $1 FOR UPDATE`, [input.changeId]);
      const v = typeof c.value === "string" ? JSON.parse(c.value) : c.value;
      if (input.decision === "approve") {
        if (c.kind === "phone") {
          await t.query(`UPDATE retailer_identities SET active = false WHERE retailer_id = $1 AND kind = 'phone' AND active`, [c.retailer_id]);
          try {
            await t.query(
              `INSERT INTO retailer_identities (id, retailer_id, kind, value, verified, verified_by, verified_at) VALUES ($1,$2,'phone',$3,true,$4,now())`,
              [newId("idn"), c.retailer_id, v.phone, approver.id],
            );
          } catch (e) {
            if (isUniqueViolation(e)) throw new Error("That number already belongs to another shop.");
            throw e;
          }
          // A new phone means the old WhatsApp routing id may no longer be theirs.
          await t.query(`UPDATE retailer_identities SET active = false WHERE retailer_id = $1 AND kind = 'whatsapp' AND active`, [c.retailer_id]);
        } else {
          await t.query(`INSERT INTO whatsapp_optins (id, retailer_id, status, source, recorded_by) VALUES ($1,$2,$3,'salesman_visit',$4)`, [
            newId("oi"), c.retailer_id, c.kind === "optIn" ? "opted_in" : "opted_out", approver.id,
          ]);
        }
      }
      await t.query(`UPDATE pending_changes SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [
        c.id, input.decision === "approve" ? "approved" : "rejected", approver.id,
      ]);
      await audit(t, approver, `change_${input.decision}d`, "pending_changes", c.id, { kind: c.kind, retailerId: c.retailer_id });
      return { ok: true, change: c.id, kind: c.kind, decision: input.decision };
    });
  },
});
