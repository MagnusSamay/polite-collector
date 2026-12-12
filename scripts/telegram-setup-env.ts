// Stand-in for `eve add channel/telegram` → "Use portable credentials", for
// machines that can't reach eve.dev. Checks TELEGRAM_BOT_TOKEN with getMe,
// writes TELEGRAM_BOT_USERNAME, and creates TELEGRAM_WEBHOOK_SECRET_TOKEN once.
// Run: npm run telegram:setup   (after putting TELEGRAM_BOT_TOKEN in .env.local)
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = ".env.local";
const text = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const get = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(text)?.[1]?.trim() ?? "";
let out = text;
const set = (k: string, v: string) => {
  out = new RegExp(`^${k}=`, "m").test(out) ? out.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : `${out.replace(/\n?$/, "\n")}${k}=${v}\n`;
};

const token = get("TELEGRAM_BOT_TOKEN");
if (!token) {
  console.error("Put TELEGRAM_BOT_TOKEN=<token from @BotFather> in .env.local first.");
  process.exit(1);
}
const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
const body = (await res.json()) as { ok: boolean; result?: { username: string }; description?: string };
if (!body.ok || !body.result) {
  console.error(`Telegram rejected the token: ${body.description ?? res.status}`);
  process.exit(1);
}
set("TELEGRAM_BOT_USERNAME", body.result.username);
if (!get("TELEGRAM_WEBHOOK_SECRET_TOKEN")) set("TELEGRAM_WEBHOOK_SECRET_TOKEN", randomBytes(32).toString("hex"));
writeFileSync(FILE, out, { mode: 0o600 });
console.log(`OK: bot @${body.result.username}. Wrote TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET_TOKEN to ${FILE} (values not printed).`);
