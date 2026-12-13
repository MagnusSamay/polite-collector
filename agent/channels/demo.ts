import { createHmac } from "node:crypto";

import { defineChannel, GET, POST } from "eve/channels";

import { q } from "../lib/db";
import { demoEnabled, push, recordResult, settle, since } from "../lib/demo-feed";
import { rupees } from "../lib/money";
import { maskPhone } from "../lib/phone";
import { collectible, loadRetailers, outstanding } from "../lib/store";
import { DEMO_PAGE } from "../lib/demo-page";

// Localhost-only browser demo: chat as Gurpreet or Bittu, simulate retailer
// WhatsApp messages, watch the Postgres ledger change. Every route answers 404
// unless POLITE_DEMO_UI=1 AND the request comes from this machine.
// Start it with `npm run demo`, then open http://localhost:2000/eve/v1/demo

type Who = "gurpreet" | "bittu";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
function allowed(requestIp: string | null): boolean {
  return demoEnabled() && (requestIp === null || LOOPBACK.has(requestIp));
}
const notFound = () => new Response("not found", { status: 404 });

function demoAuth(who: Who) {
  return { authenticator: "demo-ui", issuer: "demo", principalType: "user" as const, principalId: `demo:${who}`, attributes: {} };
}
const address = (who: Who) => `demo-${who}`;
const asWho = (v: unknown): Who => (v === "bittu" ? "bittu" : "gurpreet");

async function ledgerState() {
  const retailers = await loadRetailers();
  const outbox = await q(
    `SELECT o.id, r.shop, o.template, o.amount, o.status, o.mode, o.error_text, o.created_at, o.pay_token FROM outbox o JOIN retailers r ON r.id = o.retailer_id ORDER BY o.created_at DESC LIMIT 8`,
  );
  const claims = await q(
    `SELECT c.id, coalesce(r.shop,'(unknown number)') AS shop, c.amount, c.reference, c.status, c.source FROM payment_claims c LEFT JOIN retailers r ON r.id = c.retailer_id ORDER BY c.created_at DESC LIMIT 8`,
  );
  const changes = await q(`SELECT p.id, r.shop, p.kind, p.value, p.status FROM pending_changes p JOIN retailers r ON r.id = p.retailer_id ORDER BY p.created_at DESC LIMIT 8`);
  const audit = await q(`SELECT at, actor, role, action, entity_id FROM audit_log ORDER BY id DESC LIMIT 14`);
  return {
    retailers: retailers.map((r) => ({
      id: r.id,
      shop: r.shop,
      tier: r.tier,
      due: rupees(outstanding(r)),
      undisputed: rupees(collectible(r)),
      phone: maskPhone(r.phone),
      verified: r.phoneVerified,
      optIn: r.whatsappOptIn,
      claims: r.pendingClaims,
    })),
    outbox: outbox.map((o) => ({ ...o, amount: o.amount ? rupees(Number(o.amount)) : "" })),
    claims: claims.map((c) => ({ ...c, amount: c.amount ? rupees(Number(c.amount)) : "?" })),
    changes: changes.map((c) => {
      const v = typeof c.value === "string" ? JSON.parse(c.value) : c.value;
      return { id: c.id, shop: c.shop, kind: c.kind, status: c.status, value: c.kind === "phone" ? maskPhone(v.phone) : "" };
    }),
    audit,
  };
}

