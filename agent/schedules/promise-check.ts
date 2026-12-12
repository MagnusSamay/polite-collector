import { defineSchedule } from "eve/schedules";

import telegram from "../channels/telegram";
import { env } from "../lib/env";
import { sweepPromises } from "../lib/insights";
import { gurpreetAuth } from "../lib/roles";
import { save } from "../lib/store";

// Every evening 18:30 India time: alert Gurpreet about broken promises.
// Silent when nothing broke, so he isn't pinged for nothing.
export default defineSchedule({
  cron: "30 18 * * *",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil }) {
    const chatId = env.gurpreetChatId();
    if (!chatId) {
      console.warn("[promise-check] GURPREET_TELEGRAM_CHAT_ID is not set; nothing sent.");
      return;
    }
    const broken = sweepPromises();
    save();
    if (broken.length === 0) return;
    const lines = broken.map((b) => `- ${b.shop}: ${b.amount} promised by ${b.dueDate}, received ${b.paidSince}`);
    waitUntil(
      to(telegram, { chatId }).send(
        `Promise check: these promises were broken.\n${lines.join("\n")}\nSuggest a polite next step for each.`,
        { auth: gurpreetAuth(chatId), idempotencyKey: `promise-check:${broken.map((b) => b.promiseId).join(",")}` },
      ),
    );
  },
});
