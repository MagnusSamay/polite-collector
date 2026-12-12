import { defineTool } from "eve/tools";
import { z } from "zod";

import { consumeApproval, fingerprint } from "../lib/approvals";
import { tx, type Queryable } from "../lib/db";
import { ownerApproval, type Plan } from "../lib/owner-approval";
import { requireRole } from "../lib/roles";
import { audit, requireRetailer } from "../lib/store";

const tiers = ["loyal_slow", "standard", "at_risk", "family", "hold"] as const;
const inputSchema = z.object({ retailer: z.string().min(1), tier: z.enum(tiers), reason: z.string().min(3).max(300) });
type Input = z.output<typeof inputSchema>;

async function plan(i: Input, t: Queryable | null): Promise<Plan> {
  const r = await requireRetailer(i.retailer, t);
  if (r.tier === i.tier) return { refused: `${r.shop} is already "${i.tier}".` };
  return {
    retailerId: r.id,
    fingerprint: fingerprint({ tool: "change_tier", retailerId: r.id, from: r.tier, to: i.tier, reason: i.reason }),
    payload: { from: r.tier, to: i.tier },
    prompt: `Change ${r.shop} from "${r.tier}" to "${i.tier}"? (${i.reason})`,
  };
}

export default defineTool({
  description: "Change a retailer's relationship tier (decides which reminder, if any, they get). Owner only, needs his Approve tap.",
  inputSchema,
  approval: ownerApproval({ tool: "change_tier", schema: inputSchema, plan, fallbackPrompt: (i) => `Change ${i.retailer} to "${i.tier}"?` }),
  async execute(input, ctx) {
    requireRole(ctx, "change_tier");
    const approver = { id: (ctx.approval?.responder as { principalId?: string } | undefined)?.principalId ?? "unknown", role: "owner" };
    return tx(async (t) => {
      const p = await plan(input, t);
      if ("refused" in p) throw new Error(p.refused);
      await consumeApproval(t, ctx, p.fingerprint);
      await t.query(
        `UPDATE retailers SET tier = $2, notes = trim(notes || E'\n' || $3), updated_at = now() WHERE id = $1`,
        [p.retailerId, input.tier, `[tier ${p.payload.from} → ${input.tier}] ${input.reason}`],
      );
      await audit(t, approver, "tier_changed", "retailers", p.retailerId, { ...p.payload, reason: input.reason });
      return { ok: true, ...p.payload };
    });
  },
});
