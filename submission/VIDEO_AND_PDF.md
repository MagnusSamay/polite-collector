# Demo video and PDFs: what to make, and prompts to make them

Written 13 Dec 2026, after judge mode, the guided tour and the project page went live. Facts below are checked against the repo. Where an older file disagrees, this file is newer.

**What changed since the PDFs and `demo-script.md` were made**
- Judges can try the agent live: https://t.me/polite_collector_bot?start=judge (own demo ledger per chat, 7-step numbered tour, WhatsApp always off, `/reset`, 40 messages a day).
- Project page: https://naitik-raj17.github.io/polite-collector/ (chat replay, naive bot vs ours, guard tester, your own ledger, onboarding preview, links).
- Agent deployed on Vercel with a Neon Postgres ledger: https://polite-collector.vercel.app
- Tests: **40 unit tests** (was 27) + Telegram, judge-mode and WhatsApp end-to-end + **8/8 evals** (24/24 over 3 runs). The PDFs and `README.md` line 133 still say 27.

---

## 1. Demo video

**Specs:** 2:30 to 3:00 · 1920×1080, 30 fps · your own voice · captions from the script · YouTube **Unlisted** (or Drive, "anyone with the link") · under 100 MB after `ffmpeg` (command in `KIT.md`).

**Record two screens:** the browser (project page) and Telegram Desktop or a phone mirror, logged in to your **second account** (the judge view). Your own account is Gurpreet's real ledger; don't show it, and never show `.env.local`, tokens or real phone numbers.

**Before recording:** send `/reset` from the judge account so the ledger is fresh. Do one dry run of the tour.

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00–0:15 | Project page, signboard | Slow scroll to the stats | "Gurpreet distributes biscuits and soap to 120 shops in Ludhiana. ₹18 lakh is overdue, and many who owe him are old friends. This is the Polite Collector, by team BizEase." |
| 0:15–0:25 | Page → "Try it live" | Scan the QR or click the button | "You can try it yourself on Telegram right now. Every judge gets their own copy of the ledger." |
| 0:25–0:40 | Telegram (judge) | Send `/start`, show the 7 buttons | "A seven-step tour. Tap a button or send its number." |
| 0:40–0:55 | Telegram | Send `1` | "Monday focus: who to chase this week and why, with the amounts from the ledger." |
| 0:55–1:20 | Telegram | `2`, then `3`, tap **Approve** | "The AI writes in Gurpreet's voice: polite, with a weekly plan for Arora. Nothing goes out until he taps Approve, and the amount is filled in by code, never by the AI." |
| 1:20–1:35 | Telegram | `4` | "Asked for a strict notice to his cousin, it refuses, and suggests a line to say in person." |
| 1:35–1:55 | Telegram | `5`, then `6` | "'Bhej diya' is only a claim until Gurpreet checks the bank. Gupta's bill is disputed, so it's blocked." |
| 1:55–2:15 | Page → "Shops", then "Try the guard" | Click **Naive bot** (5), then **Our agent** (0); in the guard pick Malhotra | "A naive bot would have insulted five of six shops. Every message passes this guard first." |
| 2:15–2:30 | Page → "Try it with your own ledger" | Change a tier to `family`, watch it turn Blocked | "Bring your own ledger, and the same rules run on it." |
| 2:30–2:45 | Terminal | `npm run eval` finishing | "Eight attacks on the agent: invented amounts, family messages, fake payments, stale approvals. All blocked, three runs in a row." |
| 2:45–3:00 | Page → "How it works" | Hold on the six steps | "Built on eve: tools with approvals, Telegram and WhatsApp channels, schedules and evals. The AI writes the words. Code owns the money. Gurpreet owns the relationships." |

**YouTube title:** The Polite Collector: an eve agent that collects dues without losing customers | Team BizEase

**Description:** use the one in `KIT.md` §2, and add: "Try it live: https://t.me/polite_collector_bot?start=judge". Update the chapter times to the table above.

---

## 2. Report PDF (`PoliteCollector_Report.pdf`, built from `report.md`)

Keep it 8–9 pages. Changes needed:

