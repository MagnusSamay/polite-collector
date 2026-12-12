import { fingerprint } from "./approvals";
import { isUniqueViolation, q, tx, type Queryable } from "./db";
import { env } from "./env";
import { checkSend, type SendKind } from "./guard";
import { maskPhone, toE164 } from "./phone";
import { renderFreeText, renderTemplate, type RenderedMessage } from "./render";
import { audit, loadRetailer, today, newId, type Actor } from "./store";
import { fillTemplate, TEMPLATES, validateTemplate, WITH_PAY_BUTTON, type TemplateName } from "./templates";
import { buildPayLink, payLinksEnabled } from "./upi";
import type { OutboxEntry, Retailer } from "./types";
import { sendViaMeta } from "./whatsapp-transport";

export interface Prepared {
  retailer: Retailer;
  message: RenderedMessage;
  key: string;
  fingerprint: string;
  toPhone: string | null;
  toWaId: string | null;
}

async function lastConfirmedPayment(retailerId: string, t: Queryable | null): Promise<number | null> {
  const run = t ? t.query.bind(t) : q;
  const [row] = await run(`SELECT amount FROM payments WHERE retailer_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [retailerId]);
  return row ? Number(row.amount) : null;
}

/**
 * Guard + render + template validation for one retailer, from the ledger as
 * it is now. Pure apart from reads. Returns a plain-words reason on refusal.
 */
export async function prepare(
  retailerId: string,
  kind: SendKind,
  draft: string | undefined,
  t: Queryable | null = null,
): Promise<Prepared | { refused: string }> {
  const r = await loadRetailer(retailerId, t);
  if (!r) return { refused: `Unknown retailer ${retailerId}.` };
  const mode = env.whatsappMode();
  const verdict = checkSend(r, { kind, text: draft, mode });
  if (!verdict.ok) return { refused: verdict.reason };
  const message =
    kind === "text" ? renderFreeText(r, draft ?? "") : renderTemplate(r, kind, { lastConfirmedPayment: await lastConfirmedPayment(r.id, t) });
  if ("error" in message) return { refused: message.error };
  // Upgrade a reminder to its "Pay now" version when pay links are set up and
  // Meta approved that version (off mode: always, it's only a preview).
  let key = [r.id, message.template ?? "text", message.amount ?? 0, today()].join(":");
  const v2 = message.template ? WITH_PAY_BUTTON[message.template] : undefined;
  if (v2 && message.pay && message.pay.amount > 0 && payLinksEnabled()) {
    const approvedV2 = mode === "off" || env.approvedTemplates().includes(`${v2}:${TEMPLATES[v2].language}`);
    if (approvedV2) {
      key = [r.id, v2, message.amount ?? 0, today()].join(":");
      const link = buildPayLink(key, message.pay.amount, message.pay.bills);
      if (link) upgrade(message, v2, link);
    }
  }
  if (message.kind === "template") {
    const bad = validateTemplate(message.template!, message.language!, message.params ?? [], mode, env.approvedTemplates(), message.buttonParams ?? []);
    if (bad) return { refused: bad };
  }
  const toPhone = toE164(r.phone);
  const toWaId = r.waId;
  // retailer + template + amount + date: the same reminder can't go twice in a day.
  const fp = fingerprint({
    retailerId: r.id,
    toPhone,
    toWaId,
    kind: message.kind,
    template: message.template ?? null,
    language: message.language ?? null,
    params: message.params ?? null,
    buttonParams: message.buttonParams ?? null,
    payUpi: message.payUpi ?? null,
    preview: message.preview,
    amount: message.amount ?? null,
    mode,
  });
  return { retailer: r, message, key, fingerprint: fp, toPhone, toWaId };
}

function upgrade(m: RenderedMessage, v2: TemplateName, link: { token: string; upi: string; url: string; amount: number }) {
  m.template = v2;
  m.language = TEMPLATES[v2].language;
  m.buttonParams = [link.token];
  m.payUpi = link.upi;
  m.payUrl = link.url;
  m.preview = `${fillTemplate(v2, m.params ?? [])}\n[Pay now ₹${link.amount.toLocaleString("en-IN")} → ${link.url}]`;
}

export async function alreadySent(key: string, t: Queryable | null = null): Promise<boolean> {
  const run = t ? t.query.bind(t) : q;
  const rows = await run(`SELECT 1 FROM outbox WHERE idem_key = $1 AND status NOT IN ('failed','cancelled') LIMIT 1`, [key]);
  return rows.length > 0;
}

export function rowToEntry(o: any): OutboxEntry {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
  return {
    id: o.id,
    idemKey: o.idem_key,
    approvalId: o.approval_id ?? null,
    retailerId: o.retailer_id,
    mode: o.mode,
    kind: o.kind,
    template: o.template ?? null,
    language: o.language ?? null,
    params: o.params ?? null,
    buttonParams: o.button_params ?? null,
    payToken: o.pay_token ?? null,
    payUpi: o.pay_upi ?? null,
    preview: o.preview,
    amount: o.amount ?? null,
    fingerprint: o.fingerprint,
    toPhone: o.to_phone ?? null,
    toWaId: o.to_wa_id ?? null,
    status: o.status,
    attempts: o.attempts,
    waMessageId: o.wa_message_id ?? null,
    errorCode: o.error_code ?? null,
    errorText: o.error_text ?? null,
    createdAt: iso(o.created_at),
    updatedAt: iso(o.updated_at),
  };
}

/**
 * Inside the approval transaction: write the outbox row. WHATSAPP_MODE=off
 * writes it as "simulated" (nothing will leave the app); otherwise "queued"
 * for deliver(). The partial unique index on idem_key makes a double send
 * impossible even under concurrent approvals.
 */
export async function enqueue(t: Queryable, p: Prepared, approvalId: string, approver: Actor): Promise<OutboxEntry> {
  const mode = env.whatsappMode();
  const id = newId("ob");
  try {
    const [row] = await t.query(
      `INSERT INTO outbox (id, idem_key, approval_id, retailer_id, mode, kind, template, language, params, preview, amount,
                           fingerprint, to_phone, to_wa_id, status, approved_by, button_params, pay_token, pay_upi)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [
        id, p.key, approvalId, p.retailer.id, mode, p.message.kind, p.message.template ?? null, p.message.language ?? null,
        p.message.params ? JSON.stringify(p.message.params) : null, p.message.preview, p.message.amount ?? null,
        p.fingerprint, p.toPhone, p.toWaId, mode === "off" ? "simulated" : "queued", approver.id,
        p.message.buttonParams ? JSON.stringify(p.message.buttonParams) : null, p.message.buttonParams?.[0] ?? null, p.message.payUpi ?? null,
      ],
    );
    await audit(t, approver, mode === "off" ? "outbox_simulated" : "outbox_queued", "outbox", id, {
      retailerId: p.retailer.id,
      template: p.message.template ?? "text",
      amount: p.message.amount ?? null,
      to: maskPhone(p.toPhone),
    });
    return rowToEntry(row);
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error(`This exact message already went to ${p.retailer.shop} today.`);
    throw e;
  }
}

