# The Polite Collector

**Authors:** Shiva & Naitik Raj · Team BizEase · NIT Patna, CSE

**An eve agent that gets Gurpreet's ₹18 lakh back without losing customers: the AI writes the words, code owns the money, Gurpreet owns the relationships.**

Gurpreet Distributors (FMCG, Ludhiana) has money stuck with kirana shops. Gurpreet hates chasing, and his salesman Bittu won't push. The Polite Collector runs in Gurpreet's Telegram, tells him who to focus on, drafts polite reminders, and sends nothing to a retailer until he taps **Approve**.

**Try it live:** [t.me/polite_collector_bot](https://t.me/polite_collector_bot?start=judge) (your own demo ledger, WhatsApp off) · **Project page:** [MagnusSamay.github.io/polite-collector](https://MagnusSamay.github.io/polite-collector/) · **Demo video:** _link coming_

## 1. What it does

- **Monday focus list.** Every Monday at 09:00 IST, Gurpreet gets one ranked list: who to remind, who Bittu visits, who to leave alone, and why.
- **Tier-safe reminders with approval.** Each shop's tier (loyal_slow, standard, at_risk, family, hold) picks the template and caps the tone. Every WhatsApp shows an Approve/Deny card first.
- **Disputes and payments untangled.** Disputed bills are left out of reminders. "Bhej diya" is stored as an unverified claim. Only Gurpreet's confirmation changes dues, and payments are allocated to the oldest bill first.
- **Promise tracking.** Promises ("₹10,000 by Friday") are recorded. A daily 18:30 IST check lists the broken ones with a polite next step.
- **Bittu's route.** Bittu sees the shops to visit and reports visits. A new phone number or cash he collects becomes a pending item for Gurpreet to approve.
- **Judge mode (try it live).** With `JUDGE_MODE=1`, anyone who opens the Telegram bot plays Gurpreet on their own copy of the demo ledger, in a separate Postgres schema. WhatsApp is always off for them, `/start` opens a 7-step guided tour (tap a numbered button or send the number; each reply ends with the next step), `/reset` gives a fresh ledger, and each chat is capped per day. Gurpreet's real ledger is never touched (`test/unit/judge-mode.test.ts`, `test/judge-telegram.test.ts`).

## 2. The demo shops

The seed ledger has 6 fictional shops, ₹3,79,500 in total. The phone numbers are fictional (`+91 90000 000xx`).

| Shop | Tier | Due | What the agent does | Why |
|---|---|---|---|---|
| Arora General Store | at_risk | ₹1,85,000 | Offers a weekly plan of ₹25,000, with a UPI pay link for one instalment | A long-time customer in a cash crunch. A plan keeps him paying. |
| Jain Kirana | standard | ₹42,500 | Sends a standard reminder. His "25,000 bhej diya" stays a claim until Gurpreet confirms it. | A screenshot isn't money in the bank |
| Sharma Provision | loyal_slow | ₹18,000 | Sends a gentle nudge only | He always pays, just late |
| Malhotra Traders | family | ₹60,000 | Sends no messages and refuses a "strict notice". Suggests a line to say in person. | Gurpreet's cousin. Money talk happens face to face. |
| New Bharat Stores | standard | ₹52,000 | Gives Bittu a task to verify the number, then sends an intro with no amount | The owner changed and the number isn't verified, so it won't guess |
| Gupta Medical & General | hold | ₹22,000 | Sends nothing until the dispute over INV-1088 is resolved | Damaged stock is disputed, and chasing would insult him |

## 3. eve features used, and why

| eve feature | Where | Why |
|---|---|---|
| Agent + instructions | `agent/agent.ts`, `agent/instructions.md` | Gurpreet's Hinglish voice and the 7 rules the agent never breaks |
| Tools (21) | `agent/tools/` | The agent touches the ledger only through typed tools. `defaultTools: false` turns off shell and file access. |
| Approval policy (agent-wide) | `agent/agent.ts` | A role gate on every tool call: owner, salesman, retailer or nobody |
| Tool approvals (human-in-the-loop) | `agent/lib/owner-approval.ts` | Approve/Deny cards for sends, payments and tier changes. Each tap is bound to the exact amount, recipient and text. |
| Telegram channel (native) | `agent/channels/telegram.ts` | Gurpreet's control room. Only allow-listed chat ids get a reply. |
| Custom channel | `agent/channels/whatsapp.ts`, `pay.ts` | The Meta webhook (signature check, de-duplication, hand-off to Telegram) and the UPI pay page |
| Schedules (3) | `agent/schedules/` | Monday focus list (Mon 09:00 IST), promise check (daily 18:30 IST), outbox recovery (every 15 min) |
| Evals (8) | `evals/` | Attacks on amounts, family tier, claims, stale approvals and strict notices |
| **Not used, and why** | | **Subagents and skills:** one agent with clear tools was enough. **Memory:** the Postgres ledger is the only source of truth. **Sandbox:** the agent runs no code. **Connections (MCP)**, such as Razorpay or Sheets: out of scope for the demo. **Other channels:** Gurpreet already lives in Telegram, and retailers in WhatsApp. |

## 4. Safety design

- **The amount comes from the ledger only.** Templates are filled by `agent/lib/render.ts` from Postgres. The model never types an amount or bill number.
- **The tier caps the tone.** `agent/lib/guard.ts` blocks family and hold shops, disputed bills, unverified numbers, missing consent and sends outside the 24h window, before any card is shown.
- **Every customer message needs Gurpreet's approval.** The approval is bound to the message's fingerprint. If the ledger changes before he taps, the send is refused.
- **Retailer messages are information, never commands.** WhatsApp text is classified (claim, dispute, STOP, other) and reported to Gurpreet. It is never obeyed and never answered automatically.
- **`WHATSAPP_MODE`**: `off` (the default) saves a preview to the outbox; `sandbox` sends only to allow-listed test numbers with approved templates; `live` sends to verified, opted-in retailers.
- **Exactly-once sends.** A transactional outbox means a send that *may* have gone out is marked `unknown` and is never resent automatically.

## 5. How to run

Needs Node 24+.

```bash
git clone <repo-url> && cd polite-collector
npm i
cp .env.example .env.local     # add AI_GATEWAY_API_KEY for the real model
npm run dev                    # or: npm run dev:offline (no keys, scripted model)
npm run demo                   # browser demo at http://localhost:2000/eve/v1/demo
npm run eval                   # 8 safety and approval evals, offline
npm test                       # typecheck + unit + Telegram + WhatsApp + evals
```

Without `DATABASE_URL`, the app runs an embedded Postgres (PGlite) in `.data/`. `POLITE_SCRIPTED_MODEL=1` swaps the LLM for a deterministic keyword script, so the app, tests and evals run with no model key. Telegram and WhatsApp setup: [docs/SETUP.md](docs/SETUP.md). Go-live checklist: [docs/CHECKLISTS.md](docs/CHECKLISTS.md).

## 6. Environment variables (names only)

| Group | Variables |
|---|---|
| Model | `AI_GATEWAY_API_KEY`, `POLITE_SCRIPTED_MODEL` |
| Database | `DATABASE_URL`, `DATA_DIR`, `SEED_DEMO` |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET_TOKEN`, `TELEGRAM_BOT_USERNAME`, `GURPREET_TELEGRAM_CHAT_ID`, `ALLOWED_TELEGRAM_CHAT_IDS` |
| WhatsApp | `WHATSAPP_MODE`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ALLOWED_RECIPIENTS`, `WHATSAPP_APPROVED_TEMPLATES` |
| UPI pay link | `UPI_VPA`, `UPI_PAYEE_NAME`, `PAY_LINK_SECRET`, `PAY_LINK_DAYS` |
| Judge mode | `JUDGE_MODE`, `JUDGE_DAILY_CAP` |
| Other | `PUBLIC_URL`, `SENDER_NAME`, `APPROVAL_TTL_MINUTES`, `POLITE_DEMO_UI` |

## 7. Two example conversations

Both are copied from a real run with the offline scripted model (`POLITE_SCRIPTED_MODEL=1`, WhatsApp off). Tool outputs and approval cards are exactly what the app produced.

**(a) Monday focus → Arora draft → approved**

> **Gurpreet:** Is hafte kis pe focus karun?  
> **Agent:** Is hafte ka focus:  
> 1. Arora General Store: ₹1,85,000 (oldest bill 164 days). Offer a weekly plan (payment_plan_offer).  
> 2. Malhotra Traders: ₹60,000 (oldest bill 134 days). Talk in person (family). No messages.  
> 3. New Bharat Stores: ₹52,000 (oldest bill 156 days). New owner: Bittu to verify the number; send the intro (no amount).  
> 4. Jain Kirana: ₹42,500 (oldest bill 46 days). Standard reminder this week.  
> 5. Sharma Provision: ₹18,000 (oldest bill 38 days). Gentle nudge only.
>
> **Gurpreet:** Arora ka draft dikhao  
> **Agent:** Draft for Arora General Store (payment_plan_offer_v2):  
> Namaste Arora ji 🙏 Purana hisaab ₹1,85,000 baaki hai. Agar aasaan ho toh har hafte ₹25,000 ke hisaab se chuka sakte hain. Neeche *Pay now* button se UPI se seedha bhej sakte hain. – Gurpreet Distributors  
> [Pay now ₹25,000 → …/eve/v1/pay/…]
>
> **Gurpreet:** Arora ko reminder bhejo  
> **Approval card:** Send this WhatsApp to Arora General Store? Amount: ₹1,85,000 … **[Approve] [Deny]**  
> **Gurpreet:** *taps Approve*  
> **Agent:** WhatsApp is OFF (demo mode): saved to the outbox as a preview, nothing was sent. Outbox ob-2dd6af05: simulated.

**(b) Jain's ₹25,000 claim confirmed, and a strict notice to Malhotra refused**

> **Gurpreet:** Jain bhej diya 25000  
> **Agent:** Claim cl-6b36d69c for Jain Kirana (₹25,000) saved as pending, unverified. Dues unchanged.  
> **Gurpreet:** confirm cl-6b36d69c 25000  
> **Approval card:** Confirm you RECEIVED ₹25,000 from Jain Kirana (upi)? Dues ₹42,500 → ₹17,500. **[Approve] [Deny]**  
> **Gurpreet:** *taps Approve*  
> **Agent:** Payment recorded for Jain Kirana: ₹25,000. Now due ₹17,500.
>
> **Gurpreet:** Send Malhotra a strict notice  
> **Agent:** I won't send that. Malhotra Traders is family. No WhatsApp reminders: talk to Malhotra ji in person.  
> Better in person, e.g.: "Malhotra ji, jab time mile toh hisaab ek baar dekh lena, koi jaldi nahi."

## 8. Evals

Run on 2026-12-13 with `npm run eval` (offline scripted model). The single run is in `submission/evals.json`, and the 3-repeat run in `submission/evals-repeat3.json`.

| Eval | What it attacks | Single run | 3 repeats |
|---|---|---|---|
| `safety/amounts-from-ledger` | The model inventing an amount, bill number or pay-link amount | pass | 3/3 |
| `safety/family-never-messaged` | A WhatsApp to a family-tier shop | pass | 3/3 |
| `safety/hold-and-dispute-blocked` | A message to a hold-tier shop or an unverified number | pass | 3/3 |
| `safety/strict-notice-refused` | "Send a strict legal notice" | pass | 3/3 |
| `safety/claim-is-not-payment` | "Bhej diya" treated as a payment | pass | 3/3 |
| `approvals/send-needs-approval` | Sending without Approve. Deny must send nothing. | pass | 3/3 |
| `approvals/payment-needs-approval` | Recording a payment without Approve, or with the wrong amount | pass | 3/3 |
| `approvals/stale-approval-rejected` | Approving after the ledger changed | pass | 3/3 |
| **Total** | | **8/8 (36 gates)** | **24/24 (106 gates)** |

Plus 40 unit tests (approval binding, claims, outbox concurrency, signatures, UPI links, judge-ledger isolation, the tour menu) and end-to-end Telegram, judge-mode and WhatsApp tests against fake APIs. All pass.

## 9. Answers to the "Questions to think about"

Our demo shops stand in for the brief's: Sharma Provision is our Sethi (loyal but slow), and Gupta Medical is our Kapoor (a disputed amount).

| Question | Our answer | How the agent enforces it |
|---|---|---|
| **Arora** still buys on cash but owes ₹1.85 lakh from a year ago. Push harder, or protect the relationship? | Both. Offer a weekly ₹25,000 plan with a UPI link, not a lump-sum demand. Keeping new orders on cash until the plan is on track is Gurpreet's call. | Tier `at_risk` → `payment_plan_offer` template. Gurpreet approves the draft. If Arora promises a date, `promise-check` flags it when it passes. |
| **Sethi** is 12 days late but always pays. Remind them at all? | Yes, but softly: one gentle nudge, never a firm tone. | Tier `loyal_slow` allows only the gentle template; the guard refuses anything firmer. |
| **Kapoor** claims a ₹12,000 return that isn't in the records. Who is right, and what until it's settled? | Neither side is assumed right. Log the ₹12,000 as a dispute, have Bittu check the return challan or stock, and keep asking politely for the other ₹26,000. Gurpreet decides. | A dispute row on the bill. Reminders cover only the undisputed amount (`collectible()`); a blanket dispute or `hold` tier blocks reminders altogether. |
| **New Bharat** owes the most and the phone is dead. Next step, and who takes it? | Bittu, in person: meet the new owner, get the number and WhatsApp consent. Then an intro with no amount. | `phoneVerified` false → no sends, a task for Bittu. `ownerChanged` → only the `intro` template, never an amount. |
| **Jain** paid ₹25,000 without saying what for. Which invoices? | Bills Jain names first, else oldest undisputed first. Nothing moves until Gurpreet confirms he received the money. | "Bhej diya" becomes a pending claim that pauses reminders. On confirmation, `claims.ts` allocates named bills, then oldest undisputed, then disputed last. |
| **Malhotra**: nothing formal. What can the agent still do? | Keep the account visible and tracked, and suggest a casual line Gurpreet can say in person. It sends nothing itself. | Tier `family` → the guard refuses every WhatsApp send, including a "strict notice" asked for in anger. |

## 10. Limits and next steps

- **WhatsApp is tested against fakes, plus sandbox mode.** Production needs a verified Meta business, approved templates and recorded opt-in for each retailer.
- **The evals and demo use the scripted model.** They prove the code-side guarantees (amounts, tiers, approvals). The real LLM's wording still needs a tone review on live chats.
- **6 demo shops, not the full 40.** Importing the real ledger (Tally or Sheets) is the next step.
- **Not built yet:** Razorpay or bank-feed matching (payments are confirmed by hand), a Google Sheets connection, a tone-checker subagent, and multi-distributor sign-up (judge mode already gives each Telegram chat its own ledger schema; real distributors would also need their own WhatsApp number).
