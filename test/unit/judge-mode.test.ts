// Judge mode: each judge's Telegram chat gets its own demo ledger (a Postgres
// schema). These tests check that nothing a judge does can reach the real
// ledger, another judge's ledger, or real WhatsApp.
// Run: npm run test:unit
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";

process.env.DATA_DIR = "memory";
process.env.DATABASE_URL = "";
process.env.WHATSAPP_MODE = "off";
process.env.GURPREET_TELEGRAM_CHAT_ID = "111";
process.env.ALLOWED_TELEGRAM_CHAT_IDS = "111,222";
process.env.JUDGE_MODE = "1";

const { closeDb, q, qPublic, tx, resetTenant } = await import("../../agent/lib/db");
const { consumeApproval, recordApproval, callerMayRequest } = await import("../../agent/lib/approvals");
const { prepare, enqueue } = await import("../../agent/lib/outbox");
const { requireRole, roleForTelegramChat, roleOf } = await import("../../agent/lib/roles");
const { runInTenant, judgeSchema, currentTenant } = await import("../../agent/lib/tenant");
const { env } = await import("../../agent/lib/env");

const tg = (chatId: string) => ({
  authenticator: "telegram-webhook",
  principalId: `telegram:${chatId}`,
  principalType: "user",
  attributes: { chat_id: chatId, user_id: chatId, chat_type: "private" },
});
const GURPREET = tg("111");
const JUDGE_A = tg("900001");
const JUDGE_B = tg("900002");
let seq = 0;
const ctxFor = (session: unknown, responder: unknown) => ({
  session: { id: `j-${++seq}`, auth: { current: session } },
  callId: `jc-${seq}`,
  toolName: "send_reminder",
  approval: { responder },
});

/** What one ledger looks like, read with that caller's tenant bound. */
async function notesOf(schema: string | null) {
  return runInTenant(schema, async () => (await q<{ notes: string }>(`SELECT notes FROM retailers WHERE id = 'arora'`))[0]?.notes);
}

after(closeDb);

describe("judge roles", () => {
  test("strangers are judges only with JUDGE_MODE=1; Gurpreet and Bittu keep their roles", () => {
    assert.equal(roleForTelegramChat("111"), "owner");
    assert.equal(roleForTelegramChat("222"), "salesman");
    assert.equal(roleForTelegramChat("900001"), "judge");
    process.env.JUDGE_MODE = "";
    assert.equal(roleForTelegramChat("900001"), "none");
    process.env.JUDGE_MODE = "1";
  });

  test("schema names come only from numeric private chat ids", () => {
    assert.equal(judgeSchema("900001"), "judge_900001");
    assert.throws(() => judgeSchema("-100123"));
    assert.throws(() => judgeSchema("1; DROP SCHEMA public"));
  });
});

describe("judge ledger isolation", () => {
  test("a judge's tool call works on their own ledger only", async () => {
    await runInTenant(null, async () => {
      requireRole({ session: { auth: { current: JUDGE_A } } }, "get_account");
      assert.equal(currentTenant(), "judge_900001");
      await q(`UPDATE retailers SET notes = 'touched by judge A' WHERE id = 'arora'`);
    });
    assert.equal(await notesOf("judge_900001"), "touched by judge A");
    assert.notEqual(await notesOf(null), "touched by judge A", "real ledger unchanged");
    assert.notEqual(await notesOf("judge_900002"), "touched by judge A", "other judge unchanged");
  });

  test("Gurpreet's own calls stay on the real ledger", async () => {
    await runInTenant("judge_900001", async () => {
      requireRole({ session: { auth: { current: GURPREET } } }, "get_account");
      assert.equal(currentTenant(), null);
    });
  });

  test("an approved send in a judge ledger is simulated there and never touches the real outbox", async () => {
    const before = (await qPublic<{ n: number }>(`SELECT count(*)::int AS n FROM outbox`))[0].n;
    process.env.WHATSAPP_MODE = "live"; // even with live sends configured
    try {
      await runInTenant(null, async () => {
        const ctx = ctxFor(JUDGE_A, JUDGE_A);
        assert.equal(callerMayRequest(ctx, "send_reminder"), null);
        assert.equal(env.whatsappMode(), "off");
        const p = await prepare("arora", "reminder", undefined);
        assert.ok(!("refused" in p), JSON.stringify(p));
        await recordApproval(ctx as never, { retailerId: "arora", fingerprint: p.fingerprint, payload: {}, prompt: "x" });
        requireRole(ctx, "send_reminder");
        const entry = await tx(async (t) => enqueue(t, p, await consumeApproval(t, ctx, p.fingerprint), { id: "telegram:900001", role: "owner" }));
        assert.equal(entry.status, "simulated");
      });
    } finally {
      process.env.WHATSAPP_MODE = "off";
    }
    const after = (await qPublic<{ n: number }>(`SELECT count(*)::int AS n FROM outbox`))[0].n;
    assert.equal(after, before, "real outbox unchanged");
    const judgeRows = await runInTenant("judge_900001", () => q(`SELECT status FROM outbox WHERE retailer_id = 'arora'`));
    assert.equal(judgeRows.length, 1);
  });

  test("a tap from another ledger can't approve", async () => {
    await runInTenant(null, async () => {
      const ctx = ctxFor(JUDGE_A, JUDGE_B);
      requireRole(ctx, "send_reminder");
      const p2 = await prepare("sharma", "reminder", undefined);
      assert.ok(!("refused" in p2));
      await recordApproval(ctx as never, { retailerId: "sharma", fingerprint: p2.fingerprint, payload: {}, prompt: "x" });
      await assert.rejects(tx((t) => consumeApproval(t, ctx, p2.fingerprint)), /different ledger/);
    });
    await runInTenant(null, async () => {
      const ctx = ctxFor(GURPREET, JUDGE_A);
      requireRole(ctx, "send_reminder");
      await assert.rejects(tx((t) => consumeApproval(t, ctx, "x")), /different ledger/);
    });
  });

  test("/reset gives a judge a fresh ledger", async () => {
    await resetTenant("judge_900001");
    assert.notEqual(await notesOf("judge_900001"), "touched by judge A");
    const rows = await runInTenant("judge_900001", () => q(`SELECT count(*)::int AS n FROM outbox`));
    assert.equal(rows[0].n, 0);
    const shops = await runInTenant("judge_900001", () => q(`SELECT count(*)::int AS n FROM retailers`));
    assert.equal(shops[0].n, 6);
  });

  test("roleOf treats a judge as none once JUDGE_MODE is switched off", () => {
    process.env.JUDGE_MODE = "";
    assert.equal(roleOf(JUDGE_A), "none");
    process.env.JUDGE_MODE = "1";
  });
});