export interface DeliveryResult {
  entry: OutboxEntry;
  delivered: boolean; // true only when Meta accepted the message
  message: string; // plain words for Gurpreet
}

const RETRY_DELAYS_MIN = [1, 5];
const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;

/**
 * Send one queued outbox row. Claims it atomically (queued → sending), so two
 * workers can never both send it. Outcomes:
 * - accepted by Meta        → sent (wa_message_id stored)
 * - definitely not accepted → queued again with backoff, or failed after 3 tries
 * - might have gone out     → unknown (never retried automatically)
 */
export async function deliver(entryId: string): Promise<DeliveryResult> {
  const [claimed] = await q(
    `UPDATE outbox SET status = 'sending', attempts = attempts + 1, locked_at = now(), updated_at = now()
      WHERE id = $1 AND status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= now())
      RETURNING *`,
    [entryId],
  );
  if (!claimed) {
    const [cur] = await q(`SELECT * FROM outbox WHERE id = $1`, [entryId]);
    if (!cur) throw new Error(`Outbox ${entryId} not found.`);
    const e = rowToEntry(cur);
    if (e.status === "simulated") {
      return { entry: e, delivered: false, message: `WhatsApp is OFF (demo mode): saved to the outbox as a preview, nothing was sent.` };
    }
    return { entry: e, delivered: e.status === "sent" || e.status === "delivered" || e.status === "read", message: `Outbox ${e.id} is ${e.status}.` };
  }
  const entry = rowToEntry(claimed);
  const result = await sendViaMeta(entry);
  const app = { id: "app:outbox", role: "app" };
  if (result.ok) {
    const [row] = await q(
      `UPDATE outbox SET status = 'sent', wa_message_id = $2, error_code = NULL, error_text = NULL, locked_at = NULL, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [entry.id, result.waMessageId],
    );
    await audit(null, app, "outbox_sent", "outbox", entry.id, { attempt: entry.attempts });
    return { entry: rowToEntry(row), delivered: true, message: `Sent on WhatsApp (${entry.mode}).` };
  }
  let status: string;
  let next: string | null = null;
  if (result.ambiguous) status = "unknown";
  else if (result.retryable && entry.attempts < MAX_ATTEMPTS) {
    status = "queued";
    next = `${RETRY_DELAYS_MIN[entry.attempts - 1]} minutes`;
  } else status = "failed";
  const [row] = await q(
    `UPDATE outbox SET status = $2, error_code = $3, error_text = $4, locked_at = NULL, updated_at = now(),
            next_attempt_at = CASE WHEN $5::text IS NULL THEN NULL ELSE now() + $5::interval END
      WHERE id = $1 RETURNING *`,
    [entry.id, status, String(result.code), result.text, next],
  );
  await audit(null, app, `outbox_${status}`, "outbox", entry.id, { attempt: entry.attempts, code: String(result.code) });
  const why =
    status === "unknown"
      ? `WhatsApp didn't answer clearly, so it MAY have been sent. Check with the shop before resending.`
      : status === "queued"
        ? `WhatsApp is temporarily unavailable (${result.text}). Will retry automatically.`
        : `WhatsApp refused it: ${result.text}`;
  return { entry: rowToEntry(row), delivered: false, message: why };
}

/**
 * Recovery sweep (schedule outbox-recovery):
 * - rows stuck in "sending" (crash mid-send) → unknown, never auto-resent;
 * - queued rows whose retry time came → re-checked against the ledger and
 *   sent only if the message is still exactly what Gurpreet approved.
 */
export async function recoverOutbox(): Promise<{ stuck: OutboxEntry[]; retried: DeliveryResult[]; cancelled: OutboxEntry[] }> {
  const app = { id: "app:outbox", role: "app" };
  const stuckRows = await q(
    `UPDATE outbox SET status = 'unknown', locked_at = NULL, updated_at = now(),
            error_text = 'Interrupted while sending; it may or may not have reached the shop.'
      WHERE status = 'sending' AND locked_at < now() - interval '5 minutes' RETURNING *`,
  );
  for (const r of stuckRows) await audit(null, app, "outbox_unknown", "outbox", r.id, { reason: "stuck_sending" });
  const due = await q(`SELECT * FROM outbox WHERE status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= now()) ORDER BY created_at LIMIT 20`);
  const retried: DeliveryResult[] = [];
  const cancelled: OutboxEntry[] = [];
  for (const raw of due) {
    const e = rowToEntry(raw);
    const kind = e.kind === "text" ? "text" : templateKind(e.template);
    const still = kind === "text" ? { refused: "Free text is not retried automatically." } : await prepare(e.retailerId, kind, undefined);
    if ("refused" in still || still.fingerprint !== e.fingerprint) {
      const reason = "refused" in still ? still.refused : "The ledger changed since Gurpreet approved this message.";
      const [row] = await q(
        `UPDATE outbox SET status = 'cancelled', error_text = $2, updated_at = now() WHERE id = $1 AND status = 'queued' RETURNING *`,
        [e.id, reason],
      );
      if (row) {
        await audit(null, app, "outbox_cancelled", "outbox", e.id, { reason });
        cancelled.push(rowToEntry(row));
      }
      continue;
    }
    retried.push(await deliver(e.id));
  }
  return { stuck: stuckRows.map(rowToEntry), retried, cancelled };
}

export function templateKind(template: string | null): Exclude<SendKind, "text"> {
  if (template === "new_owner_intro") return "intro";
  if (template === "payment_received_thanks") return "thanks";
  return "reminder";
}

/** Apply a Meta status webhook to the outbox, only moving forward. */
export async function applyStatus(waMessageId: string, status: string, error?: { code?: unknown; title?: string }): Promise<boolean> {
  const order: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
  if (status === "failed") {
    const rows = await q(
      `UPDATE outbox SET status = 'failed', error_code = $2, error_text = $3, updated_at = now()
        WHERE wa_message_id = $1 AND status IN ('sending','sent','unknown') RETURNING id`,
      [waMessageId, String(error?.code ?? "unknown"), (error?.title ?? "Delivery failed").slice(0, 300)],
    );
    return rows.length > 0;
  }
  const rank = order[status];
  if (!rank) return false;
  const lower = Object.entries(order).filter(([, n]) => n < rank).map(([s]) => s);
  const rows = await q(
    `UPDATE outbox SET status = $2, updated_at = now()
      WHERE wa_message_id = $1 AND (status = ANY($3) OR status IN ('sending','unknown')) RETURNING id`,
    [waMessageId, status, lower],
  );
  return rows.length > 0;
}

export { tx };
