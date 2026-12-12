import { env } from "./env";
import { maskPhone, withoutPlus } from "./phone";
import type { OutboxEntry } from "./types";

// WhatsApp Cloud API (Meta Graph) sender. Only deliver() in outbox.ts calls it.
// Never logs the access token or a full phone number.

export type SendResult =
  | { ok: true; waMessageId: string }
  | { ok: false; retryable: boolean; ambiguous: boolean; code: string | number; text: string };

// Meta error codes that mean "not accepted, try later".
const RETRYABLE_CODES = new Set([1, 2, 4, 80007, 130429, 131016, 133004]);

export function graphPayload(e: OutboxEntry): Record<string, unknown> {
  // Route to the WhatsApp id Meta gave us when we have one; else the verified phone.
  const to = e.toWaId ?? (e.toPhone ? withoutPlus(e.toPhone) : null);
  if (!to) throw new Error("No WhatsApp recipient.");
  if (e.kind === "template") {
    return {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: e.template,
        language: { code: e.language },
        components: [
          { type: "body", parameters: (e.params ?? []).map((text) => ({ type: "text", text })) },
          // Dynamic URL button: Meta appends this value to the template's button URL.
          ...(e.buttonParams ?? []).map((text, index) => ({ type: "button", sub_type: "url", index: String(index), parameters: [{ type: "text", text }] })),
        ],
      },
    };
  }
  return { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: e.preview } };
}

export async function sendViaMeta(e: OutboxEntry): Promise<SendResult> {
  const token = env.whatsappAccessToken();
  const phoneId = env.whatsappPhoneNumberId();
  if (!token || !phoneId) {
    return { ok: false, retryable: false, ambiguous: false, code: "not_configured", text: "WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is not set." };
  }
  let body: Record<string, unknown>;
  try {
    body = graphPayload(e);
  } catch (err) {
    return { ok: false, retryable: false, ambiguous: false, code: "no_recipient", text: (err as Error).message };
  }
  let res: Response;
  try {
    res = await fetch(`${env.whatsappApiBase()}/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code;
    // Connection never opened: Meta can't have the message. Anything else
    // (timeout, reset mid-request) might have been accepted.
    const neverSent = code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN";
    console.warn(`[whatsapp] send ${e.id} to ${maskPhone(e.toPhone)} network error: ${code ?? (err as Error).name}`);
    return { ok: false, retryable: neverSent, ambiguous: !neverSent, code: code ?? "network", text: "Could not reach WhatsApp." };
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // fall through
  }
  if (res.ok) {
    const id = json?.messages?.[0]?.id;
    if (typeof id === "string" && id) return { ok: true, waMessageId: id };
    return { ok: false, retryable: false, ambiguous: true, code: res.status, text: "WhatsApp answered without a message id." };
  }
  const err = json?.error ?? {};
  const code = typeof err.code === "number" ? err.code : res.status;
  const text = String(err.error_user_msg ?? err.message ?? `HTTP ${res.status}`).slice(0, 300);
  console.warn(`[whatsapp] send ${e.id} to ${maskPhone(e.toPhone)} rejected: HTTP ${res.status} code ${code}`);
  if (res.status === 429 || RETRYABLE_CODES.has(code)) return { ok: false, retryable: true, ambiguous: false, code, text };
  if (res.status >= 500) return { ok: false, retryable: false, ambiguous: true, code, text };
  return { ok: false, retryable: false, ambiguous: false, code, text };
}
