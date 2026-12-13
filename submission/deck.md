---
marp: true
paginate: true
size: 16:9
style: |
  section { font-family: "Inter", "Helvetica Neue", Arial, sans-serif; background: #fbfaf7; color: #1d2330; padding: 56px 72px; font-size: 30px; }
  h1 { color: #1f3a8a; font-size: 56px; margin: 0 0 18px; }
  h2 { color: #1f3a8a; font-size: 44px; margin: 0 0 24px; }
  strong { color: #b4441b; }
  section.title { background: #1f3a8a; color: #fff; justify-content: center; }
  section.title h1 { color: #fff; font-size: 72px; }
  section.title strong { color: #ffd27a; }
  section.lead { justify-content: center; text-align: center; }
  section.lead h1 { font-size: 64px; line-height: 1.25; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
  .grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  .card { background: #fff; border: 2px solid #dde3ef; border-radius: 14px; padding: 22px 24px; font-size: 30px; line-height: 1.3; }
  .card b { display: block; color: #1f3a8a; font-size: 34px; margin-bottom: 8px; }
  .chat { background: #fff; border-left: 6px solid #2f9e5b; border-radius: 10px; padding: 18px 20px; font-size: 27px; line-height: 1.35; }
  .chat.no { border-left-color: #c0392b; }
  .num { font-size: 96px; font-weight: 800; color: #1f3a8a; line-height: 1; }
  .muted { color: #6b7280; font-size: 26px; }
  table { font-size: 30px; border-collapse: collapse; margin: 0 auto; }
  th { background: #1f3a8a; color: #fff; }
  th, td { padding: 8px 16px; }
  img.arch { display: block; margin: 10px auto 0; max-width: 100%; max-height: 330px; }
  .try { display: grid; grid-template-columns: 300px 1fr; gap: 48px; align-items: center; }
  .try img { width: 300px; height: 300px; display: block; }
  .try .steps { font-size: 27px; line-height: 1.45; }
  .center { text-align: center; }
  section::after { color: #9aa3b2; font-size: 18px; }
---

<!-- _class: title -->
<!-- _paginate: false -->

# The Polite Collector

**Team BizEase** · NIT Patna, CSE

Naitik Raj · Shivanshu Singh

EVE Agents Hackathon · IndiaMART · Dec 2026

---

## The problem

**₹18 lakh** stuck with 40 shops. Gurpreet hates chasing. Bittu won't push.

<div class="grid">
<div class="card"><b>Malhotra</b>Cousin. Money talk only in person.</div>
<div class="card"><b>Gupta</b>Disputed bill. Chasing insults him.</div>
<div class="card"><b>New Bharat</b>New owner, unverified number.</div>
<div class="card"><b>Jain</b>"25,000 bhej diya". Is it real?</div>
<div class="card"><b>Arora</b>₹1.85L, cash crunch.</div>
<div class="card"><b>Sharma</b>Always pays, just late.</div>
</div>

---

<!-- _class: lead -->

# AI writes the words.<br>**Code owns the money.**<br>Gurpreet owns relationships.

---

## Demo flow

<div class="grid4">
<div class="chat"><b>1 · Monday list</b><br>Arora ₹1,85,000: offer weekly plan. Malhotra: talk in person.</div>
<div class="chat"><b>2 · Arora approved</b><br>Card shows ledger amount. Gurpreet taps Approve.</div>
<div class="chat no"><b>3 · Malhotra blocked</b><br>"I won't send that. Malhotra Traders is family."</div>
<div class="chat"><b>4 · Jain ₹25,000</b><br>Claim → confirm → oldest bill INV-1102. Due ₹17,500.</div>
</div>

---

## Try it yourself

<div class="try">
<div><img src="qr-judge.svg" alt="QR code for the Telegram bot"><p class="muted center">t.me/polite_collector_bot</p></div>
<div class="steps">
Your own copy of the ledger · WhatsApp off · <code>/reset</code><br><br>
<b>1</b> Monday focus list · <b>2</b> Arora's polite draft · <b>3</b> Send it, tap Approve · <b>4</b> Strict notice to Malhotra: refused · <b>5</b> "Bhej diya" is only a claim · <b>6</b> Gupta's disputed bill: blocked · <b>7</b> Bittu's route
<p class="muted">Tap a button or send the number. Each reply tells you what to try next.</p>
</div>
</div>

---

## Safety by design

<div class="grid4">
<div class="card"><b>Ledger amounts</b>Model never types a rupee</div>
<div class="card"><b>Tier caps tone</b>Family, hold: no messages</div>
<div class="card"><b>Approve cards</b>Stale approvals refused</div>
<div class="card"><b>Retailer text</b>Information, never commands</div>
</div>

---

## Built on eve

| Feature | Use |
|---|---|
| 21 tools + approvals | Every send and payment waits for Approve |
| Telegram channel | Gurpreet's control room; judges get their own ledger |
| WhatsApp channel | Retailers, signed webhooks |
| 3 schedules | Monday list, promise check, recovery |
| 8 evals | Attacks on safety rules |

---

## Proof

<div class="grid">
<div class="card"><div class="num">8/8</div>evals pass<br><span class="muted">24/24 over 3 repeats</span></div>
<div class="card"><div class="num">5 → 0</div>harmful messages<br><span class="muted">naive bot vs ours, 6 shops</span></div>
<div class="card"><div class="num">40</div>unit tests pass<br><span class="muted">+ Telegram, judge-mode, WhatsApp end-to-end</span></div>
</div>

<p class="muted">Offline scripted model, 13 Dec 2026. Naive bot is a thought experiment.</p>

---

## Architecture

![w:1140](PoliteCollector_Architecture.png)

---

## Real-world path

<div class="grid4">
<div class="card"><b>WhatsApp</b>Verified business, approved templates</div>
<div class="card"><b>Opt-in</b>Recorded consent per retailer</div>
<div class="card"><b>MCP</b>Razorpay matching, Sheets import</div>
<div class="card"><b>Many distributors</b>A schema per ledger, as judge mode already does</div>
</div>

---

<!-- _class: title -->
<!-- _paginate: false -->

# Thank you

**Team BizEase** · Naitik Raj · Shivanshu Singh

Try it: **t.me/polite_collector_bot**

naitik-raj17.github.io/polite-collector · github.com/naitik-raj17/polite-collector
