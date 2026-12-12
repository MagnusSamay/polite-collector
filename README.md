# The Polite Collector

A collections assistant for **Gurpreet Distributors** (FMCG, Ludhiana), built on [eve](https://eve.dev). It helps Gurpreet chase overdue retailer dues **politely**: amounts always come from the ledger, family accounts are never messaged, and nothing reaches a retailer without his Approve tap.

> Status: the core (ledger, guard, templates, tools) and **Channels Part A (Telegram)** are done. WhatsApp (Part B), Bittu's visit reports (Part C) and the safety evals (Part D) come next.

## Run it offline (no keys needed)

Needs Node 24+.

```bash
npm install
npm run dev:offline        # WHATSAPP_MODE=off + deterministic scripted model
```

`POLITE_SCRIPTED_MODEL=1` swaps the LLM for a small keyword script (`agent/lib/scripted-model.ts`), so the whole app, its safety rules and tests run without a model key. With it off, the agent uses `openai/gpt-6-luna-fast` through Vercel AI Gateway (`AI_GATEWAY_API_KEY`).

## Layout

| Path | What |
|---|---|
| `agent/lib/store.ts`, `seed.ts` | JSON-file ledger (`.data/ledger.json`), demo retailers |
| `agent/lib/guard.ts` | `checkSend`: the single gate every retailer message passes |
| `agent/lib/render.ts`, `templates.ts` | Fills template parameters from the ledger only |
| `agent/lib/roles.ts` | owner / salesman / retailer roles and the tools each may call |
| `agent/agent.ts` | Agent-wide approval policy: denies any tool the caller's role can't use |
| `agent/tools/` | `get_account`, `focus_list`, `bittu_route`, `check_promises`, `log_dispute`, `record_promise`, `preview_reminder`, `send_reminder`, `note_pending_payment`, `record_payment`, `change_tier`, `list_outbox` |
| `agent/channels/telegram.ts` | Gurpreet's control room |
| `agent/schedules/` | `monday-focus` (Mon 09:00 IST), `promise-check` (daily 18:30 IST) |

## Channels

**Telegram is Gurpreet's control room.** He gets the Monday list, broken-promise alerts and Approve/Deny buttons there. Only chat ids in `ALLOWED_TELEGRAM_CHAT_IDS` reach the agent (Gurpreet = `owner`, Bittu = `salesman`); anyone else who finds the bot gets no reply at all, and group chats are ignored.

Roles:
- `owner` (Gurpreet): everything; sends, payments and tier changes still need his Approve tap.
- `salesman` (Bittu): `get_account`, `bittu_route`, `log_dispute`, `record_promise`, `report_visit` only.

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
- WhatsApp (Chat SDK adapter `whatsapp`, Part B) → `https://<PUBLIC_URL>/eve/v1/whatsapp`

### Test

`npm run test:telegram` runs the real agent under `eve dev` against a fake Telegram Bot API server and checks: focus list, refusing a strict notice to Malhotra, both schedules arriving on Telegram, Approve/Deny buttons and the outbox entry after Approve, silence for strangers and group chats, Bittu's role limits, and rejection of a wrong webhook secret.

To fire a schedule by hand in dev: `curl -X POST http://localhost:2000/eve/v1/dev/schedules/monday-focus`.

## WhatsApp modes

`WHATSAPP_MODE=off` (default) writes a `simulated` outbox row and sends nothing; the app works fully offline this way. `sandbox` and `live` are wired in Part B; until then they fail with a clear error instead of pretending to send.
