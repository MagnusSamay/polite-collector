# Setup and channel details

Moved from the README. For a quick start see [README.md](../README.md).

## Channels

**Telegram is Gurpreet's control room.** He gets the Monday list, broken-promise alerts and Approve/Deny buttons there. Only chat ids in `ALLOWED_TELEGRAM_CHAT_IDS` reach the agent (Gurpreet = `owner`, Bittu = `salesman`); anyone else who finds the bot gets no reply at all, and group chats are ignored.

Roles:
- `owner` (Gurpreet): everything; sends, payments and tier changes still need his Approve tap.
- `salesman` (Bittu): `get_account`, `bittu_route`, `log_dispute`, `record_promise`, `report_visit` only. A phone number, WhatsApp consent or cash he reports becomes a pending item; only Gurpreet's approval applies it.
- `retailer` (WhatsApp sender): `handle_retailer_reply` only. It classifies the message; it never obeys it and never replies.
- anyone else: nothing. Roles come from the verified Telegram chat id or the signed WhatsApp webhook, never from message text.

### Set up Telegram

1. In Telegram, open **@BotFather**, send `/newbot`, pick a name (e.g. `Gurpreet Collections`) and a username ending in `bot`.
2. Put the token in `.env.local` as `TELEGRAM_BOT_TOKEN=...`.
3. Send any message to your new bot from Gurpreet's Telegram (and Bittu's, if used).
4. `npm run telegram:setup`: checks the token, writes `TELEGRAM_BOT_USERNAME` and a random `TELEGRAM_WEBHOOK_SECRET_TOKEN` to `.env.local`. (This replaces `eve add channel/telegram` → *portable credentials*; the channel file is already in the repo.)
5. `npm run telegram:whoami`: prints the chat ids that messaged the bot. Fill `GURPREET_TELEGRAM_CHAT_ID` and `ALLOWED_TELEGRAM_CHAT_IDS` (Gurpreet first, then Bittu).
   **Run this before step 7.** Telegram delivers updates either to a webhook or to `getUpdates`, never both. Once a webhook is set, `getUpdates` answers `409 Conflict`. If that happens, `npm run telegram:whoami -- --drop-webhook`, then set the webhook again.
6. Get a public HTTPS URL and put it in `PUBLIC_URL`:
   - Dev: `npm run dev` (port 2000), then `cloudflared tunnel --url http://localhost:2000`. The URL changes on every restart; repeat step 7 each time.
   - Stable: `eve deploy` and use the deployment URL (set all env vars on the host).
7. `npm run telegram:set-webhook`: registers `https://<PUBLIC_URL>/eve/v1/telegram` with your secret and `allowed_updates=["message","callback_query"]`, then prints `getWebhookInfo`.

Webhook paths eve serves:
- Telegram → `https://<PUBLIC_URL>/eve/v1/telegram`
- WhatsApp (custom channel `agent/channels/whatsapp.ts`; GET handshake + signed POST) → `https://<PUBLIC_URL>/eve/v1/whatsapp`

### Test

`npm test` runs everything offline: typecheck, `test:unit` (approval binding, claims, outbox concurrency, signatures), `test:telegram`, `test:whatsapp` and `eval`. None of them call Meta or Telegram.

`npm run test:telegram` runs the real agent under `eve dev` against a fake Telegram Bot API server and checks: focus list, refusing a strict notice to Malhotra, both schedules arriving on Telegram, Approve/Deny buttons and the outbox entry after Approve, silence for strangers and group chats, Bittu's role limits, and rejection of a wrong webhook secret.

To fire a schedule by hand in dev: `curl -X POST http://localhost:2000/eve/v1/dev/schedules/monday-focus`.

## WhatsApp

| `WHATSAPP_MODE` | What happens on Approve |
|---|---|
| `off` (default) | A `simulated` outbox row; nothing leaves the app. |
| `sandbox` | Sent via the Graph API, only to `WHATSAPP_ALLOWED_RECIPIENTS`, only with templates in `WHATSAPP_APPROVED_TEMPLATES`. |
| `live` | Sent to verified, opted-in retailers, only with approved templates. See the production checklist first. |

Outbox states: `queued → sending → sent → delivered → read`. A send that Meta definitely refused is retried (temporary errors, up to 3 tries) or marked `failed`. A send that **may** have gone out (timeout, 5xx) becomes `unknown` and is never resent automatically; Gurpreet checks with the shop, then `retry_outbox`.

Incoming messages (`https://<PUBLIC_URL>/eve/v1/whatsapp`) are checked against `X-Hub-Signature-256`, de-duplicated by event id, stored, and handed to Gurpreet's Telegram. The sender is matched by WhatsApp id, or by a phone Gurpreet already verified; the WhatsApp id is stored separately and never assumed to be the phone number. "Bhej diya" becomes an unverified claim; "STOP" withdraws consent at once.

### UPI pay link in reminders

With `UPI_VPA`, `PUBLIC_URL` and `PAY_LINK_SECRET` set, reminders use the `_v2` templates, which add a **Pay now** button. WhatsApp only makes `http(s)` links tappable, so the button opens `https://<PUBLIC_URL>/eve/v1/pay/<token>`. That page shows the approved amount, the bill numbers, a QR code and an "Open UPI app" button for `upi://pay?pa=…&am=…&tn=INV-…`.

- The amount comes from the ledger. For a weekly plan offer, the link asks for one instalment.
- The note carries the bill numbers, so the credit is easy to match later.
- The token is a 128-bit HMAC tied to one approved message, and it expires after `PAY_LINK_DAYS`.
- The page changes nothing in the ledger: paying is still only a claim until Gurpreet sees the money.
- Until Meta approves a `_v2` template (listed in `WHATSAPP_APPROVED_TEMPLATES`), sandbox and live sending use the plain template without the link.

Setup and go-live: [CHECKLISTS.md](CHECKLISTS.md).
