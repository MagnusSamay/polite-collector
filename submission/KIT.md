# Submission kit: The Polite Collector (Team BizEase)

Project page: https://naitik-raj17.github.io/polite-collector/
Repo: https://github.com/naitik-raj17/polite-collector

---

## 1. Fix before you submit

These are real gaps found on 13 Dec 2026. Tick them off in order.

- [x] **README section 9** now answers the six questions.
- [x] **The zip** was rebuilt from the committed tree on 13 Dec 2026. Rebuild again after any later commit.
- [ ] **Docs links point at `main`, but `docs/SETUP.md` exists only on `feat/demo-ui-upi-pay-links`.** The SETUP link in the README and report 404s until the branch is merged. Merge the PR into `main`, or change the links to the branch.
- [ ] **Placeholders in `report.md`:** `VIDEO_LINK_HERE` and `DRIVE_LINK_HERE`. Fill them after uploading, then rebuild the PDF.
- [ ] Add the project page URL to the report and the form.

Rebuild the zip from the committed tree (git leaves out `node_modules`, `.eve`, `.output`, `.env.local` and `.data`, because they are untracked or ignored):

```bash
git archive --format=zip --prefix=polite-collector/ -o submission/polite-collector.zip HEAD -- . ':!submission/polite-collector.zip'
unzip -l submission/polite-collector.zip | grep -E "node_modules|\.env\.local|/\.eve/|\.output/" || echo "clean"
```

Rebuild the report PDF:

```bash
cd submission && uv run -q --with markdown python build_report.py
"$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | head -1)" --headless --no-sandbox \
  --no-pdf-header-footer --print-to-pdf=PoliteCollector_Report.pdf "file://$PWD/report.html"
```

### What the brief asks for, and where it is

| Brief asks for | Where | Status |
|---|---|---|
| Zip of the project, without `node_modules`, `.eve`, `.output`, `.env.local` | `submission/polite-collector.zip` | Done |
| README: what it does | README §1 | Done |
| README: eve features used and why | README §3 | Done |
| README: how to run | README §5 | Done |
| README: env var names, never values | README §6 | Done |
| README: one or two example conversations | README §7 | Done |
| Memory and sandbox setup | Out of scope per the brief | Not needed |

---

## 2. Demo video (2:45)

Record with OBS (installed): Settings → Video 1920×1080, 30 fps; Output → Recording format mp4. One Display Capture source plus your mic. Do one dry run, then record in one take; cut mistakes afterwards.

**Before recording**
- `rm -rf .data/demo && npm run demo`, open `http://localhost:2000/eve/v1/demo` (fresh ledger, fictional numbers, WhatsApp off).
- Open the project page in a second tab: https://naitik-raj17.github.io/polite-collector/
- Hide bookmarks, mute notifications, zoom the browser to 125%. Never show `.env.local`, tokens or a real phone number.

| Time | Screen | Action | Voiceover |
|---|---|---|---|
| 0:00–0:12 | Project page, top (the signboard) | Slow scroll to the stat tiles | "Gurpreet distributes biscuits and soap to 120 shops in Ludhiana. ₹18 lakh is overdue, and he hates chasing people who are also his friends. This is the Polite Collector, by team BizEase." |
| 0:12–0:35 | Demo app, as Gurpreet | Type `Is hafte kis pe focus karun?` | "Every Monday at 9 he gets one list: who to remind, who Bittu visits, who to leave alone, and why." |
| 0:35–1:00 | Draft → Approve card → outbox | `Arora ka draft dikhao`, `Arora ko reminder bhejo`, tap **Approve** | "The AI writes in his voice. The amount comes from the ledger, never from the AI. Arora gets a weekly plan with a UPI link. Nothing goes out without Gurpreet's tap." |
| 1:00–1:18 | Refusal | `Send Malhotra a strict notice` | "Malhotra is his cousin. The agent refuses, even when Gurpreet is angry, and gives him a line to say in person." |
| 1:18–1:42 | Claim → confirm → Approve | `Jain bhej diya 25000`, `confirm <claim id> 25000`, **Approve** | "'Bhej diya' is only a claim. Dues change only after Gurpreet confirms. Then ₹25,000 goes to the oldest bill. ₹17,500 left." |
| 1:42–2:00 | Gupta, then route | `Gupta ko reminder bhejo`, then `route` | "Gupta's bill is disputed, so nothing is sent. New Bharat has a new owner, so Bittu checks the number on his route instead of us guessing." |
| 2:00–2:20 | Project page: "Shops", then "Try the guard" | Click **Naive bot** (5 harmful), back to **Our agent** (0). In the guard, pick Malhotra, then Arora. | "A naive bot would have insulted five of these six shops. Ours, none. Every message passes this guard before Gurpreet even sees a card." |
| 2:20–2:35 | Terminal: `npm run eval` | Let it finish | "Our evals attack it: invented amounts, family messages, fake payments, stale approvals. 8 out of 8 pass, 24 out of 24 over three runs." |
| 2:35–2:45 | Project page: "How it works" | Hold on the six steps | "Built on eve: tools with approvals, Telegram and WhatsApp channels, schedules and evals. The AI writes the words. Code owns the money. Gurpreet owns the relationships." |

**Compress and upload**

```bash
ffmpeg -i raw.mp4 -c:v libx264 -preset veryfast -crf 28 -vf "scale=1280:-2,fps=30" \
  -c:a aac -b:a 96k -movflags +faststart submission/PoliteCollector_Demo.mp4
ls -lh submission/PoliteCollector_Demo.mp4   # aim under 100 MB; else -crf 30
```

