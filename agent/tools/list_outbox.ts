import { defineTool } from "eve/tools";
import { z } from "zod";

import { db } from "../lib/store";

export default defineTool({
  description: "Show recent outbox entries (messages sent or previewed to retailers) and their delivery status.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
  async execute({ limit }) {
    const shops = new Map(db().retailers.map((r) => [r.id, r.shop]));
    return {
      outbox: db()
        .outbox.slice(-(limit ?? 10))
        .reverse()
        .map((o) => ({
          id: o.id,
          shop: shops.get(o.retailerId) ?? o.retailerId,
          mode: o.mode,
          template: o.template ?? "free text",
          status: o.status,
          error: o.errorText,
          text: o.preview,
          at: o.createdAt,
        })),
    };
  },
});
