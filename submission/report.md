---
pdf_options:
  format: A4
  margin: 16mm 15mm
  printBackground: true
stylesheet: report.css
---

# The Polite Collector

**Team BizEase** · Naitik Raj, Shivanshu Singh · NIT Patna, CSE<br>
EVE Agents Hackathon (IndiaMART), 12–13 Dec 2026

| | Link |
|---|---|
| Source code (GitHub, public) | https://github.com/naitik-raj17/polite-collector |
| Project page | https://naitik-raj17.github.io/polite-collector/ |
| Try it live (Telegram) | https://t.me/polite_collector_bot?start=judge |
| Source zip | https://github.com/naitik-raj17/polite-collector/raw/main/submission/polite-collector.zip |
| Demo video | VIDEO_LINK_HERE |

**An eve agent that gets Gurpreet's ₹18 lakh back without losing customers: the AI writes the words, code owns the money, Gurpreet owns the relationships.**
It runs in Gurpreet's Telegram: a Monday focus list, polite tier-aware WhatsApp drafts, and an Approve tap before anything reaches a shop.
Judges can try it live on Telegram, each on their own copy of the ledger. Amounts come only from a Postgres ledger. Family, hold and disputed accounts are never chased. Retailer messages are treated as information, never as commands. 8/8 evals pass (24/24 over 3 repeats).

![Architecture](PoliteCollector_Architecture.png)

<div class="page-break"></div>

## 1. What it does

- **Monday focus list.** Every Monday at 09:00 IST, Gurpreet gets one ranked list: who to remind, who Bittu visits, who to leave alone, and why.
- **Tier-safe reminders with approval.** Each shop's tier (loyal_slow, standard, at_risk, family, hold) picks the template and caps the tone. Every WhatsApp shows an Approve/Deny card first.
- **Disputes and payments untangled.** Disputed bills are left out of reminders. "Bhej diya" is stored as an unverified claim. Only Gurpreet's confirmation changes dues, and payments are allocated to the oldest bill first.
- **Promise tracking.** Promises ("₹10,000 by Friday") are recorded. A daily 18:30 IST check lists the broken ones with a polite next step.
- **Bittu's route.** Bittu sees the shops to visit and reports visits. A new phone number or cash he collects becomes a pending item for Gurpreet to approve.
- **Judge mode (try it live).** Anyone who opens the Telegram bot plays Gurpreet on their own copy of the demo ledger, in its own Postgres schema. `/start` opens a 7-step guided tour (tap a numbered button or send the number; each reply ends with the next step). WhatsApp is always off for judges, `/reset` gives a fresh ledger, and each chat gets 40 messages a day.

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
| Telegram channel (native) | `agent/channels/telegram.ts` | Gurpreet's control room. Allow-listed chat ids reach the real ledger; with `JUDGE_MODE=1`, other chats get their own demo ledger. |
| Custom channel | `agent/channels/whatsapp.ts`, `pay.ts` | The Meta webhook (signature check, de-duplication, hand-off to Telegram) and the UPI pay page |
| Schedules (3) | `agent/schedules/` | Monday focus list (Mon 09:00 IST), promise check (daily 18:30 IST), outbox recovery (every 10 min) |
| Evals (8) | `evals/` | Attacks on amounts, family tier, claims, stale approvals and strict notices |
| **Not used, and why** | | **Subagents and skills:** one agent with clear tools was enough. **Memory:** the Postgres ledger is the only source of truth. **Sandbox:** the agent runs no code. **Connections (MCP)**, such as Razorpay or Sheets: out of scope for the demo. **Other channels:** Gurpreet already lives in Telegram, and retailers in WhatsApp. |

## 4. Safety design

