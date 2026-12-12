import { env, type WhatsAppMode } from "./env";
import { toE164 } from "./phone";
import { collectible } from "./store";
import type { Retailer } from "./types";

export type GuardResult = { ok: true } | { ok: false; reason: string };

export type SendKind = "reminder" | "thanks" | "intro" | "text";

// Words that make a message a threat. Meta rejects these and they break
// the "polite" brief, so free text containing them is never sent.
const THREAT_WORDS = [
  /\blegal\b/i,
  /\bcourt\b/i,
  /\bpolice\b/i,
  /\blawyer\b/i,
  /\bvakeel\b/i,
  /\bkanoon/i,
  /\bnotice\b/i,
  /\bpenalty\b/i,
  /\bjurmana\b/i,
  /\bfine\b/i,
  /\bwarning\b/i,
  /\bblacklist/i,
  /\bstop supply\b/i,
  /\bsupply band\b/i,
  /\baction\b/i,
  /\bstrict\b/i,
  /\bfinal reminder\b/i,
  /\blast chance\b/i,
];

export function threatWord(text: string): string | null {
  for (const re of THREAT_WORDS) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

/**
 * The single gate every outbound retailer message passes. Pure: reads the
 * ledger and env, changes nothing. Returns a plain-words reason on deny.
 */
export function checkSend(
  r: Retailer,
  opts: { kind: SendKind; text?: string; mode?: WhatsAppMode },
): GuardResult {
  const mode = opts.mode ?? env.whatsappMode();

  // 1. Relationship tiers that never get automated messages.
  if (r.tier === "family") {
    return {
      ok: false,
      reason: `${r.shop} is family. No WhatsApp reminders: talk to ${r.owner} ji in person.`,
    };
  }
  if (r.tier === "hold") {
    return {
      ok: false,
      reason: `${r.shop} is on hold (open issue). No reminders until Gurpreet clears the hold.`,
    };
  }
  if (opts.kind === "reminder" && r.blanketDispute) {
    return { ok: false, reason: `${r.shop} has an open dispute. Settle it before any reminder.` };
  }
  if ((opts.kind === "reminder" || opts.kind === "text") && r.pendingClaims > 0) {
    return {
      ok: false,
      reason: `${r.shop} says they already paid (${r.pendingClaims} unverified claim${r.pendingClaims > 1 ? "s" : ""}). Confirm or reject the claim before reminding them.`,
    };
  }

  // 2. Phone, verification and consent.
  const phone = toE164(r.phone);
  if (!phone) return { ok: false, reason: `${r.shop} has no phone number on file.` };
  if (!r.phoneVerified) {
    return { ok: false, reason: `${r.shop}'s number is not verified yet. Ask Bittu to confirm it on his visit.` };
  }
  if (!r.whatsappOptIn) {
    return {
      ok: false,
      reason: `${r.shop} has not agreed to WhatsApp updates. Bittu can ask: "Hisaab WhatsApp pe bhej dein?"`,
    };
  }

  // 3. What is being sent.
  if (r.ownerChanged && opts.kind !== "intro") {
    return {
      ok: false,
      reason: `${r.shop} has a new owner. Send the intro first (no amounts), then talk about dues in person.`,
    };
  }
  if (opts.kind === "intro" && !r.ownerChanged) {
    return { ok: false, reason: `The intro message is only for shops that changed owner.` };
  }
  if (opts.kind === "reminder" && collectible(r) <= 0) {
    return { ok: false, reason: `${r.shop} owes nothing that isn't disputed. No reminder needed.` };
  }
  if (opts.text !== undefined) {
    const word = threatWord(opts.text);
    if (word) {
      return {
        ok: false,
        reason: `The message sounds like a threat ("${word}"). We only send polite reminders.`,
      };
    }
  }
  if (opts.kind === "text") {
    const last = r.lastInboundAt ? Date.parse(r.lastInboundAt) : 0;
    if (Date.now() - last > 24 * 3600 * 1000) {
      return {
        ok: false,
        reason: `${r.shop} hasn't messaged in the last 24 hours, so WhatsApp only allows an approved template.`,
      };
    }
  }

  // 4. Mode-specific limits.
  if (mode === "sandbox") {
    const allowed = env.whatsappAllowedRecipients().map((p) => toE164(p));
    if (!allowed.includes(phone)) {
      return {
        ok: false,
        reason: `${r.shop}'s number is not in the sandbox allowlist (WHATSAPP_ALLOWED_RECIPIENTS).`,
      };
    }
  }

  return { ok: true };
}
