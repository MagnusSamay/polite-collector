import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { tx, type Queryable } from "../lib/db";
import { rupees } from "../lib/money";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit, requireRetailer } from "../lib/store";

const inputSchema = z.object({
  retailer: z.string().min(1),
  limit: z.number().int().min(0).nullable().describe("Credit limit in rupees; null removes the limit"),
  reason: z.string().min(3).max(300),
});
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const r = await requireRetailer(i.retailer, t);
  const show = (v: number | null) => (v === null ? "no limit" : rupees(v));
  return {
    retailerId: r.id,
    fingerprint: fingerprint({ tool: "set_credit_limit", retailerId: r.id, from: r.creditLimit, to: i.limit, reason: i.reason }),
    payload: { from: r.creditLimit, to: i.limit },
    prompt: `Set ${r.shop}'s credit limit from ${show(r.creditLimit)} to ${show(i.limit)}? (${i.reason})`,
  };
}

export default defineTool({
  description: "Set or remove a retailer's credit limit. Owner only, needs his Approve tap.",
  inputSchema,
  approval: ownerApproval({ tool: "set_credit_limit", schema: inputSchema, plan, fallbackPrompt: (i) => `Change ${i.retailer}'s credit limit?` }),
  async execute(input, ctx) {
    requireRole(ctx, "set_credit_limit");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      await t.query(`UPDATE retailers SET credit_limit = $2, updated_at = now() WHERE id = $1`, [p.retailerId, input.limit]);
      await audit(t, approver, "credit_limit_changed", "retailers", p.retailerId, { ...p.payload, reason: input.reason });
      return { ok: true, ...p.payload };
    });
  },
});