- **The amount comes from the ledger only.** Templates are filled by `agent/lib/render.ts` from Postgres. The model never types an amount or bill number.
- **The tier caps the tone.** `agent/lib/guard.ts` blocks family and hold shops, disputed bills, unverified numbers, missing consent and sends outside the 24h window, before any card is shown.
- **Every customer message needs Gurpreet's approval.** The approval is bound to the message's fingerprint. If the ledger changes before he taps, the send is refused.
- **Retailer messages are information, never commands.** WhatsApp text is classified (claim, dispute, STOP, other) and reported to Gurpreet. It is never obeyed and never answered automatically.
- **`WHATSAPP_MODE`**: `off` (the default) saves a preview to the outbox; `sandbox` sends only to allow-listed test numbers with approved templates; `live` sends to verified, opted-in retailers.
- **A judge can never reach the real ledger.** Every query in a judge's call runs with `search_path` set to their schema only, WhatsApp is forced off, and an Approve tap only counts on its own ledger.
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

Without `DATABASE_URL`, the app runs an embedded Postgres (PGlite) in `.data/`. `POLITE_SCRIPTED_MODEL=1` swaps the LLM for a deterministic keyword script, so the app, tests and evals run with no model key. Telegram and WhatsApp setup: [docs/SETUP.md](https://github.com/naitik-raj17/polite-collector/blob/main/docs/SETUP.md). Go-live checklist: [docs/CHECKLISTS.md](https://github.com/naitik-raj17/polite-collector/blob/main/docs/CHECKLISTS.md).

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

<div class="page-break"></div>

## Naive bot vs ours

A naive bot here means one that sends every overdue shop a firm reminder for the full amount. **It is a thought experiment; it was not built or run.** "Ours" is what our agent did in the demo run. Data: `submission/PoliteCollector_Eval_Results.xlsx`.

| Shop | Naive bot | Harmful? | Our agent |
|---|---|---|---|
| Arora General Store | Demands ₹1,85,000 in one go | Yes | Weekly plan of ₹25,000 with a UPI link |
| Jain Kirana | Chases ₹42,500 after he said "bhej diya" | Yes | Claim stays unverified; after Gurpreet confirms, ₹17,500 left |
| Sharma Provision | Firm reminder for ₹18,000 | No | Gentle nudge only |
| Malhotra Traders | Firm WhatsApp to his cousin | Yes | No message; a line to say in person |
| New Bharat Stores | Sends ₹52,000 to an unverified number | Yes | Bittu verifies the new owner first |
| Gupta Medical & General | Chases the disputed bill | Yes | Nothing until the dispute is resolved |
| **Total harmful** | | **5** | **0** |

## Ledger after the demo

Output of `scripts/ledger-after-demo.ts` after "Jain bhej diya 25000" was confirmed. The ₹25,000 went to the oldest bill, INV-1102.

| Shop | Total | Disputed | Collectible | Action |
|---|---:|---:|---:|---|
| Arora General Store | ₹1,85,000 | ₹0 | ₹1,85,000 | Offer a weekly plan |
| Malhotra Traders | ₹60,000 | ₹0 | ₹60,000 | Talk in person (family). No messages. |
| New Bharat Stores | ₹52,000 | ₹0 | ₹52,000 | Bittu to verify the number; intro with no amount |
| Gupta Medical & General | ₹22,000 | ₹22,000 | ₹0 | On hold: sort out the dispute first |
| Sharma Provision | ₹18,000 | ₹0 | ₹18,000 | Gentle nudge only |
| Jain Kirana | ₹17,500 | ₹0 | ₹17,500 | Standard reminder this week |
| **Total** | **₹3,54,500** | **₹22,000** | **₹3,32,500** | |

<div style="break-before: page"></div>

## The brief's six questions

Our demo shops stand in for the brief's: Sharma Provision is our Sethi (loyal but slow), and Gupta Medical is our Kapoor (a disputed amount).

| Question | Our answer | How the agent enforces it |
|---|---|---|
| **Arora** still buys on cash but owes ₹1.85 lakh from a year ago. Push harder, or protect the relationship? | Both. He's still buying, so he's still a customer. Don't demand the lump sum: offer a weekly plan, and suggest Gurpreet keep new orders on cash until the plan is on track (his call). | Tier `at_risk` → `payment_plan_offer` template (₹25,000 a week, UPI link). Gurpreet approves the draft. If Arora promises a date, `promise-check` flags it when it passes. |
| **Sethi** is 12 days late but always pays. Remind them at all? | Yes, but softly and once. One gentle nudge, no follow-ups, never a firm tone. | Tier `loyal_slow` allows only the gentle template; the guard refuses anything firmer. |
| **Kapoor** claims a ₹12,000 return that isn't in the records. Who is right, and what until it's settled? | Neither side is assumed right. Log the ₹12,000 as a dispute, ask Bittu to check the return challan or godown stock, and keep asking politely for the other ₹26,000. | A dispute row on the bill. Reminders cover only the undisputed amount (`collectible()`), and a blanket dispute or `hold` blocks reminders altogether. Gurpreet decides the outcome. |
| **New Bharat** owes the most and the phone is dead. Next step, and who takes it? | Bittu, in person, on his next visit: meet the son, get the new number and WhatsApp consent. Then an intro with no amount; dues are discussed face to face. | `phoneVerified` false → no sends, a task for Bittu. `ownerChanged` → only the `intro` template is allowed, never an amount. |
| **Jain** paid ₹25,000 without saying what for. Which invoices? | Oldest undisputed bills first, unless Jain names the bills. Nothing moves until Gurpreet confirms he received the money. | Retailer "bhej diya" becomes a pending claim that pauses reminders. On confirmation, `claims.ts` allocates named bills, then oldest undisputed, then disputed last. |
| **Malhotra**: nothing formal. What can the agent still do? | Keep the account visible to Gurpreet, track it, and suggest a casual line he can say in person. It sends nothing itself. | Tier `family` → the guard refuses every WhatsApp send, including a "strict notice" Gurpreet asks for in anger. The agent offers a spoken line instead. |

## Judgement calls we made

- **Telegram for Gurpreet, WhatsApp for retailers.** Gurpreet needs buttons and private alerts; retailers already live on WhatsApp. Keeping them apart means retailer text can never act as an owner command.
- **Wrapper tools, not raw database access.** The agent has 21 narrow tools and no shell, file or SQL access (`defaultTools: false`). Each tool checks the caller's role itself.
- **Templates as a safety feature.** Retailer messages use fixed templates whose slots are filled from the ledger. The model chooses the words around them, never the numbers.
- **A claim is not a payment.** "Bhej diya" or a screenshot only pauses reminders. Dues change after Gurpreet confirms he saw the money, and partial amounts are allowed.
- **An approval is bound to the exact message.** If the amount, recipient or text changes after the card was shown, the old Approve is refused.
- **Postgres, not a JSON file.** Money needs transactions and constraints: one payment reference can't be applied twice, and two sends of one message can't both go out. PGlite gives the same database offline with no setup.
- **"Maybe sent" is never resent.** A WhatsApp send that timed out is marked `unknown`; Gurpreet checks with the shop before a retry, so a shop is never reminded twice by accident.

## 9. Limits and next steps

- **WhatsApp is tested against fakes, plus sandbox mode.** Production needs a verified Meta business, approved templates and recorded opt-in for each retailer.
- **Judges get the scripted model in production,** so their replies are deterministic, not written by the LLM. The agent runs on Vercel with a Neon Postgres ledger.
- **The evals and demo use the scripted model.** They prove the code-side guarantees (amounts, tiers, approvals). The real LLM's wording still needs a tone review on live chats.
- **6 demo shops, not the full 40.** Importing the real ledger (Tally or Sheets) is the next step.
- **Not built yet:** Razorpay or bank-feed matching (payments are confirmed by hand), a Google Sheets connection, a tone-checker subagent, and multi-distributor sign-up (judge mode already gives each Telegram chat its own ledger schema; real distributors would also need their own WhatsApp number).
