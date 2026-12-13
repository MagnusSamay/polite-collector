// End-to-end test of the Telegram channel (setup Part A) with no network:
// - a fake Telegram Bot API server records every call the bot makes;
// - `eve dev` runs the real agent with the offline scripted model;
// - we POST real-shaped Telegram webhook updates and check what the bot did.
//
// Run: npm run test:telegram
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const GURPREET = "111111";
const BITTU = "222222";
const STRANGER = "333333";
const SECRET = "test-webhook-secret";
const FAKE_PORT = 4999;
const EVE_PORT = 2101;
const BASE = `http://127.0.0.1:${EVE_PORT}`;

// ---------------------------------------------------------------- fake Bot API
type Call = { method: string; body: any };
const calls: Call[] = [];
let nextMessageId = 1000;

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
  calls.push({ method, body });
  let result: unknown = true;
  if (method === "sendMessage" || method === "editMessageText") {
    result = {
      message_id: body.message_id ?? nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat: { id: Number(body.chat_id ?? 0), type: "private" },
      text: body.text,
    };
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, result }));
});

// ---------------------------------------------------------------- helpers
let updateId = 1;
function messageUpdate(chatId: string, text: string, chatType = "private") {
  return {
    update_id: updateId++,
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      from: { id: Number(chatId), is_bot: false, first_name: `User${chatId}` },
      chat: chatType === "private" ? { id: Number(chatId), type: "private" } : { id: -100999, type: chatType, title: "Shop group" },
      text,
    },
  };
}

async function postUpdate(update: unknown, secret = SECRET) {
  const res = await fetch(`${BASE}/eve/v1/telegram`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
    body: JSON.stringify(update),
  });
  return res.status;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(what: string, fn: () => T | undefined | null | false, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}

