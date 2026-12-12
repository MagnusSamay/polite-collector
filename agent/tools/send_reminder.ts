import { defineTool } from "eve/tools";
import { z } from "zod";

import { prepare } from "../lib/outbox";
import { kindSchema } from "../lib/schemas";
import { findRetailer, requireRetailer } from "../lib/store";
import { deliver } from "../lib/whatsapp-transport";

const inputSchema = z.object({
  retailer: z.string().min(1),
  kind: kindSchema.default("reminder"),
  draft: z.string().max(600).optional(),
});

export default defineTool({
  description:
    "Send a WhatsApp message to a retailer. Picks the approved template from the retailer's tier and fills amounts from the ledger. Always needs Gurpreet's Approve tap. Refused for family/hold tiers, unverified numbers and retailers without opt-in.",
  inputSchema,
  approval: {
    // Guard first: a refused message is denied without bothering Gurpreet.
    request: ({ toolInput }) => {
      const input = inputSchema.safeParse(toolInput ?? {});
      if (!input.success) return { type: "denied", reason: "Invalid input." };
      const r = findRetailer(input.data.retailer);
      if (!r) return { type: "denied", reason: `Unknown retailer "${input.data.retailer}".` };
      const p = prepare(r, input.data.kind, input.data.draft);
      if ("refused" in p) return { type: "denied", reason: p.refused };
      return "user-approval";
    },
    prompt: ({ input }) => {
      const r = findRetailer(input.retailer);
      const p = r ? prepare(r, input.kind, input.draft) : null;
      if (!r || !p || "refused" in p) return `Send WhatsApp to ${input.retailer}?`;
      return `Send this WhatsApp to ${r.shop}?\n\n${p.message.preview}`;
    },
  },
  async execute({ retailer, kind, draft }) {
    const r = requireRetailer(retailer);
    // Re-check at send time: the ledger may have changed while waiting for approval.
    const p = prepare(r, kind, draft);
    if ("refused" in p) return { sent: false, reason: p.refused };
    const result = await deliver(p);
    return {
      sent: result.delivered,
      outboxId: result.entry.id,
      status: result.entry.status,
      text: result.entry.preview,
      message: result.message,
    };
  },
});