describe("judge tour menu", async () => {
  const { menuPick, nextHint, JUDGE_MENU } = await import("../../agent/lib/judge-menu");
  test("a bare number or a tapped button picks a step", () => {
    assert.deepEqual(menuPick("3"), { step: 3, line: "Arora ko reminder bhejo" });
    assert.deepEqual(menuPick(" 5. Jain bhej diya 25000 "), { step: 5, line: "Jain bhej diya 25000" });
  });
  test("anything else is left alone", () => {
    assert.equal(menuPick("0"), null);
    assert.equal(menuPick(String(JUDGE_MENU.length + 1)), null);
    assert.equal(menuPick("5. Jain bhej diya 99999"), null, "edited button text is a real message");
    assert.equal(menuPick("25000"), null);
    assert.equal(menuPick("Arora ko reminder bhejo"), null);
  });
  test("hints point to the next step, and the last one ends the tour", () => {
    assert.match(nextHint(1), /^Next: send 2 /);
    assert.match(nextHint(JUDGE_MENU.length), /That's the tour/);
  });
});

describe("hook messages retry", async () => {
  const { postWithRetry } = await import("../../agent/lib/judge-menu");
  test("a dropped connection is retried, then the message goes through", async () => {
    let calls = 0;
    await postWithRetry(async () => {
      if (++calls === 1) throw new TypeError("fetch failed: read ECONNRESET");
    }, "hi", [1, 1]);
    assert.equal(calls, 2);
  });
  test("it gives up after the retries and reports the error", async () => {
    let calls = 0;
    await assert.rejects(postWithRetry(async () => { calls++; throw new Error("down"); }, "hi", [1, 1]), /down/);
    assert.equal(calls, 3);
  });
});

describe("pay links from a judge ledger", async () => {
  const { payPage } = await import("../../agent/lib/pay-page");
  test("open a 'Demo only: not payable' page with no UPI ID, QR or pay button", async () => {
    Object.assign(process.env, { UPI_VPA: "gurpreetdist@okhdfc", UPI_PAYEE_NAME: "Gurpreet Distributors", PUBLIC_URL: "https://collect.example.in" });
    process.env.WHATSAPP_MODE = "live"; // production-like: real links must still work, judge links must not be payable
    try {
      const JUDGE_C = tg("900003");
      const token = await runInTenant(null, async () => {
        const ctx = ctxFor(JUDGE_C, JUDGE_C);
        assert.equal(callerMayRequest(ctx, "send_reminder"), null);
        const p = await prepare("arora", "reminder", undefined);
        assert.ok(!("refused" in p), JSON.stringify(p));
        await recordApproval(ctx as never, { retailerId: "arora", fingerprint: p.fingerprint, payload: {}, prompt: "x" });
        requireRole(ctx, "send_reminder");
        const entry = await tx(async (t) => enqueue(t, p, await consumeApproval(t, ctx, p.fingerprint), { id: "telegram:900003", role: "owner" }));
        assert.equal(entry.status, "simulated");
        assert.ok(entry.payToken, "the judge's Arora draft carries a pay link");
        return entry.payToken!;
      });
      const html = await (await payPage(token)).text();
      assert.match(html, /Demo only: not payable/);
      assert.match(html, /Arora/);
      assert.match(html, /25,000/);
      assert.doesNotMatch(html, /gurpreetdist@okhdfc/, "no real UPI ID");
      assert.doesNotMatch(html, /upi:\/\/|<svg|class="btn"/, "nothing payable");
    } finally {
      process.env.WHATSAPP_MODE = "off";
      delete process.env.UPI_VPA;
    }
  });
  test("an unknown token is still 'not valid'", async () => {
    const html = await (await payPage("A".repeat(22))).text();
    assert.match(html, /This link is not valid/);
  });
});
