import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { requireRetailer, save } from "../lib/store";

const tiers = ["loyal_slow", "standard", "at_risk", "family", "hold"] as const;

export default defineTool({
  description: "Change a retailer's relationship tier (decides which reminder, if any, they get). Owner only.",
  inputSchema: z.object({ retailer: z.string().min(1), tier: z.enum(tiers), reason: z.string().min(3).max(300) }),
  approval: {
    request: always(),
    prompt: ({ input }) => `Change ${input.retailer} to tier "${input.tier}"? (${input.reason})`,
  },
  async execute({ retailer, tier, reason }) {
    const r = requireRetailer(retailer);
    const from = r.tier;
    r.tier = tier;
    r.notes = `${r.notes ?? ""}\n[tier ${from} → ${tier}] ${reason}`.trim();
    save();
    return { ok: true, shop: r.shop, from, to: tier };
  },
});
