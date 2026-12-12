import { defineTool } from "eve/tools";
import { z } from "zod";

import { q } from "../lib/db";
import { rupees } from "../lib/money";
import { maskPhone } from "../lib/phone";
import { requireRole } from "../lib/roles";

export default defineTool({
  description: "Everything waiting for Gurpreet: unverified payment claims, Bittu's proposed changes (phone, consent), and WhatsApp messages that failed or may not have gone out.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    requireRole(ctx, "list_pending");
    const claims = await q(
      `SELECT c.id, c.amount, c.reference, c.source, c.status, c.duplicate_of, coalesce(r.shop, '(unknown number)') AS shop
         FROM payment_claims c LEFT JOIN retailers r ON r.id = c.retailer_id
        WHERE c.status IN ('pending','duplicate') ORDER BY c.created_at`,
    );
    const changes = await q(
      `SELECT p.id, p.kind, p.value, p.proposed_by, r.shop FROM pending_changes p JOIN retailers r ON r.id = p.retailer_id WHERE p.status = 'pending' ORDER BY p.created_at`,
    );
    const outbox = await q(
      `SELECT o.id, o.status, o.error_text, o.template, r.shop FROM outbox o JOIN retailers r ON r.id = o.retailer_id WHERE o.status IN ('failed','unknown','queued') ORDER BY o.created_at`,
    );
    return {
      claims: claims.map((c) => ({ id: c.id, shop: c.shop, amount: c.amount ? rupees(Number(c.amount)) : "?", reference: c.reference, from: c.source, status: c.status, duplicateOf: c.duplicate_of })),
      changes: changes.map((c) => {
        const v = typeof c.value === "string" ? JSON.parse(c.value) : c.value;
        return { id: c.id, shop: c.shop, kind: c.kind, value: c.kind === "phone" ? maskPhone(v.phone) : undefined, by: c.proposed_by };
      }),
      outbox: outbox.map((o) => ({ id: o.id, shop: o.shop, template: o.template, status: o.status, error: o.error_text })),
    };
  },
});