1. **Top link table:** fill `VIDEO_LINK_HERE`; replace `DRIVE_LINK_HERE` with the Drive link to the zip, or with https://github.com/naitik-raj17/polite-collector/raw/main/submission/polite-collector.zip. Add rows: **Project page** (github.io) and **Try it live** (t.me link).
2. **§1 What it does:** add "Judge mode (try it live)": own ledger per Telegram chat in its own Postgres schema, guided 7-step tour, WhatsApp always off, `/reset`, daily cap.
3. **§3 eve features:** Telegram channel row: "also serves judges, each on their own ledger". Mention the Neon Postgres ledger on Vercel.
4. **§4 Safety design:** add "A judge can never reach the real ledger: every query in a judge's call runs with `search_path` set to their schema only; an Approve tap only counts on its own ledger."
5. **§6 Env vars:** add the "Judge mode" row: `JUDGE_MODE`, `JUDGE_DAILY_CAP`.
6. **§8 Evals:** "Plus 40 unit tests … and end-to-end Telegram, judge-mode and WhatsApp tests against fake APIs."
7. **§9 Limits:** keep; add "Judge mode uses the scripted model in production, so judges' replies are deterministic, not LLM-written."
8. Rebuild with the commands in `KIT.md` §1, then check page breaks.

Also fix the same "27" in `README.md` (line 133).

## 3. Pitch deck (`PoliteCollector_Pitch.pdf` / `.pptx`, from `deck.md`)

- **Proof slide:** 27 → **40** unit tests; add "+ judge-mode end-to-end".
- **Demo flow slide:** lead with "Try it live" and the QR code (`https://t.me/polite_collector_bot?start=judge`).
- **New slide after Demo flow, "Try it yourself":** the QR code, the 7 tour steps in one line each, and "your own ledger · WhatsApp off · /reset".
- **Thank-you slide:** project page URL, bot link, GitHub.
- Keep the Bazaar Signboard look if you restyle: deep green `#0E4D3A`, mustard `#F2B705`, cream `#FFF4D6`, Big Shoulders Display + Archivo.

---

## 4. Prompts

### A. Update the report and deck (for Claude Code or another coding agent, in this repo)

```
In the polite-collector repo, update the submission documents. Change only what's listed; keep every other word and number.

Facts (verified, use exactly):
- Project page: https://naitik-raj17.github.io/polite-collector/
- Try it live: https://t.me/polite_collector_bot?start=judge
- Agent on Vercel: https://polite-collector.vercel.app (Neon Postgres ledger)
- Demo video: <PASTE VIDEO URL>
- Zip: https://github.com/naitik-raj17/polite-collector/raw/main/submission/polite-collector.zip
- Tests: 40 unit tests; end-to-end Telegram, judge-mode and WhatsApp tests; 8/8 evals (24/24 over 3 repeats)
- Judge mode: JUDGE_MODE=1; each judge chat gets its own demo ledger in a Postgres schema judge_<chatId>; every query in a judge's call runs with search_path set to that schema only; WhatsApp is always off for judges; an Approve tap only counts on its own ledger; /start shows a 7-step numbered tour (tap a button or send the number, each reply ends with the next step); /reset reseeds; JUDGE_DAILY_CAP (default 40) messages a day.

Tasks:
1. submission/report.md: apply the 8 changes listed in submission/VIDEO_AND_PDF.md §2.
2. README.md line 133: 27 → 40 unit tests, and add judge-mode end-to-end.
3. submission/deck.md: apply submission/VIDEO_AND_PDF.md §3.
4. Rebuild PoliteCollector_Report.pdf with the commands in submission/KIT.md §1, render pages 1 and the evals page to PNG, and check nothing is cut off.
5. Rebuild submission/polite-collector.zip with the git archive command in KIT.md after committing.
Report what changed, page count, and anything you couldn't verify. Don't invent numbers.
```

### B. Edit the video with an AI editor (Descript, CapCut or similar)

```
I'm uploading a raw screen recording (about 3 minutes) of a hackathon demo, plus its script. Edit it into a clean 2:30–3:00 demo:
- Cut pauses longer than 1 second, retakes and mouse fumbling; keep every on-screen result fully visible for at least 2 seconds.
- Add burned-in captions from my script (Indian English and Hinglish; keep Hinglish words as written, like "bhej diya" and "Is hafte kis pe focus karun?").
- Add a 2-second title card: "THE POLITE COLLECTOR" with "Team BizEase · EVE Agents Hackathon", dark green #0E4D3A background, mustard #F2B705 text.
- Zoom in gently (110–125%) when the Approve button, the refusal message and the "Naive bot 5 → Our agent 0" counter appear.
- Background music at about −25 dB under the voice, fading out at the end.
- End card for 4 seconds: "Try it live: t.me/polite_collector_bot" and "naitik-raj17.github.io/polite-collector".
- Don't add any claims, numbers or text beyond the script.
Export 1080p, 30 fps, MP4.
```

### C. Thumbnail, intro clip, music

Use the prompts in `KIT.md` §3; they still apply.
