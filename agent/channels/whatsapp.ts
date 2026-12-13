import { createHmac, timingSafeEqual } from "node:crypto";

import { defineChannel, GET, POST } from "eve/channels";

import { q, tx, isUniqueViolation } from "../lib/db";
import { env } from "../lib/env";
import { applyStatus } from "../lib/outbox";
import { maskPhone, toE164 } from "../lib/phone";
import { quoteSafe } from "../lib/retailer-reply";
import { audit, newId } from "../lib/store";
import { demoEnabled } from "../lib/demo-feed";
import demo from "./demo";
import telegram from "./telegram";

// Meta WhatsApp Cloud API webhook: https://<PUBLIC_URL>/eve/v1/whatsapp
// - GET: subscription handshake (hub.verify_token).
// - POST: signed with X-Hub-Signature-256 (HMAC-SHA256 of the raw body with
//   the app secret). Unsigned or wrongly signed requests are rejected.
// - Every message/status id is recorded in webhook_events first; Meta's
//   retries and concurrent deliveries of the same event are processed once.
// - Retailer messages are NEVER answered automatically. They are stored and
//   handed to Gurpreet's Telegram under the restricted "retailer" role.

const MAX_BODY = 256 * 1024;

export function verifySignature(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw, "utf8").digest("hex"), "hex");
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Record an event id; false when it was already seen (duplicate delivery). */
async function firstTime(eventId: string): Promise<boolean> {
  const rows = await q(`INSERT INTO webhook_events (source, event_id) VALUES ('whatsapp', $1) ON CONFLICT DO NOTHING RETURNING event_id`, [eventId]);
  return rows.length > 0;
}

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body?: string };
  image?: unknown;
  document?: unknown;
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
}

function messageText(m: WaMessage): string {
  return m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
}

/** Match the sender: WhatsApp routing id first; else a VERIFIED phone that equals it. */
async function matchSender(waId: string): Promise<{ retailerId: string | null; match: "whatsapp_id" | "verified_phone" | "unknown" }> {
  const [byWa] = await q(`SELECT retailer_id FROM retailer_identities WHERE kind = 'whatsapp' AND value = $1 AND active`, [waId]);
  if (byWa) return { retailerId: byWa.retailer_id, match: "whatsapp_id" };
  // wa_id is often, but not always, the phone number in digits. Only trust
  // that when it equals a phone Gurpreet already verified.
  const e164 = /^\d{8,15}$/.test(waId) ? toE164(waId) : null;
  if (!e164) return { retailerId: null, match: "unknown" };
  const [byPhone] = await q(`SELECT retailer_id FROM retailer_identities WHERE kind = 'phone' AND value = $1 AND active AND verified`, [e164]);
  if (!byPhone) return { retailerId: null, match: "unknown" };
  return { retailerId: byPhone.retailer_id, match: "verified_phone" };
}

