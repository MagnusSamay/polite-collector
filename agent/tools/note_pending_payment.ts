import { defineTool } from "eve/tools";
import { z } from "zod";

import { createClaim } from "../lib/claims";
import { tx } from "../lib/db";
import { rupees } from "../lib/money";
import { requireRole } from "../lib/roles";
import { requireRetailer } from "../lib/store";

export default defineTool({
  description:
    "Note a payment a retailer CLAIMS to have made (e.g. 'bhej diya 25000' or a UPI screenshot) as a PENDING claim. Does not change dues. Gurpreet later confirms it with confirm_claim after checking the bank, or rejects it.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    amount: z.number().int().positive().optional(),
    reference: z.string().max(64).optional().describe("UPI ref, cheque no. or bill no. the retailer quoted"),
    note: z.string().max(300).optional(),
  }),
  async execute({ retailer, amount, reference, note }, ctx) {
    const actor = requireRole(ctx, "note_pending_payment");
    return tx(async (t) => {
      const r = await requireRetailer(retailer, t);
      const c = await createClaim(
        t,
        { retailerId: r.id, amount: amount ?? null, reference: reference ?? null, source: actor.role === "salesman" ? "salesman" : "owner", rawText: note ?? "" },
        actor,
      );
      return {
        ok: true,
        claimId: c.id,
        shop: r.shop,
        amount: amount ? rupees(amount) : "not stated",
        status: c.status,
        duplicateOf: c.duplicateOf,
        issues: c.issues,
        note: "Recorded as an unverified claim. Dues unchanged until Gurpreet confirms it.",
      };
    });
  },
});
