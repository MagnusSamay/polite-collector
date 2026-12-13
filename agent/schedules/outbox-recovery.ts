import { defineSchedule } from "eve/schedules";

import telegram from "../channels/telegram";
import { env } from "../lib/env";
import { recoverOutbox } from "../lib/outbox";
import { gurpreetAuth } from "../lib/roles";

// Every 15 minutes (Vercel Hobby minimum): retry WhatsApp sends that definitely did not go out,
// and park sends interrupted mid-flight as "unknown" (never auto-resent).
// Gurpreet hears only about problems.
export default defineSchedule({
  cron: "*/15 * * * *",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil }) {
    if (env.whatsappMode() === "off") return;
    const { stuck, retried, cancelled } = await recoverOutbox();
    const failed = retried.filter((r) => r.entry.status === "failed" || r.entry.status === "unknown");
    const lines = [
      ...stuck.map((e) => `- ${e.id}: interrupted while sending; it MAY have reached the shop. Check before retrying.`),
      ...cancelled.map((e) => `- ${e.id}: not retried (${e.errorText}).`),
      ...failed.map((r) => `- ${r.entry.id}: ${r.message}`),
    ];
    const chatId = env.gurpreetChatId();
    if (lines.length === 0 || !chatId) return;
    waitUntil(
      to(telegram, { chatId }).send(`Outbox check: these WhatsApp messages need you.\n${lines.join("\n")}`, {
        auth: gurpreetAuth(chatId),
        idempotencyKey: `outbox-recovery:${lines.join("|").slice(0, 200)}`,
      }),
    );
  },
});