async function storeInbound(m: WaMessage): Promise<{ id: string; retailerId: string | null; shop: string | null; text: string } | null> {
  const text = messageText(m).slice(0, 2000);
  const hasMedia = !!(m.image || m.document);
  const sender = await matchSender(m.from);
  return tx(async (t) => {
    const id = newId("in");
    try {
      await t.query(
        `INSERT INTO inbound_messages (id, wa_message_id, retailer_id, from_wa_id, match, text, has_media) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, m.id, sender.retailerId, m.from, sender.match, text, hasMedia],
      );
    } catch (e) {
      if (isUniqueViolation(e)) return null; // concurrent duplicate
      throw e;
    }
    let shop: string | null = null;
    if (sender.retailerId) {
      const [r] = await t.query(`UPDATE retailers SET last_inbound_at = now(), updated_at = now() WHERE id = $1 RETURNING shop`, [sender.retailerId]);
      shop = r?.shop ?? null;
      if (sender.match === "verified_phone") {
        // Remember Meta's routing id for this shop, separately from the phone.
        await t.query(
          `INSERT INTO retailer_identities (id, retailer_id, kind, value, verified, verified_by, verified_at)
           VALUES ($1,$2,'whatsapp',$3,true,'whatsapp-webhook:verified-phone',now()) ON CONFLICT DO NOTHING`,
          [newId("idn"), sender.retailerId, m.from],
        );
      }
    }
    await audit(t, { id: "whatsapp-webhook", role: "app" }, "inbound_received", "inbound_messages", id, {
      retailerId: sender.retailerId,
      match: sender.match,
      from: maskPhone(toE164(m.from)),
      hasMedia,
    });
    return { id, retailerId: sender.retailerId, shop, text: text || (hasMedia ? "(image)" : "") };
  });
}

export default defineChannel({
  routes: [
    GET("/eve/v1/whatsapp", async (request) => {
      const url = new URL(request.url);
      const expected = env.whatsappVerifyToken();
      const token = url.searchParams.get("hub.verify_token") ?? "";
      const ok =
        !!expected &&
        url.searchParams.get("hub.mode") === "subscribe" &&
        token.length === expected.length &&
        timingSafeEqual(Buffer.from(token), Buffer.from(expected));
      if (!ok) return new Response("forbidden", { status: 403 });
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
    }),

    POST("/eve/v1/whatsapp", async (request, ctx) => {
      const secret = env.whatsappAppSecret();
      if (!secret) {
        console.warn("[whatsapp] WHATSAPP_APP_SECRET is not set; rejecting webhook.");
        return new Response("not configured", { status: 503 });
      }
      const len = Number(request.headers.get("content-length") ?? 0);
      if (len > MAX_BODY) return new Response("too large", { status: 413 });
      const raw = await request.text();
      if (raw.length > MAX_BODY) return new Response("too large", { status: 413 });
      if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
        console.warn("[whatsapp] webhook signature check failed");
        return new Response("unauthorized", { status: 401 });
      }
      let body: any;
      try {
        body = JSON.parse(raw);
      } catch {
        return new Response("bad json", { status: 400 });
      }
      if (body?.object !== "whatsapp_business_account") return new Response("ok");

      const ownPhoneId = env.whatsappPhoneNumberId();
      const handoffs: Array<{ id: string; retailerId: string | null; shop: string | null; text: string; waId: string }> = [];
      try {
        for (const entry of body.entry ?? []) {
          for (const change of entry.changes ?? []) {
            if (change.field !== "messages") continue;
            const value = change.value ?? {};
            // Ignore events for other numbers on the same app.
            if (ownPhoneId && value.metadata?.phone_number_id && value.metadata.phone_number_id !== ownPhoneId) continue;
            for (const s of value.statuses ?? []) {
              if (typeof s?.id !== "string" || typeof s?.status !== "string") continue;
              if (!(await firstTime(`status:${s.id}:${s.status}`))) continue;
              if (s.status === "failed") {
                const e = s.errors?.[0];
                console.warn(`[whatsapp] status failed id=${s.id} code=${e?.code} "${e?.title ?? ""}" ${e?.error_data?.details ?? ""}`);
              }
              await applyStatus(s.id, s.status, s.errors?.[0]);
            }
            for (const m of (value.messages ?? []) as WaMessage[]) {
              if (typeof m?.id !== "string" || typeof m?.from !== "string") continue;
              if (!(await firstTime(`message:${m.id}`))) continue;
              const stored = await storeInbound(m);
              if (stored) handoffs.push({ ...stored, waId: m.from });
            }
          }
        }
      } catch (e) {
        // Let Meta retry; dedup makes the retry safe. No payload in the log.
        console.error("[whatsapp] webhook processing failed:", (e as Error).message);
        return new Response("error", { status: 500 });
      }

      const chatId = env.gurpreetChatId();
      for (const h of handoffs) {
        if (!chatId && !demoEnabled()) {
          console.warn("[whatsapp] GURPREET_TELEGRAM_CHAT_ID not set; inbound stored but not forwarded.");
          break;
        }
        const label = h.shop ?? `unknown number ${maskPhone(toE164(h.waId))}`;
        // Localhost demo (POLITE_DEMO_UI=1): Gurpreet's inbox is the demo page.
        const dest = demoEnabled() ? ctx.to(demo, { as: "gurpreet" }) : ctx.to(telegram, { chatId: chatId! });
        ctx.waitUntil(
          dest
            .send(`[WhatsApp from ${label}]: «${quoteSafe(h.text)}»`, {
              // Server-set identity. The retailer role may only call handle_retailer_reply.
              auth: {
                authenticator: "whatsapp-retailer",
                issuer: "whatsapp",
                principalType: "user",
                principalId: `whatsapp:${h.waId}`,
                attributes: { inbound_id: h.id, retailer_id: h.retailerId ?? "", wa_id: h.waId },
              },
              idempotencyKey: `wa-inbound:${h.id}`,
            })
            .then(() => undefined),
        );
      }
      return new Response("ok");
    }),
  ],
});
