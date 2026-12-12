import { defineTool } from "eve/tools";
import { z } from "zod";

import { env } from "../lib/env";
import { rupees } from "../lib/money";
import { prepare } from "../lib/outbox";
import { requireRole } from "../lib/roles";
import { kindSchema } from "../lib/schemas";
import { requireRetailer } from "../lib/store";

export default defineTool({
  description:
    "Draft a WhatsApp message to a retailer WITHOUT sending it. Shows the exact text (amounts filled from the ledger) or the reason it is not allowed. Use before send_reminder.",
  inputSchema: z.object({
    retailer: z.string().min(1),
    kind: kindSchema.default("reminder"),
    draft: z
      .string()
      .max(600)
      .optional()
      .describe("Only for kind=text. Use slots {{name}} {{shop}} {{due}} {{invoices}} {{sender}}; never type numbers."),
  }),
  async execute({ retailer, kind, draft }, ctx) {
    requireRole(ctx, "preview_reminder");
    const r = await requireRetailer(retailer);
    const p = await prepare(r.id, kind, draft);
    if ("refused" in p) return { allowed: false, shop: r.shop, reason: p.refused };
    return {
      allowed: true,
      shop: r.shop,
      mode: env.whatsappMode(),
      template: p.message.template ?? null,
      amount: p.message.amount !== undefined ? rupees(p.message.amount) : null,
      text: p.message.preview,
    };
  },
});
