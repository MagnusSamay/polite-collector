// Prints the chat id of the latest messages your bot received, so you can
// fill GURPREET_TELEGRAM_CHAT_ID and ALLOWED_TELEGRAM_CHAT_IDS.
//
// ORDER MATTERS: run this BEFORE telegram-set-webhook. Telegram delivers
// updates either by webhook or by getUpdates, never both: while a webhook is
// set, getUpdates fails with 409 Conflict. If you already set one, run
// `npm run telegram:whoami -- --drop-webhook` (removes it; set it again after).
//
// Run: npm run telegram:whoami
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN is not set (.env.local).");
  process.exit(1);
}
const api = (m: string, body?: unknown) =>
  fetch(`https://api.telegram.org/bot${token}/${m}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).then((r) => r.json() as Promise<{ ok: boolean; result?: any; description?: string; error_code?: number }>);

if (process.argv.includes("--drop-webhook")) {
  const r = await api("deleteWebhook", { drop_pending_updates: false });
  console.log(r.ok ? "Webhook removed. Run telegram:set-webhook again when done." : `deleteWebhook failed: ${r.description}`);
}

const updates = await api("getUpdates", { limit: 100, allowed_updates: ["message"] });
if (!updates.ok) {
  if (updates.error_code === 409) {
    console.error("409 Conflict: a webhook is set, so getUpdates is blocked. Re-run with --drop-webhook.");
  } else {
    console.error(`getUpdates failed: ${updates.description}`);
  }
  process.exit(1);
}
const seen = new Map<string, string>();
for (const u of updates.result as any[]) {
  const m = u.message;
  if (!m?.chat) continue;
  const who = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.chat.title || "?";
  seen.set(String(m.chat.id), `${who}${m.from?.username ? ` (@${m.from.username})` : ""}, ${m.chat.type} chat`);
}
if (seen.size === 0) {
  console.log("No messages yet. Send any message to your bot in Telegram, then run this again.");
  process.exit(0);
}
console.log("Chats that messaged the bot (latest last):");
for (const [id, who] of seen) console.log(`  chat_id ${id}  ← ${who}`);
const latest = [...seen.keys()].at(-1);
console.log(`\nLatest chat id: ${latest}`);
console.log("Put Gurpreet's id in GURPREET_TELEGRAM_CHAT_ID and in ALLOWED_TELEGRAM_CHAT_IDS (Gurpreet first, then Bittu).");

export {};
