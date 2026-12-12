# Readiness checklists

There are four stages, each with its own checklist. **Passing one stage does not prove the next.** In particular, a successful WhatsApp *sandbox* test is not evidence of production readiness. The sandbox only talks to allowlisted test phones, uses a Meta test number and has none of the production limits on quality, rates or templates.

---

## 1. Local offline demo (no credentials)

- [ ] Node 24+ (`node --version`).
- [ ] `npm install`.
- [ ] `npm run dev:offline`. This uses the scripted model, embedded Postgres (PGlite) in `.data/pglite` and `WHATSAPP_MODE=off`.
- [ ] `npm test` passes. It runs typecheck, unit tests, the Telegram and WhatsApp channel tests against fakes, and the evals.
- [ ] `npm run reset` returns the demo ledger to its seed.

What this proves: the business rules, roles, approval binding, claims workflow and webhook handling work with **fakes**. It does **not** prove that Telegram, Meta or a hosted Postgres accept anything.

Automated tests never call Meta or Telegram. `npm run eval` refuses to start if real tokens or `DATABASE_URL` are set.

---

## 2. Telegram integration (Gurpreet's control room)

- [ ] Bot created with @BotFather, and `TELEGRAM_BOT_TOKEN` set in `.env.local` / host env (never committed).
- [ ] `npm run telegram:setup` wrote `TELEGRAM_WEBHOOK_SECRET_TOKEN` (random) and `TELEGRAM_BOT_USERNAME`.
- [ ] `npm run telegram:whoami`. `GURPREET_TELEGRAM_CHAT_ID` and `ALLOWED_TELEGRAM_CHAT_IDS` are filled (Gurpreet first, then Bittu).
- [ ] `PUBLIC_URL` is HTTPS. Then `npm run telegram:set-webhook`, and `getWebhookInfo` shows no `last_error_message`.
- [ ] From Gurpreet's phone:
  - the focus list arrives;
  - "Arora ko reminder bhejo" shows Approve/Deny;
  - Deny writes nothing;
  - Approve writes a `simulated` outbox row (WhatsApp still off).
- [ ] From Bittu's phone: a reminder is refused by role, `report_visit` works, and his proposed phone/consent appears in `list_pending`.
- [ ] From any other Telegram account: no reply at all. Group chats are ignored.
- [ ] A forwarded Approve card tapped by someone other than Gurpreet settles nothing.
- [ ] `monday-focus` and `promise-check` fire. In dev, use `curl -X POST $PUBLIC_URL/eve/v1/dev/schedules/<id>`.
- [ ] `DATABASE_URL` points at the real Postgres if more than one instance runs. PGlite is single-process.

---

## 3. WhatsApp sandbox (Meta test number, test phones only)

- [ ] Meta developer app with the WhatsApp product. The test number's `WHATSAPP_PHONE_NUMBER_ID` is set.
- [ ] Temporary or system-user `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_APP_SECRET` set in host env only.
- [ ] `WHATSAPP_VERIFY_TOKEN` is a random string. The webhook URL `https://<PUBLIC_URL>/eve/v1/whatsapp` is verified in the Meta dashboard, and the `messages` field is subscribed.
- [ ] Your own test phones are added as recipients in Meta and listed in `WHATSAPP_ALLOWED_RECIPIENTS`. **Never a real retailer's number.**
- [ ] The demo seed phones are changed to your test phones (via Bittu's `report_visit` → `approve_change`, or by editing `seed.ts` before first run).
- [ ] Templates are created in WhatsApp Manager exactly as in `agent/lib/templates.ts` (name, language `hi`, body, parameter count). Only those Meta shows as **Approved** are listed in `WHATSAPP_APPROVED_TEMPLATES`.
- [ ] Pay links, if wanted:
  - `UPI_VPA`, `UPI_PAYEE_NAME` and a random `PAY_LINK_SECRET` (32+ characters) are set.
  - The `_v2` templates are created with a **URL button** whose URL is `https://<PUBLIC_URL>/eve/v1/pay/{{1}}`.
  - Once Meta approves them, they are added to `WHATSAPP_APPROVED_TEMPLATES`.
- [ ] `WHATSAPP_MODE=sandbox`.
- [ ] Approve a reminder to a test phone. The message arrives, and the outbox goes `sent` → `delivered` → `read`.
- [ ] With pay links on: on the test phone, tap **Pay now**. The page shows the same amount as the message. "Open UPI app" opens GPay/PhonePe with the amount and bill note filled in. Pay ₹1 to yourself to check the VPA.
- [ ] Reply "bhej diya 500" from the test phone:
  - an UNVERIFIED claim appears on Telegram;
  - dues are unchanged;
  - nothing is auto-replied on WhatsApp.
- [ ] Reply "STOP": consent is withdrawn, and the next reminder is refused.
- [ ] A webhook POST with a wrong signature is rejected (401).

What this proves: credentials, webhook signing and template mapping work for **test recipients**. It does **not** prove production readiness.

---

## 4. WhatsApp production (real retailers)

The business decides these; none of them can be tested in the sandbox.

- [ ] Meta Business verification is complete. The production phone number is registered, has a display name approved, and its quality rating and messaging limit are checked.
- [ ] A permanent **system-user** access token with only `whatsapp_business_messaging` and `whatsapp_business_management`, kept in the host secret store. There is a rotation plan.
- [ ] Every template used is **Approved** for the production WABA (re-approval is per account). `WHATSAPP_APPROVED_TEMPLATES` matches exactly.
- [ ] If pay links are on:
  - `UPI_VPA` is the business account's VPA (a merchant VPA avoids personal-account limits), checked with a real ₹1 payment.
  - `PUBLIC_URL` is the stable production domain. Old links point at whatever URL was set when they were sent.
  - `PAY_LINK_SECRET` is in the secret store. Rotating it invalidates links already sent.
- [ ] Each retailer's consent was collected in person (Bittu → `approve_change`) and recorded in `whatsapp_optins`. STOP handling is tested on the real number.
- [ ] Each retailer's phone is verified in person. The WhatsApp routing id is learned only from their own inbound message.
- [ ] `DATABASE_URL` points to managed Postgres with backups and point-in-time recovery. `SEED_DEMO=0`. Migrations run on first start.
- [ ] Hosted on a stable HTTPS URL (`eve deploy`). The webhook URL in Meta points there, and the old tunnel is removed.
- [ ] `outbox-recovery` is scheduled (every 10 min). Its Telegram alerts reach Gurpreet. `unknown` rows are checked by hand before any retry.
- [ ] Logs are reviewed: no tokens or full phone numbers (they are masked as `+91••••••0003`).
- [ ] Rollout is staged: `live` mode with a handful of consenting retailers first. Watch delivery/failed statuses and Meta quality for a week before widening.
- [ ] A rollback is ready: set `WHATSAPP_MODE=off`. After a restart or redeploy with that setting, sends become previews only. No code change is needed.
