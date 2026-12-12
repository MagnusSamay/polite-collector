import { defaultTelegramAuth, telegramChannel } from "eve/channels/telegram";

import { q } from "../lib/db";
import { roleForTelegramChat } from "../lib/roles";

// Gurpreet's control room. Only chats listed in ALLOWED_TELEGRAM_CHAT_IDS
// reach the agent; anyone else who finds the bot gets no reply at all.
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
    const fresh = await q(
      `INSERT INTO webhook_events (source, event_id) VALUES ('telegram', $1) ON CONFLICT DO NOTHING RETURNING event_id`,
      [`${chatId}:${message.messageId}`],
    );
    if (fresh.length === 0) return null;
    await ctx.telegram.startTyping();
    return { auth: { ...auth, attributes: { ...auth.attributes, role } } };
  },
});
