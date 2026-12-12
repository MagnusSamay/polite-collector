import { env } from "./env";
import { alreadySent, checkSend, type SendKind } from "./guard";
import { toE164 } from "./phone";
import { renderFreeText, renderTemplate, type RenderedMessage } from "./render";
import { db, newId, now, save, today } from "./store";
import type { OutboxEntry, Retailer } from "./types";

export interface Prepared {
  retailer: Retailer;
  message: RenderedMessage;
  key: string;
}

/** Guard + render. Throws nothing; returns a reason on refusal. */
export function prepare(r: Retailer, kind: SendKind, draft?: string): Prepared | { refused: string } {
  const verdict = checkSend(r, { kind, text: draft });
  if (!verdict.ok) return { refused: verdict.reason };
  const message = kind === "text" ? renderFreeText(r, draft ?? "") : renderTemplate(r, kind);
  if ("error" in message) return { refused: message.error };
  // retailerId + template + amount + date: the same reminder can't go twice in a day.
  const key = [r.id, message.template ?? "text", message.amount ?? 0, today()].join(":");
  if (alreadySent(key)) return { refused: `This exact message already went to ${r.shop} today.` };
  return { retailer: r, message, key };
}

export function writeOutbox(p: Prepared, status: OutboxEntry["status"]): OutboxEntry {
  const entry: OutboxEntry = {
    id: newId("ob"),
    key: p.key,
    retailerId: p.retailer.id,
    channel: "whatsapp",
    mode: env.whatsappMode(),
    kind: p.message.kind,
    template: p.message.template,
    params: p.message.params,
    preview: p.message.preview,
    amount: p.message.amount,
    to: toE164(p.retailer.phone),
    status,
    createdAt: now(),
    updatedAt: now(),
  };
  db().outbox.push(entry);
  save();
  return entry;
}

export function updateOutbox(id: string, patch: Partial<OutboxEntry>): OutboxEntry | null {
  const e = db().outbox.find((o) => o.id === id || (patch.waMessageId && o.waMessageId === patch.waMessageId));
  if (!e) return null;
  Object.assign(e, patch, { updatedAt: now() });
  save();
  return e;
}
