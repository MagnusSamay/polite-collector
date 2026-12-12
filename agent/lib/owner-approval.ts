import type { ApprovalConfiguration } from "eve/tools/approval";
import type { z } from "zod";

import { callerMayRequest, ownerResponder, promptFor, recordApproval } from "./approvals";
import type { Queryable } from "./db";

export type Plan =
  | { refused: string }
  | { retailerId: string | null; fingerprint: string; prompt: string; payload: Record<string, unknown> };

/**
 * Approval config for an owner-only, money- or message-changing tool:
 * 1. request: role check (deny without a card), then `plan` computes the
 *    exact action from the ledger; refusals are denied without bothering
 *    Gurpreet; otherwise the plan's fingerprint is stored and a card shown.
 * 2. response: only Gurpreet's own tap counts.
 * The tool's execute must recompute the plan and call consumeApproval().
 */
export function ownerApproval<S extends z.ZodTypeAny>(opts: {
  tool: string;
  schema: S;
  plan: (input: z.output<S>, t: Queryable | null) => Promise<Plan>;
  fallbackPrompt: (input: z.output<S>) => string;
}): ApprovalConfiguration<z.input<S>> {
  return {
    request: async (ctx) => {
      const denied = callerMayRequest(ctx, opts.tool);
      if (denied) return { type: "denied", reason: denied };
      const parsed = opts.schema.safeParse(ctx.toolInput ?? {});
      if (!parsed.success) return { type: "denied", reason: "Invalid input." };
      let plan: Plan;
      try {
        plan = await opts.plan(parsed.data, null);
      } catch (e) {
        return { type: "denied", reason: (e as Error).message };
      }
      if ("refused" in plan) return { type: "denied", reason: plan.refused };
      await recordApproval(ctx as never, plan);
      return "user-approval";
    },
    prompt: ({ callId, input }) => promptFor(callId, opts.fallbackPrompt(opts.schema.parse(input))),
    response: ownerResponder as never,
  };
}
