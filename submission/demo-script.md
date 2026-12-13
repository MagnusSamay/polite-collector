# Demo video script (2:45)

**Before recording**
- `rm -rf .data/demo && npm run demo`, then open `http://localhost:2000/eve/v1/demo`. This gives a fresh ledger with the fictional `+91 90000 000xx` numbers, WhatsApp off and no keys.
- Or use the real Telegram bot (needs `.env.local`). **Never show `.env.local`, tokens or a real phone number.**
- Hide the bookmarks bar, turn off notifications, and zoom the browser to 125%.
- Keep `submission/PoliteCollector_Pitch.pdf` open for the title, proof and architecture slides.

| Time | Show | Type / click | Say (simple English) |
|---|---|---|---|
| 0:00–0:15 | Slide 1, then slide 2 | | "Gurpreet has ₹18 lakh stuck with 40 shops. He hates chasing. Meet the Polite Collector, by team BizEase." |
| 0:15–0:40 | Demo chat as Gurpreet | `Is hafte kis pe focus karun?` | "Every Monday at 9 he gets one list: who to remind, who Bittu visits, who to leave alone, and why." |
| 0:40–1:05 | Draft, then the Approve card, then the outbox panel | `Arora ka draft dikhao`, then `Arora ko reminder bhejo`, then tap **Approve** | "The AI writes in his voice. The amount, ₹1,85,000, comes from the ledger, never from the AI. A weekly plan, with a UPI link. Nothing goes out without his tap." |
| 1:05–1:25 | Refusal | `Send Malhotra a strict notice` | "Malhotra is his cousin. The agent refuses, even when Gurpreet is angry, and gives him a line to say in person." |
| 1:25–1:50 | Claim, then confirm card, then Approve | `Jain bhej diya 25000`, then `confirm <claim id> 25000`, then tap **Approve** | "'Bhej diya' is only a claim. Dues don't change until Gurpreet checks the bank and approves. Then ₹25,000 goes to the oldest bill. ₹17,500 left." |
| 1:50–2:10 | Gupta and New Bharat | `Gupta ko reminder bhejo`, then `route` | "Gupta's bill is disputed, so nothing is sent. New Bharat has a new owner, so Bittu verifies the number on his route instead of us guessing." |
| 2:10–2:30 | Terminal running `npm run eval`, then slide 7 (Proof) | | "Our evals attack it: wrong amounts, family messages, fake payments, stale approvals. 8 out of 8 pass, 24 out of 24 over three runs." |
| 2:30–2:45 | Slide 8 (Architecture) | | "Built on eve: tools with approvals, Telegram and WhatsApp channels, schedules, and evals. AI writes the words; code owns the money." |

**After recording:** save the file as `raw.mp4` in the project root and run:

```bash
ffmpeg -i raw.mp4 -c:v libx264 -preset veryfast -crf 28 -vf "scale=1280:-2,fps=30" \
  -c:a aac -b:a 96k -movflags +faststart submission/PoliteCollector_Demo.mp4
ls -lh submission/PoliteCollector_Demo.mp4   # must be under 100M; if not, use -crf 30
```

Screenshots for the report (one frame per demo moment):

```bash
mkdir -p submission/shots
for t in 00:00:30 00:00:55 00:01:15 00:01:40; do ffmpeg -loglevel error -ss $t -i raw.mp4 -frames:v 1 "submission/shots/shot-${t//:/}.png"; done
```