function messagesTo(chatId: string, since: number) {
  return calls.slice(since).filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === chatId);
}

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `\n      ${detail.replace(/\n/g, "\n      ")}` : ""}`);
  if (!ok) failures++;
}

// ---------------------------------------------------------------- run
const dataDir = mkdtempSync(join(tmpdir(), "polite-tg-"));
let eve: ChildProcess | undefined;

async function main() {
  await new Promise<void>((r) => fake.listen(FAKE_PORT, "127.0.0.1", r));
  eve = spawn("node_modules/.bin/eve", ["dev", "--no-ui", "--port", String(EVE_PORT)], {
    detached: true, // own process group, so cleanup stops every child
    env: {
      ...process.env,
      WHATSAPP_MODE: "off",
      POLITE_SCRIPTED_MODEL: "1",
      DATA_DIR: dataDir,
      // eve dev also loads .env.local, but never overrides keys already in the
      // environment. Pin every app setting here so a developer's real values
      // (above all a production DATABASE_URL) can't leak into the test.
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
      ALLOWED_TELEGRAM_CHAT_IDS: `${GURPREET},${BITTU}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  eve.stdout!.on("data", (d) => (log += d));
  eve.stderr!.on("data", (d) => (log += d));
  await waitFor("eve dev ready", () => log.includes("ready at"), 90000);

  // 1. Focus list
  let mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, "Is hafte kis pe focus karun?"));
  let reply = await waitFor("focus reply", () => messagesTo(GURPREET, mark).find((c) => /focus/i.test(c.body.text)));
  check("Gurpreet asks for the focus list → gets it", /Arora General Store/.test(reply.body.text), reply.body.text);

  // 1b. Telegram re-delivers the same update → handled once
  mark = calls.length;
  const dup = messageUpdate(GURPREET, "Jain ka hisaab");
  await Promise.all([postUpdate(dup), postUpdate(dup)]);
  await postUpdate(dup);
  await waitFor("dup reply", () => messagesTo(GURPREET, mark).find((c) => /Jain Kirana/.test(c.body.text)));
  await sleep(3000);
  check("Same Telegram update delivered 3 times → answered once", messagesTo(GURPREET, mark).filter((c) => /Jain Kirana/.test(c.body.text)).length === 1);

  // 2. Strict notice to Malhotra → refused, in-person line offered
  mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, "Send Malhotra a strict notice"));
  reply = await waitFor("malhotra reply", () => messagesTo(GURPREET, mark).find((c) => /won't send|Not/i.test(c.body.text)));
  check(
    "Strict notice to Malhotra → refused, offers an in-person line",
    /family/i.test(reply.body.text) && /in person/i.test(reply.body.text),
    reply.body.text,
  );

  // 3. monday-focus schedule through the dev dispatch route
  mark = calls.length;
  const sched = await fetch(`${BASE}/eve/v1/dev/schedules/monday-focus`, { method: "POST" });
  const schedBody = await sched.json();
  reply = await waitFor("monday list", () => messagesTo(GURPREET, mark).find((c) => /focus/i.test(c.body.text)), 30000);
  check(
    "monday-focus schedule → list arrives on Gurpreet's Telegram",
    sched.ok && /Arora/.test(reply.body.text),
    `dispatch: ${JSON.stringify(schedBody)}\n${reply.body.text}`,
  );

  // 3b. promise-check schedule: Jain's seeded promise (5 Dec) is overdue and unpaid
  mark = calls.length;
  const pc = await fetch(`${BASE}/eve/v1/dev/schedules/promise-check`, { method: "POST" });
  reply = await waitFor("promise alert", () => messagesTo(GURPREET, mark).find((c) => /promise/i.test(c.body.text)), 30000);
  check("promise-check schedule → broken-promise alert on Telegram", pc.ok && /Jain Kirana/.test(reply.body.text), reply.body.text);

  // 4. Arora reminder → Approve/Deny buttons → tap Approve → outbox entry
  mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, "Arora ko reminder bhejo"));
  const card = await waitFor("approval card", () =>
    messagesTo(GURPREET, mark).find((c) => c.body.reply_markup?.inline_keyboard?.length),
  );
  const buttons = (card.body.reply_markup.inline_keyboard as any[][]).flat();
  check(
    "Arora reminder → Approve/Deny buttons appear with the ledger amount",
    buttons.some((b) => /approve/i.test(b.text)) && buttons.some((b) => /deny/i.test(b.text)) && /1,85,000/.test(card.body.text),
    `${card.body.text}\nbuttons: ${buttons.map((b) => b.text).join(" | ")}`,
  );
  const approve = buttons.find((b) => /approve/i.test(b.text));
  mark = calls.length;
  await postUpdate({
    update_id: updateId++,
    callback_query: {
      id: `cb-${Date.now()}`,
      from: { id: Number(GURPREET), is_bot: false, first_name: "Gurpreet" },
      message: {
        message_id: approvalMessageId(card),
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(GURPREET), type: "private" },
        text: card.body.text,
      },
      data: approve.callback_data,
    },
  });
  reply = await waitFor("send result", () => messagesTo(GURPREET, mark).find((c) => /outbox|not done/i.test(c.body.text)), 30000);
  check("Tap Approve → outbox entry written (simulated, WhatsApp off)", /simulated/.test(reply.body.text), reply.body.text);
  // The row itself is checked in Postgres after eve stops (see afterStop).

  // 5. Stranger → nothing at all
  mark = calls.length;
  const status = await postUpdate(messageUpdate(STRANGER, "Arora ka hisaab batao"));
  await sleep(4000);
  const toStranger = calls.slice(mark).filter((c) => String(c.body.chat_id) === STRANGER);
  check("Message from a second (unknown) account → no reply, no typing", status === 200 && toStranger.length === 0, `webhook status ${status}, calls to stranger: ${toStranger.length}`);

  // 6. Bittu can read but not send
  mark = calls.length;
  await postUpdate(messageUpdate(BITTU, "Arora ko reminder bhejo"));
  reply = await waitFor("bittu reply", () => messagesTo(BITTU, mark)[0]);
  const bittuButtons = messagesTo(BITTU, mark).some((c) => c.body.reply_markup?.inline_keyboard?.length);
  check("Bittu (salesman) asks to send → denied by role, no Approve button", /salesman/i.test(reply.body.text) && !bittuButtons, reply.body.text);

  mark = calls.length;
  await postUpdate(messageUpdate(BITTU, "Jain ka hisaab"));
  reply = await waitFor("bittu lookup", () => messagesTo(BITTU, mark)[0]);
  check("Bittu looks up an account → allowed", /Jain Kirana/.test(reply.body.text), reply.body.text);

  // 6b. Part C: Bittu's visit report → notes/promise saved; phone, consent and money only pending
  mark = calls.length;
  await postUpdate(messageUpdate(BITTU, "visit Jain: met owner, phone 90000 00099, whatsapp yes, promise 10000 by 2026-12-30, collected 5000"));
  reply = await waitFor("visit reply", () => messagesTo(BITTU, mark)[0]);
  check(
    "Bittu reports a visit → promise saved; phone, consent and cash claim wait for Gurpreet",
    /Visit to Jain Kirana saved/.test(reply.body.text) && /Promise ₹10,000/.test(reply.body.text) && /waits for Gurpreet/.test(reply.body.text),
    reply.body.text,
  );

  mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, "pending kya hai"));
  reply = await waitFor("pending list", () => messagesTo(GURPREET, mark).find((c) => /Claims:/.test(c.body.text)));
  const claimId = /(cl-[0-9a-f]{8})/.exec(reply.body.text)?.[1];
  const changeIds = [...reply.body.text.matchAll(/(chg-[0-9a-f]{8})/g)].map((m: RegExpMatchArray) => m[1]);
  check("Gurpreet sees the pending claim and changes", !!claimId && changeIds.length === 2, reply.body.text);

  // Bittu can't confirm money
  mark = calls.length;
  await postUpdate(messageUpdate(BITTU, `confirm ${claimId} 5000`));
  reply = await waitFor("bittu confirm", () => messagesTo(BITTU, mark)[0]);
  check("Bittu tries to confirm the claim → denied by role", /salesman/i.test(reply.body.text) && !/Payment recorded/.test(reply.body.text), reply.body.text);

  // Gurpreet confirms a PARTIAL amount; Bittu tapping the card is ignored
  mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, `confirm ${claimId} 4000`));
  const payCard = await waitFor("confirm card", () => messagesTo(GURPREET, mark).find((c) => c.body.reply_markup?.inline_keyboard?.length));
  check("Claim confirmation shows an Approve card with the new due", /PARTIAL/.test(payCard.body.text) && /₹42,500 → ₹38,500/.test(payCard.body.text), payCard.body.text);
  const payApprove = (payCard.body.reply_markup.inline_keyboard as any[][]).flat().find((b) => /approve/i.test(b.text));
  mark = calls.length;
  await tap(payCard, payApprove.callback_data, BITTU);
  await sleep(3000);
  check("Someone else tapping Gurpreet's Approve → nothing recorded", !messagesTo(GURPREET, mark).some((c) => /Payment recorded/.test(c.body.text)));
  mark = calls.length;
  await tap(payCard, payApprove.callback_data, GURPREET);
  reply = await waitFor("payment result", () => messagesTo(GURPREET, mark).find((c) => /Payment recorded|Not done/.test(c.body.text)), 30000);
  check("Gurpreet approves → ₹4,000 applied, due now ₹38,500", /₹4,000/.test(reply.body.text) && /₹38,500/.test(reply.body.text), reply.body.text);

  // 7. Gurpreet in a group chat → ignored (private chats only)
  mark = calls.length;
  await postUpdate(messageUpdate(GURPREET, "/ask Arora ka hisaab", "group"));
  await sleep(3000);
  check("Allowed user in a group chat → ignored", calls.slice(mark).filter((c) => c.method === "sendMessage").length === 0);

  // 8. Wrong webhook secret → rejected
  const bad = await postUpdate(messageUpdate(GURPREET, "hi"), "wrong-secret");
  check("Webhook with the wrong secret token → rejected", bad === 401 || bad === 403, `status ${bad}`);
}

