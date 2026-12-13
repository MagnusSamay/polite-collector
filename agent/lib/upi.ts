import { createHmac } from "node:crypto";

import { env } from "./env";

// UPI deep link + pay-page token. Amounts come only from the ledger (render.ts).
// WhatsApp only makes http(s) links tappable, so the message carries a link
// BUTTON to our own pay page (/eve/v1/pay/<token>), which shows a QR and
// hands off to the UPI app with the upi:// link.

export interface PayLink {
  upi: string; // upi://pay?... (opened by the pay page)
  token: string; // goes into the template's URL button
  url: string; // https://<PUBLIC_URL>/eve/v1/pay/<token>
  amount: number;
  note: string; // bill numbers, for matching the credit later
}

/** Pay links are on only when a UPI id, a public URL and a signing secret exist. */
export function payLinksEnabled(): boolean {
  return !!(env.upiVpa() && env.publicUrl() && env.payLinkSecret());
}

/** UPI transaction note: bill numbers, within the ~50 characters apps show. */
export function upiNote(bills: string[]): string {
  let note = "";
  for (const b of bills) {
    const next = note ? `${note} ${b}` : b;
    if (next.length > 47) return `${note} +${bills.length - note.split(" ").length}`;
    note = next;
  }
  return note || "Payment";
}

export function upiUri(vpa: string, payee: string, amount: number, note: string): string {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("UPI amount must be whole rupees above zero.");
  const q = new URLSearchParams({ pa: vpa, pn: payee.slice(0, 50), am: `${amount}.00`, cu: "INR", tn: note });
  // URLSearchParams encodes spaces as "+"; UPI apps expect %20.
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

/**
 * Token for one message. Derived from the outbox idempotency key, so the
 * card Gurpreet approves and the row that is sent carry the same token.
 * 128 bits of HMAC: unguessable, and it names no retailer by itself.
 */
export function payToken(idemKey: string): string {
  const secret = env.payLinkSecret();
  if (!secret) throw new Error("PAY_LINK_SECRET is not set.");
  return createHmac("sha256", secret).update(`pay:${idemKey}`).digest("base64url").slice(0, 22);
}

export function buildPayLink(idemKey: string, amount: number, bills: string[]): PayLink | null {
  const vpa = env.upiVpa();
  const base = env.publicUrl();
  if (!vpa || !base || !env.payLinkSecret() || amount <= 0) return null;
  const note = upiNote(bills);
  const token = payToken(idemKey);
  return { upi: upiUri(vpa, env.upiPayeeName(), amount, note), token, url: `${base}/eve/v1/pay/${token}`, amount, note };
}
