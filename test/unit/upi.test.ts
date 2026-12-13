// Pay links (UPI): link format, token, template rules, and prepare() upgrade.
// Offline only. Run: npm run test:unit
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";

process.env.DATA_DIR = "memory";
process.env.DATABASE_URL = "";
process.env.WHATSAPP_MODE = "off";

const { closeDb } = await import("../../agent/lib/db");
const { upiUri, upiNote, payToken, buildPayLink, payLinksEnabled } = await import("../../agent/lib/upi");
const { validateTemplate } = await import("../../agent/lib/templates");
const { prepare } = await import("../../agent/lib/outbox");
const { graphPayload } = await import("../../agent/lib/whatsapp-transport");

const ENV = { UPI_VPA: "gurpreetdist@okhdfc", UPI_PAYEE_NAME: "Gurpreet Distributors", PUBLIC_URL: "https://collect.example.in" };
beforeEach(() => {
  Object.assign(process.env, ENV, { WHATSAPP_MODE: "off" });
  delete process.env.PAY_LINK_SECRET;
  delete process.env.WHATSAPP_APPROVED_TEMPLATES;
});
after(() => closeDb());

describe("upi link", () => {
  test("standard upi://pay link with whole-rupee amount and bill note", () => {
    const u = upiUri("gurpreetdist@okhdfc", "Gurpreet Distributors", 42500, "INV-1102 INV-1131");
    assert.equal(u, "upi://pay?pa=gurpreetdist%40okhdfc&pn=Gurpreet%20Distributors&am=42500.00&cu=INR&tn=INV-1102%20INV-1131");
    assert.throws(() => upiUri("a@b", "x", 0, "n"));
    assert.throws(() => upiUri("a@b", "x", 10.5, "n"));
  });
  test("note keeps bill numbers within UPI's short limit", () => {
    assert.equal(upiNote(["INV-1"]), "INV-1");
    const many = Array.from({ length: 12 }, (_, i) => `INV-10${i}0`);
    const n = upiNote(many);
    assert.ok(n.length <= 50, n);
    assert.match(n, /\+\d+$/);
  });
  test("token: deterministic per message, different per message, needs a real secret outside off mode", () => {
    assert.equal(payToken("jain:x:1:2026-12-13"), payToken("jain:x:1:2026-12-13"));
    assert.notEqual(payToken("jain:x:1:2026-12-13"), payToken("jain:x:2:2026-12-13"));
    assert.match(payToken("k"), /^[A-Za-z0-9_-]{22}$/);
    process.env.WHATSAPP_MODE = "live";
    assert.equal(payLinksEnabled(), false);
    assert.throws(() => payToken("k"), /PAY_LINK_SECRET/);
    process.env.PAY_LINK_SECRET = "x".repeat(40);
    assert.equal(payLinksEnabled(), true);
  });
  test("no link without a UPI id or public URL", () => {
    delete process.env.UPI_VPA;
    assert.equal(buildPayLink("k", 100, []), null);
    process.env.UPI_VPA = "not a vpa";
    assert.equal(payLinksEnabled(), false);
  });
});

describe("templates with a pay button", () => {
  test("button value count and format are checked", () => {
    const p = ["A", "B", "₹1", "S"];
    assert.equal(validateTemplate("payment_reminder_gentle_v2", "hi", p, "off", [], ["abcdefghijklmnopqrstuv"]), null);
    assert.match(validateTemplate("payment_reminder_gentle_v2", "hi", p, "off", [], [])!, /button/);
    assert.match(validateTemplate("payment_reminder_gentle", "hi", p, "off", [], ["abcdefghijklmnopqrstuv"])!, /button/);
    assert.match(validateTemplate("payment_reminder_gentle_v2", "hi", p, "off", [], ["../evil"])!, /invalid button/);
  });
});

describe("prepare()", () => {
  test("off mode: reminder carries the pay button; link amount = ledger due, note = bills", async () => {
    const p = await prepare("jain", "reminder", undefined);
    assert.ok(!("refused" in p), JSON.stringify(p));
    assert.equal(p.message.template, "payment_reminder_due_v2");
    assert.equal(p.message.buttonParams?.length, 1);
    assert.match(p.message.payUpi!, /am=42500\.00/);
    assert.match(p.message.payUpi!, /tn=INV-1102%20INV-1131/);
    assert.match(p.message.preview, /Pay now ₹42,500 → https:\/\/collect\.example\.in\/eve\/v1\/pay\//);
    const g = graphPayload({ ...(p.message as any), kind: "template", toWaId: null, toPhone: "+919000000002", buttonParams: p.message.buttonParams } as any) as any;
    assert.deepEqual(g.template.components[1], { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: p.message.buttonParams![0] }] });
  });

  test("plan offer: the link asks for one weekly instalment, not the whole due", async () => {
    const p = await prepare("arora", "reminder", undefined);
    assert.ok(!("refused" in p));
    assert.equal(p.message.template, "payment_plan_offer_v2");
    assert.equal(p.message.amount, 185000);
    assert.match(p.message.payUpi!, /am=25000\.00/);
  });

  test("sandbox: falls back to the plain template until Meta approves the v2", async () => {
    Object.assign(process.env, {
      WHATSAPP_MODE: "sandbox",
      PAY_LINK_SECRET: "y".repeat(40),
      WHATSAPP_ALLOWED_RECIPIENTS: "+919000000003",
      WHATSAPP_APPROVED_TEMPLATES: "payment_reminder_gentle:hi",
    });
    const a = await prepare("sharma", "reminder", undefined);
    assert.ok(!("refused" in a) && a.message.template === "payment_reminder_gentle" && !a.message.buttonParams);
    process.env.WHATSAPP_APPROVED_TEMPLATES = "payment_reminder_gentle:hi,payment_reminder_gentle_v2:hi";
    const b = await prepare("sharma", "reminder", undefined);
    assert.ok(!("refused" in b) && b.message.template === "payment_reminder_gentle_v2" && b.message.buttonParams?.length === 1);
    assert.notEqual(a.fingerprint, b.fingerprint);
  });
});