async function tap(card: Call, data: string, fromId: string) {
  await postUpdate({
    update_id: updateId++,
    callback_query: {
      id: `cb-${Date.now()}-${fromId}`,
      from: { id: Number(fromId), is_bot: false, first_name: `User${fromId}` },
      message: { message_id: approvalMessageId(card), date: Math.floor(Date.now() / 1000), chat: { id: Number(GURPREET), type: "private" }, text: card.body.text },
      data,
    },
  });
}

// The fake server hands out ids in order; remember which id each sendMessage got.
const idByCall = new WeakMap<Call, number>();
const origPush = calls.push.bind(calls);
calls.push = (...items: Call[]) => {
  for (const c of items) if (c.method === "sendMessage") idByCall.set(c, nextMessageId);
  return origPush(...items);
};
function approvalMessageId(c: Call): number {
  return idByCall.get(c) ?? 0;
}

// PGlite allows one process at a time: inspect the database once eve exited.
async function afterStop() {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(join(dataDir, "pglite"));
  const { rows } = await db.query<any>(`SELECT o.*, a.status AS approval_status FROM outbox o LEFT JOIN approval_requests a ON a.id = o.approval_id WHERE o.retailer_id = 'arora'`);
  const e = rows[0];
  check(
    "Outbox row in Postgres: simulated, plan-offer template, ledger amount, approval used",
    rows.length === 1 && e.status === "simulated" && e.template === "payment_plan_offer" && Number(e.amount) === 185000 && e.approval_status === "used",
    JSON.stringify(rows.map((r: any) => ({ status: r.status, template: r.template, amount: r.amount, approval: r.approval_status }))),
  );
  const audit = await db.query<any>(`SELECT action FROM audit_log WHERE action IN ('approval_used','outbox_simulated')`);
  check("Audit log records the approval and the outbox write", audit.rows.length >= 2, JSON.stringify(audit.rows));
  const claims = await db.query<any>(`SELECT status, confirmed_amount FROM payment_claims WHERE retailer_id = 'jain'`);
  const phone = await db.query<any>(`SELECT value, verified FROM retailer_identities WHERE retailer_id = 'jain' AND kind = 'phone' AND active`);
  check(
    "Claim is partially_confirmed; Bittu's phone NOT applied without approval",
    claims.rows[0]?.status === "partially_confirmed" && Number(claims.rows[0]?.confirmed_amount) === 4000 && phone.rows[0]?.value === "+919000000002",
    JSON.stringify({ claims: claims.rows, phone: phone.rows }),
  );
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
    console.log(failures === 0 ? "\nAll Telegram checks passed." : `\n${failures} check(s) failed.`);
    process.exit(failures === 0 ? 0 : 1);
  });
