import { defineSchedule } from "eve/schedules";

import telegram from "../channels/telegram";
import { env } from "../lib/env";
import { gurpreetAuth } from "../lib/roles";

// Monday 09:00 India time: the week's focus list on Gurpreet's Telegram.
export default defineSchedule({
  cron: "0 9 * * 1",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil }) {
    const chatId = env.gurpreetChatId();
    if (!chatId) {
      console.warn("[monday-focus] GURPREET_TELEGRAM_CHAT_ID is not set; nothing sent.");
      return;
    }
    waitUntil(
      to(telegram, { chatId }).send(
        "Monday focus: is hafte kis pe focus karun? Give me the focus list and ask which reminders to send.",
        // Runs as Gurpreet so he can approve sends from this conversation.
        { auth: gurpreetAuth(chatId), idempotencyKey: `monday-focus:${new Date().toISOString().slice(0, 10)}` },
      ),
    );
  },
});
