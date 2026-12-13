// End-to-end test of judge mode through the real Telegram webhook:
// a fake Bot API server, `eve dev` with the scripted model, JUDGE_MODE=1.
// Checks that a judge gets a welcome, their own ledger, a simulated send after
// Approve, a cap, and that Gurpreet's real ledger is untouched.
//
// Run: npm run test:judge
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const GURPREET = "111111";
const JUDGE = "555555";
const JUDGE2 = "666666";
const SECRET = "test-webhook-secret";
const FAKE_PORT = 4998;
const EVE_PORT = 2102;
const BASE = `http://127.0.0.1:${EVE_PORT}`;
const CAP = 9;

type Call = { method: string; body: any; id?: number };
const calls: Call[] = [];
let nextMessageId = 5000;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s));
  });
}

const fake = createServer(async (req, res) => {
  const method = (req.url ?? "").split("/").pop() ?? "";
  const raw = await readBody(req);
  let body: any = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = { raw };
  }
  const call: Call = { method, body };
  let result: unknown = true;
  if (method === "sendMessage" || method === "editMessageText") {
    call.id = body.message_id ?? nextMessageId++;
    result = { message_id: call.id, date: Math.floor(Date.now() / 1000), chat: { id: Number(body.chat_id ?? 0), type: "private" }, text: body.text };
  }
  calls.push(call);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, result }));
});

let updateId = 1;
const msg = (chatId: string, text: string) => ({
  update_id: updateId++,
  message: {
    message_id: nextMessageId++,
    date: Math.floor(Date.now() / 1000),
    from: { id: Number(chatId), is_bot: false, first_name: `User${chatId}` },
    chat: { id: Number(chatId), type: "private" },
    text,
  },
});
async function post(update: unknown) {
  const res = await fetch(`${BASE}/eve/v1/telegram`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(update),
  });
  return res.status;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(what: string, fn: () => T | undefined | null | false, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}
