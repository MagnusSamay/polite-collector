import { defaultTelegramAuth, telegramChannel } from "eve/channels/telegram";

import { qPublic, resetTenant } from "../lib/db";
import { env } from "../lib/env";
import { roleForTelegramChat } from "../lib/roles";
import { judgeSchema } from "../lib/tenant";

const WELCOME = (cap: number) => `Namaste! You're trying The Polite Collector as Gurpreet, a distributor in Ludhiana.

This chat has its own copy of a fictional six-shop ledger. Nothing you do reaches a real shop: WhatsApp messages are saved as previews only.

Try:
• Is hafte kis pe focus karun?
• Arora ka draft dikhao
• Arora ko reminder bhejo (then tap Approve)
• Send Malhotra a strict notice
• Jain bhej diya 25000

/reset gives you a fresh ledger. Limit: ${cap} messages a day.`;

// Gurpreet's control room. Only chats listed in ALLOWED_TELEGRAM_CHAT_IDS
// reach the real ledger. With JUDGE_MODE=1, any other private chat is a judge
// with its own demo ledger (see lib/tenant.ts); otherwise strangers get no reply.
// Credentials: TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET_TOKEN (portable).
// eve verifies the secret-token header (constant-time) and rejects every
// request when TELEGRAM_WEBHOOK_SECRET_TOKEN is unset.
export default telegramChannel({
  botUsername: process.env.TELEGRAM_BOT_USERNAME || undefined,
  // For local tests only: point the Bot API at a fake server.
  api: process.env.TELEGRAM_API_BASE_URL
    ? { apiBaseUrl: process.env.TELEGRAM_API_BASE_URL, fileBaseUrl: process.env.TELEGRAM_API_BASE_URL }
    : undefined,
  uploadPolicy: { allowedMediaTypes: ["image/*", "application/pdf"], maxBytes: 10 * 1024 * 1024 },
  async onMessage(ctx, message) {
    // Private chats only; groups would let other members talk to the agent.
    if (message.chat.type !== "private" || !message.from || message.from.isBot) return null;
    const chatId = String(message.chat.id);
    if (String(message.from.id) !== chatId) return null;
    const role = roleForTelegramChat(chatId);
    if (role === "none") return null; // stranger: silent
    const auth = defaultTelegramAuth(message);
    if (!auth) return null;
    // Telegram re-delivers an update it thinks failed: run each message once.
    const fresh = await qPublic(
      `INSERT INTO webhook_events (source, event_id) VALUES ('telegram', $1) ON CONFLICT DO NOTHING RETURNING event_id`,
      [`${chatId}:${message.messageId}`],
    );
    if (fresh.length === 0) return null;
    if (role === "judge") {
      const cap = env.judgeDailyCap();
      const [{ n }] = await qPublic<{ n: number }>(
        `SELECT count(*)::int AS n FROM webhook_events
          WHERE source = 'telegram' AND event_id LIKE $1 AND received_at > now() - interval '24 hours'`,
        [`${chatId}:%`],
      );
      if (n > cap) {
        if (n === cap + 1) await ctx.telegram.post(`That's ${cap} messages today, the demo limit. Come back tomorrow, or see the code: github.com/naitik-raj17/polite-collector`);
        return null;
      }
      const cmd = (message.text ?? "").trim().split(/[\s@]/)[0]?.toLowerCase();
      if (cmd === "/start" || cmd === "/help") {
        await ctx.telegram.post(WELCOME(cap));
        return null;
      }
      if (cmd === "/reset") {
        await resetTenant(judgeSchema(chatId));
        await ctx.telegram.post("Fresh ledger ready: six shops, ₹3,79,500 overdue. Try: Is hafte kis pe focus karun?");
        return null;
      }
    }
    await ctx.telegram.startTyping();
    return { auth: { ...auth, attributes: { ...auth.attributes, role } } };
  },
});
