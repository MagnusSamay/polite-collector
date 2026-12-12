import { defineTool } from "eve/tools";
import { z } from "zod";

import { q } from "../lib/db";
import { rupees } from "../lib/money";
import { requireRole } from "../lib/roles";

export default defineTool({
  description: "Show recent outbox entries (messages sent or previewed to retailers) and their delivery status.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
  async execute({ limit }, ctx) {
    requireRole(ctx, "list_outbox");
    const rows = await q(
      `SELECT o.*, r.shop FROM outbox o JOIN retailers r ON r.id = o.retailer_id ORDER BY o.created_at DESC LIMIT $1`,
      [limit ?? 10],
    );
    return {
      outbox: rows.map((o) => ({
        id: o.id,
        shop: o.shop,
        mode: o.mode,
        template: o.template ?? "free text",
        amount: o.amount ? rupees(Number(o.amount)) : null,
        status: o.status,
        attempts: o.attempts,
        error: o.error_text ?? undefined,
        text: o.preview,
        at: o.created_at instanceof Date ? o.created_at.toISOString() : o.created_at,
      })),
    };
  },
});