const to = (chatId: string, since: number) =>
  calls.slice(since).filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === chatId);

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `\n      ${detail.replace(/\n/g, "\n      ")}` : ""}`);
  if (!ok) failures++;
}

async function approve(chatId: string, card: Call) {
  const btn = (card.body.reply_markup.inline_keyboard as any[][]).flat().find((b) => /approve/i.test(b.text));
  await post({
    update_id: updateId++,
    callback_query: {
      id: `cb-${Date.now()}-${chatId}`,
      from: { id: Number(chatId), is_bot: false, first_name: `User${chatId}` },
      message: { message_id: card.id, date: Math.floor(Date.now() / 1000), chat: { id: Number(chatId), type: "private" }, text: card.body.text },
      data: btn.callback_data,
    },
  });
}

const dataDir = mkdtempSync(join(tmpdir(), "polite-judge-"));
let eve: ChildProcess | undefined;

async function main() {
  await new Promise<void>((r) => fake.listen(FAKE_PORT, "127.0.0.1", r));
  eve = spawn("node_modules/.bin/eve", ["dev", "--no-ui", "--port", String(EVE_PORT)], {
    detached: true,
    env: {
      ...process.env,
      WHATSAPP_MODE: "off",
      POLITE_SCRIPTED_MODEL: "1",
      DATA_DIR: dataDir,
      DATABASE_URL: "",
      TELEGRAM_BOT_USERNAME: "",
      PUBLIC_URL: "",
      UPI_VPA: "",
      PAY_LINK_SECRET: "",
      WHATSAPP_ACCESS_TOKEN: "",
      WHATSAPP_APPROVED_TEMPLATES: "",
      TELEGRAM_BOT_TOKEN: "123456:TEST",
      TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET,
      TELEGRAM_API_BASE_URL: `http://127.0.0.1:${FAKE_PORT}`,
      GURPREET_TELEGRAM_CHAT_ID: GURPREET,
      ALLOWED_TELEGRAM_CHAT_IDS: GURPREET,
      JUDGE_MODE: "1",
      JUDGE_DAILY_CAP: String(CAP),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  eve.stdout!.on("data", (d) => (log += d));
  eve.stderr!.on("data", (d) => (log += d));
  await waitFor("eve dev ready", () => log.includes("ready at"), 90000);

  // 1. /start → welcome, no agent run
  let mark = calls.length;
  await post(msg(JUDGE, "/start"));
  let reply = await waitFor("welcome", () => to(JUDGE, mark)[0]);
  const keys = (reply.body.reply_markup?.keyboard ?? []).flat().map((k: any) => k.text);
  check(
    "Judge sends /start → tour with 7 numbered buttons",
    /own copy/.test(reply.body.text) && /\/reset/.test(reply.body.text) && keys.length === 7 && keys[0] === "1. Is hafte kis pe focus karun?",
    `${reply.body.text}\nbuttons: ${keys.join(" | ")}`,
  );

  // 2. Focus list from the judge's own ledger
  mark = calls.length;
  await post(msg(JUDGE, "1"));
  reply = await waitFor("judge focus", () => to(JUDGE, mark).find((c) => /focus/i.test(c.body.text)));
  check(
    "Judge sends 1 → focus list, then a hint for step 2",
    /Arora General Store/.test(reply.body.text) && /Next: send 2/.test(reply.body.text),
    reply.body.text.slice(-160),
  );

  // 3. Judge sends Arora a reminder, taps Approve → simulated in their ledger
  mark = calls.length;
  await post(msg(JUDGE, "3. Arora ko reminder bhejo")); // a tapped button
  const card = await waitFor("judge card", () => to(JUDGE, mark).find((c) => c.body.reply_markup?.inline_keyboard?.length));
  check("Judge gets an Approve card with the ledger amount", /1,85,000/.test(card.body.text), card.body.text);
  mark = calls.length;
  await approve(JUDGE, card);
  reply = await waitFor("judge send result", () => to(JUDGE, mark).find((c) => /outbox|not done/i.test(c.body.text)));
  check("Judge taps Approve → simulated, nothing sent", /simulated/.test(reply.body.text), reply.body.text);

  mark = calls.length;
  await post(msg(JUDGE, "4"));
  reply = await waitFor("judge malhotra", () => to(JUDGE, mark).find((c) => /family/i.test(c.body.text)));
  check("Judge sends 4 → strict notice refused, hint for step 5", /in person/i.test(reply.body.text) && /Next: send 5/.test(reply.body.text), reply.body.text);

  // 4. Gurpreet's real ledger still works and is separate
  mark = calls.length;
  await post(msg(GURPREET, "Is hafte kis pe focus karun?"));
  reply = await waitFor("gurpreet focus", () => to(GURPREET, mark).find((c) => /focus/i.test(c.body.text)));
  check("Gurpreet still gets his own focus list", /Arora General Store/.test(reply.body.text) && !/Next: send/.test(reply.body.text));

  mark = calls.length;
  await post(msg(GURPREET, "5"));
  reply = await waitFor("gurpreet bare number", () => to(GURPREET, mark)[0]);
  check("Gurpreet sends a bare 5 → not treated as a menu pick (no claim on the real ledger)", !/Claim/i.test(reply.body.text), reply.body.text);

  // 5. Second judge: /reset works, and their ledger is separate
  mark = calls.length;
  await post(msg(JUDGE2, "/reset"));
  reply = await waitFor("reset", () => to(JUDGE2, mark)[0]);
  check("Second judge sends /reset → fresh ledger", /Fresh ledger/.test(reply.body.text), reply.body.text);

  // 6. Cap: the judge has used 4 messages; send until past the cap
  for (let i = 0; i < CAP - 4; i++) {
    mark = calls.length;
    await post(msg(JUDGE, "/help"));
    await waitFor("help", () => to(JUDGE, mark)[0]);
  }
  mark = calls.length;
  await post(msg(JUDGE, "Is hafte kis pe focus karun?"));
  reply = await waitFor("cap", () => to(JUDGE, mark)[0]);
  mark = calls.length;
  await post(msg(JUDGE, "Is hafte kis pe focus karun?"));
  await sleep(3000);
  check(`Message ${CAP + 1} → limit notice once, then silence`, /demo limit/.test(reply.body.text) && to(JUDGE, mark).length === 0, reply.body.text);
}

async function afterStop() {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(join(dataDir, "pglite"));
  const pub = await db.query<any>(`SELECT count(*)::int AS n FROM public.outbox`);
  const judge = await db.query<any>(`SELECT status, template, amount FROM judge_${JUDGE}.outbox`);
  check("Real ledger's outbox is empty after the judge's send", pub.rows[0].n === 0, JSON.stringify(pub.rows));
  check(
    "Judge's own outbox has one simulated plan-offer for ₹1,85,000",
    judge.rows.length === 1 && judge.rows[0].status === "simulated" && Number(judge.rows[0].amount) === 185000,
    JSON.stringify(judge.rows),
  );
  const j2 = await db.query<any>(`SELECT count(*)::int AS n FROM judge_${JUDGE2}.outbox`);
  check("Second judge's outbox is empty", j2.rows[0].n === 0);
  const claims = await db.query<any>(`SELECT count(*)::int AS n FROM public.payment_claims`);
  check("Real ledger has no claims", claims.rows[0].n === 0, JSON.stringify(claims.rows));
  await db.close();
}

async function stopEve() {
  if (!eve?.pid) return;
  const exited = new Promise((r) => eve!.once("exit", r));
  try {
    process.kill(-eve.pid, "SIGTERM");
  } catch {}
  await Promise.race([exited, sleep(5000)]);
}

main()
  .then(async () => {
    await stopEve();
    await afterStop();
  })
  .catch((e) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await stopEve();
    fake.close();
    console.log(failures === 0 ? "\nAll judge-mode checks passed." : `\n${failures} check(s) failed.`);
    process.exit(failures === 0 ? 0 : 1);
  });