export default defineChannel({
  routes: [
    GET("/eve/v1/demo", async (_req, { requestIp }) => {
      if (!allowed(requestIp)) return notFound();
      return new Response(DEMO_PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }),

    GET("/eve/v1/demo/state", async (req, { requestIp }) => {
      if (!allowed(requestIp)) return notFound();
      const after = Number(new URL(req.url).searchParams.get("after") ?? 0);
      return Response.json({ feed: since(after), ledger: await ledgerState() });
    }),

    POST("/eve/v1/demo/say", async (req, { from, requestIp }) => {
      if (!allowed(requestIp)) return notFound();
      const body = (await req.json().catch(() => ({}))) as { as?: string; text?: string };
      const who = asWho(body.as);
      const text = String(body.text ?? "").slice(0, 1000).trim();
      if (!text) return Response.json({ ok: false });
      push({ who, kind: "user", text });
      try {
        const delivery = await from(address(who)).send(text, { auth: demoAuth(who) });
        recordResult(who, await delivery.result());
      } catch (e) {
        push({ who, kind: "error", text: (e as Error).message });
      }
      return Response.json({ ok: true });
    }),

    // Answer an approval card. `as` lets you try tapping Gurpreet's card as Bittu.
    POST("/eve/v1/demo/respond", async (req, { from, requestIp }) => {
      if (!allowed(requestIp)) return notFound();
      const body = (await req.json().catch(() => ({}))) as { as?: string; owner?: string; interactionId?: string; optionId?: string };
      const tapper = asWho(body.as);
      const owner = asWho(body.owner);
      if (!body.interactionId || !body.optionId) return Response.json({ ok: false });
      try {
        const delivery = await from(address(owner)).respond([{ interactionId: body.interactionId, optionId: body.optionId }], { auth: demoAuth(tapper) });
        // eve records a refused answer (our ownerResponder policy) as response.settled/refused.
        let refused: string | null = null;
        for await (const ev of delivery.stream()) {
          const d = (ev as any).data;
          if (ev.type === "response.settled" && d?.outcome === "refused") refused = d.reason ?? "refused";
        }
        const r = await delivery.result();
        if (refused) {
          push({ who: owner, kind: "error", text: `${tapper === "bittu" ? "Bittu" : "Gurpreet"} tapped "${body.optionId}": refused (${refused}). The card stays open.` });
        } else {
          settle(body.interactionId);
          recordResult(owner, { ...r, interactions: (r.interactions ?? []).filter((i: any) => i.interactionId !== body.interactionId) });
        }
      } catch (e) {
        push({ who: owner, kind: "error", text: (e as Error).message });
      }
      return Response.json({ ok: true });
    }),

    // Simulate a retailer's WhatsApp message: a real, signed Meta-shaped webhook
    // posted to this app's own /eve/v1/whatsapp route. Nothing goes to Meta.
    POST("/eve/v1/demo/whatsapp", async (req, { requestIp }) => {
      if (!allowed(requestIp)) return notFound();
      const body = (await req.json().catch(() => ({}))) as { retailer?: string; text?: string };
      const text = String(body.text ?? "").slice(0, 1000);
      let waId = "15550001111"; // unknown number
      if (body.retailer && body.retailer !== "unknown") {
        const [row] = await q(`SELECT value FROM retailer_identities WHERE retailer_id = $1 AND kind = 'phone' AND active`, [body.retailer]);
        if (!row) return Response.json({ ok: false, error: "That shop has no phone on file." });
        waId = String(row.value).replace(/^\+/, "");
      }
      const secret = process.env.WHATSAPP_APP_SECRET ?? "";
      const payload = JSON.stringify({
        object: "whatsapp_business_account",
        entry: [{ id: "DEMO", changes: [{ field: "messages", value: {
          messaging_product: "whatsapp",
          metadata: { phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "DEMO" },
          contacts: [{ wa_id: waId }],
          messages: [{ id: `wamid.DEMO${Date.now()}`, from: waId, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
        } }] }],
      });
      const sig = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
      const res = await fetch(new URL("/eve/v1/whatsapp", req.url), {
        method: "POST",
        headers: { "content-type": "application/json", "x-hub-signature-256": sig },
        body: payload,
      });
      return Response.json({ ok: res.ok, status: res.status });
    }),
  ],

  // Hand-offs (retailer WhatsApp → Gurpreet) land here in demo mode.
  async receive({ message, target, ...send }: any, { from }: any) {
    const who = asWho(target?.as);
    const delivery = await from(address(who)).send(message, send);
    const text = typeof message === "string" ? message : "(message)";
    push({ who, kind: "whatsapp", text });
    delivery.result().then((r: any) => recordResult(who, r)).catch((e: Error) => push({ who, kind: "error", text: e.message }));
    return delivery;
  },
});
