import type { Tier } from "./types";

// Mirrors of the WhatsApp templates you create in WhatsApp Manager (setup B3).
// The body text here is used only for previews and the outbox; Meta sends its
// own approved copy. Keep the two in sync.

export type TemplateName =
  | "payment_reminder_gentle"
  | "payment_reminder_due"
  | "payment_plan_offer"
  | "payment_reminder_gentle_v2"
  | "payment_reminder_due_v2"
  | "payment_plan_offer_v2"
  | "payment_received_thanks"
  | "new_owner_intro";

export interface TemplateDef {
  language: string;
  params: number;
  body: string;
  /** Dynamic URL buttons: Meta template "Visit website" button with URL https://<PUBLIC_URL>/eve/v1/pay/{{1}} */
  urlButtons?: number;
}

const PAY_LINE = "\nNeeche *Pay now* button se UPI se seedha bhej sakte hain.";

export const TEMPLATES: Record<TemplateName, TemplateDef> = {
  payment_reminder_gentle: {
    language: "hi",
    params: 4,
    body: "Namaste {{1}} ji 🙏 {{2}} ka pichhla hisaab {{3}} abhi baaki hai. Jab suvidha ho, dekh lijiyega. Dhanyavaad, {{4}} ki taraf se.",
  },
  payment_reminder_due: {
    language: "hi",
    params: 5,
    body: "Namaste {{1}} ji, {{2}} ke bill ({{3}}) ka {{4}} bhugtan baaki hai. Kripya is hafte tak kar dein. Koi sawaal ho toh isi number pe reply karein. {{5}} ki taraf se.",
  },
  payment_plan_offer: {
    language: "hi",
    params: 4,
    body: "Namaste {{1}} ji 🙏 Purana hisaab {{2}} baaki hai. Agar aasaan ho toh har hafte {{3}} ke hisaab se chuka sakte hain. Reply mein bata dijiye. {{4}} ki taraf se.",
  },
  // v2 = same text + a "Pay now" URL button (pay page with QR / UPI app).
  // Each needs its own Meta approval; until then v1 is used (see prepare()).
  payment_reminder_gentle_v2: {
    language: "hi",
    params: 4,
    urlButtons: 1,
    body: "Namaste {{1}} ji 🙏 {{2}} ka pichhla hisaab {{3}} abhi baaki hai. Jab suvidha ho, dekh lijiyega." + PAY_LINE + " Dhanyavaad, {{4}} ki taraf se.",
  },
  payment_reminder_due_v2: {
    language: "hi",
    params: 5,
    urlButtons: 1,
    body: "Namaste {{1}} ji, {{2}} ke bill ({{3}}) ka {{4}} bhugtan baaki hai. Kripya is hafte tak kar dein." + PAY_LINE + " Koi sawaal ho toh isi number pe reply karein. {{5}} ki taraf se.",
  },
  payment_plan_offer_v2: {
    language: "hi",
    params: 4,
    urlButtons: 1,
    body: "Namaste {{1}} ji 🙏 Purana hisaab {{2}} baaki hai. Agar aasaan ho toh har hafte {{3}} ke hisaab se chuka sakte hain." + PAY_LINE + " {{4}} ki taraf se.",
  },
  payment_received_thanks: {
    language: "hi",
    params: 4,
    body: "Dhanyavaad {{1}} ji 🙏 {{2}} mil gaye. Ab baaki: {{3}}. Agli baar bill number likh denge toh hisaab saaf rahega. {{4}} ki taraf se.",
  },
  new_owner_intro: {
    language: "hi",
    params: 2,
    body: "Namaste {{1}} ji, main {{2}}, aapki dukaan ke saath kai saal se kaam kar raha hoon. Nayi zimmedari ki badhai! Kabhi milkar baat karein?",
  },
};

/**
 * Reminder template per tier. `family` and `hold` have none ON PURPOSE:
 * those accounts are handled in person. Code that sends must refuse them
 * even if someone adds a template here (see guard.ts).
 */
export const REMINDER_TEMPLATE_BY_TIER: Partial<Record<Tier, TemplateName>> = {
  loyal_slow: "payment_reminder_gentle",
  standard: "payment_reminder_due",
  at_risk: "payment_plan_offer",
};

/** The pay-link version of a reminder template, if one exists. */
export const WITH_PAY_BUTTON: Partial<Record<TemplateName, TemplateName>> = {
  payment_reminder_gentle: "payment_reminder_gentle_v2",
  payment_reminder_due: "payment_reminder_due_v2",
  payment_plan_offer: "payment_plan_offer_v2",
};

export function fillTemplate(name: TemplateName, params: string[]): string {
  return TEMPLATES[name].body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? `{{${n}}}`);
}

/**
 * Check a template message before it can be approved or sent:
 * - the template exists locally and its language matches;
 * - in sandbox/live, Meta has approved it for this number
 *   (WHATSAPP_APPROVED_TEMPLATES lists name:language);
 * - the parameter count matches and every parameter is a non-empty single
 *   line within Meta's limits.
 */
export function validateTemplate(
  name: string,
  language: string,
  params: string[],
  mode: "off" | "sandbox" | "live",
  approved: string[],
  buttonParams: string[] = [],
): string | null {
  const t = TEMPLATES[name as TemplateName];
  if (!t) return `Template "${name}" does not exist.`;
  if (t.language !== language) return `Template ${name} is approved in "${t.language}", not "${language}".`;
  if (mode !== "off" && !approved.includes(`${name}:${language}`)) {
    return `Template ${name} (${language}) is not in WHATSAPP_APPROVED_TEMPLATES, so Meta has not approved it for this number.`;
  }
  if (params.length !== t.params) return `Template ${name} needs ${t.params} values, got ${params.length}.`;
  for (const [i, p] of params.entries()) {
    if (!p || !p.trim()) return `Template ${name} value {{${i + 1}}} is empty.`;
    if (/[\n\t]| {5,}/.test(p)) return `Template ${name} value {{${i + 1}}} has a line break, tab or long spaces.`;
    if (p.length > 1024) return `Template ${name} value {{${i + 1}}} is too long.`;
  }
  if (buttonParams.length !== (t.urlButtons ?? 0)) {
    return `Template ${name} needs ${t.urlButtons ?? 0} button value(s), got ${buttonParams.length}.`;
  }
  for (const b of buttonParams) {
    if (!/^[A-Za-z0-9_-]{10,64}$/.test(b)) return `Template ${name} has an invalid button value.`;
  }
  return null;
}