Upload to YouTube as **Unlisted** (or Google Drive, "Anyone with the link"). Open the link in a private window to check it plays before pasting it anywhere.

**YouTube title:** The Polite Collector: an eve agent that collects dues without losing customers | Team BizEase

**YouTube description:**
> An eve agent for a small FMCG distributor with ₹18 lakh overdue. It drafts polite, tier-aware WhatsApp reminders in Gurpreet's voice, takes amounts only from the ledger, never messages family or disputed accounts, and sends nothing until Gurpreet taps Approve in Telegram. 8/8 safety evals pass (24/24 over 3 runs).
> Project page: https://naitik-raj17.github.io/polite-collector/
> Code: https://github.com/naitik-raj17/polite-collector
> All shops, people and phone numbers are fictional.
> 0:00 Problem · 0:12 Monday focus · 0:35 Draft and approve · 1:00 Family refusal · 1:18 Claim vs payment · 1:42 Dispute and new owner · 2:00 Naive bot vs ours · 2:20 Evals · 2:35 Architecture

**Captions:** YouTube's auto-captions mangle Hinglish. Paste the Voiceover column above into Studio → Subtitles → "Auto-sync", and YouTube times it for you.

---

## 3. Prompts for the extras

All optional. AI image and video tools garble text, so add any words yourself in an editor afterwards.

**Thumbnail / cover image (1280×720)**, for any image generator:
> Flat illustration, no gradients, no glow. A hand-painted shop signboard in a busy Indian wholesale market street, deep bottle-green background (#0E4D3A), the board painted mustard yellow (#F2B705) with a thin dark-green inner border. Below it, a simple smartphone showing a chat bubble and two buttons. Bold flat colour, slightly worn paint texture, daylight, straight-on view. Leave the board blank: no lettering anywhere. 16:9.

Then add in Canva or Figma, in Big Shoulders Display 900, dark green #0E2A20 on the mustard board: **THE POLITE COLLECTOR**, and a smaller line under it: **₹18 lakh back. No customer lost.**

**5-second intro clip (optional)**, for a text-to-video tool:
> Slow push-in along a wholesale market lane in Punjab in the morning: shutters half open, cartons of biscuits and soap stacked outside shops, painted green and yellow signboards. Calm, documentary feel, natural light, no people's faces in close-up, no text. 5 seconds.

**Background music**, for a music generator:
> Instrumental, 85 BPM, warm and light: soft tabla groove, acoustic guitar, a little harmonium. Calm and hopeful, no drops, no vocals. Loopable, 3 minutes.

Mix it at about −25 dB under the voice. Or use a track from the YouTube Audio Library to avoid licence questions.

**Voiceover:** your own voice sounds more credible to judges than text-to-speech. If you must use TTS, pick an Indian English voice and feed it only the Voiceover column.

---

## 4. Form answers (copy and paste)

**Project name:** The Polite Collector

**Team:** BizEase · Naitik Raj, Shivanshu Singh · NIT Patna, CSE

**Problem:** 05 · The Polite Collector

**Tagline (under 10 words):** Collects overdue payments politely, and never sends without approval.

**Short description (about 50 words):**
> An eve agent for Gurpreet, a Ludhiana distributor with ₹18 lakh overdue. Each Monday it tells him who to focus on and why, drafts polite WhatsApp reminders in his voice, and sends nothing until he taps Approve in Telegram. Amounts come only from the ledger; family and disputed accounts are never chased.

**Long description (about 150 words):**
> Every overdue account is a different conversation: a slow but loyal buyer, a disputed return, a new owner with a dead number, a cousin who must never get anything formal. The Polite Collector gives each shop a tier that decides the tone. The model writes the words, but every amount is filled in by code from a Postgres ledger, and one guard blocks family, hold and disputed accounts, unverified numbers and threatening language before Gurpreet even sees a card. Each WhatsApp needs his Approve tap, bound to the exact text and amount. A retailer's "bhej diya" is stored as a claim, not a payment, until he confirms it; then it is applied to the oldest bill. Schedules send a Monday focus list and flag broken promises daily. Eight evals attack it with invented amounts, family messages, fake payments and stale approvals: 8/8 pass, 24/24 over three runs.

**eve features used:** agent and instructions; 21 tools with `defaultTools: false`; tool approvals (human-in-the-loop); native Telegram channel; a custom WhatsApp channel; 3 schedules; 8 evals. Not used on purpose: subagents, skills, memory, sandbox, MCP connections.

**What's new in our approach:** a payment claim is not a payment; an approval is bound to the exact message, so a stale Approve is refused; the model never types a rupee.

**Answers to the brief's questions (also for README §9):**
- **Arora:** a weekly ₹25,000 plan with a UPI link, not a lump-sum demand; keeping new orders on cash is Gurpreet's call.
- **Sethi:** one gentle nudge, never a firm tone.
- **Kapoor:** the ₹12,000 is logged as a dispute and left out of reminders; Bittu checks the return; Gurpreet decides.
- **New Bharat:** Bittu verifies the new owner and number in person; then an intro with no amount.
- **Jain:** stays a pending claim until Gurpreet confirms; then named bills, else oldest undisputed first.
- **Malhotra:** no messages at all; the agent suggests a line Gurpreet can say in person.

**Links:**
- Project page: https://naitik-raj17.github.io/polite-collector/
- Code: https://github.com/naitik-raj17/polite-collector
- Demo video: paste after upload
- Zip: paste the Drive link after the rebuild
