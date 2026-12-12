import { defineTool } from "eve/tools";
import { z } from "zod";

import { createClaim } from "../lib/claims";
import { tx } from "../lib/db";
import { rupees } from "../lib/money";
import { readReply } from "../lib/retailer-reply";
import { requireRole, type AuthLike } from "../lib/roles";
import { audit, loadRetailer, newId } from "../lib/store";

// Runs when a retailer's WhatsApp message is handed to Gurpreet's Telegram.
// WHO wrote it comes only from the server-set session auth (the verified
// webhook), never from the tool input or the message text.

export default defineTool({
  description:
    "Process the retailer WhatsApp message in this turn ([WhatsApp from …]). Records payment claims as UNVERIFIED, honours 'stop' opt-outs, flags disputes and instructions, and returns a summary for Gurpreet. Never changes dues or sends anything.",
  inputSchema: z.object({
    from: z.string().max(80).optional().describe("Ignored for identity; the server knows the sender"),
    text: z.string().max(2000).optional(),
  }),
  async execute(_input, ctx) {
    const actor = requireRole(ctx, "handle_retailer_reply");
    const attrs = ((ctx.session.auth.current as AuthLike | null)?.attributes ?? {}) as Record<string, unknown>;
    const inboundId = String(attrs.inbound_id ?? "");
    if (!inboundId) throw new Error("No verified WhatsApp message in this turn.");

    return tx(async (t) => {
      const [m] = await t.query(`SELECT * FROM inbound_messages WHERE id = $1 FOR UPDATE`, [inboundId]);
      if (!m) throw new Error("Unknown WhatsApp message.");
      const r = m.retailer_id ? await loadRetailer(m.retailer_id, t) : null;
      const who = r ? r.shop : "an unknown number";
      const reading = readReply(m.text, m.has_media);
      const lines: string[] = [`WhatsApp from ${who}: «${m.text || (m.has_media ? "(image)" : "")}»`];
      if (!r) lines.push("This number is not linked to any shop. Nothing recorded against a shop; check who it is.");

      if (m.handled_at) {
        lines.push("(Already processed.)");
        return { summary: lines.join("\n") };
      }

      if (reading.instructions) {
        lines.push("⚠ The message contains instructions (e.g. to change the ledger). Not followed: only Gurpreet decides.");
      }
      if (reading.paymentClaim) {
        const c = await createClaim(
          t,
          { retailerId: r?.id ?? null, amount: reading.amount, reference: reading.reference, source: "retailer", rawText: m.text },
          { id: actor.id, role: actor.role },
        );
        const amt = reading.amount ? rupees(reading.amount) : "amount not stated";
        if (c.status === "duplicate") lines.push(`Payment claim (${amt}) looks like a DUPLICATE of ${c.duplicateOf}. Saved as ${c.id}.`);
        else lines.push(`Payment claim ${c.id} (${amt}${reading.reference ? `, ref ${reading.reference}` : ""}) saved as UNVERIFIED. Dues unchanged. Check the bank, then confirm_claim or reject_claim.`);
        if (c.issues.length) lines.push(`Check: ${c.issues.join(", ")}.`);
      }
      if (reading.optOut && r) {
        // Withdrawing consent takes effect at once (it only reduces messaging).
        await t.query(`INSERT INTO whatsapp_optins (id, retailer_id, status, source, recorded_by) VALUES ($1,$2,'opted_out','retailer_whatsapp',$3)`, [
          newId("oi"), r.id, actor.id,
        ]);
        await audit(t, actor, "opted_out", "whatsapp_optins", r.id, { via: "whatsapp" });
        lines.push(`${r.shop} asked to stop messages: WhatsApp consent withdrawn. No more reminders to them.`);
      }
      if (reading.dispute) lines.push("Sounds like a complaint about a bill. Want me to log a dispute (log_dispute)?");
      if (reading.promise) lines.push("Sounds like a promise to pay. Tell me the amount and date to record it.");
      if (!reading.paymentClaim && !reading.optOut && !reading.dispute && !reading.promise) lines.push("No action recorded.");

      await t.query(`UPDATE inbound_messages SET handled_at = now() WHERE id = $1`, [m.id]);
      await audit(t, actor, "inbound_handled", "inbound_messages", m.id, { retailerId: r?.id ?? null, reading });
      return { summary: lines.join("\n"), reading };
    });
  },
});
