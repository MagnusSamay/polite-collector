// Registers https://<PUBLIC_URL>/eve/v1/telegram as the bot's webhook,
// then prints getWebhookInfo. Run after telegram-whoami.
// Run: npm run telegram:set-webhook   (PUBLIC_URL in .env.local, or pass it: -- https://xxxx.trycloudflare.com)
const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
const base = (process.argv[2] ?? process.env.PUBLIC_URL ?? "").replace(/\/+$/, "");
if (!token || !secret) {
  console.error("TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET_TOKEN must be set (npm run telegram:setup).");
  process.exit(1);
}
if (!/^https:\/\//.test(base)) {
  console.error("PUBLIC_URL must be an https:// URL (Cloudflare tunnel or Vercel deployment).");
  process.exit(1);
}
const api = (m: string, body?: unknown) =>
  fetch(`https://api.telegram.org/bot${token}/${m}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).then((r) => r.json() as Promise<{ ok: boolean; result?: any; description?: string }>);

const url = `${base}/eve/v1/telegram`;
const set = await api("setWebhook", {
  url,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
});
console.log(set.ok ? `setWebhook OK → ${url}` : `setWebhook FAILED: ${set.description}`);
const info = await api("getWebhookInfo");
const { url: u, pending_update_count, last_error_message, last_error_date, allowed_updates } = info.result ?? {};
console.log(JSON.stringify({ url: u, pending_update_count, allowed_updates, last_error_message, last_error_date }, null, 2));
if (!set.ok) process.exit(1);

export {};
