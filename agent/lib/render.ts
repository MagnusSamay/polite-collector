import { env } from "./env";
import { rupees, roundUp } from "./money";
import { collectible, collectibleInvoices } from "./store";
import { fillTemplate, REMINDER_TEMPLATE_BY_TIER, TEMPLATES, type TemplateName } from "./templates";
import type { Retailer } from "./types";
import type { SendKind } from "./guard";

// Every amount, name and bill number a retailer reads comes from HERE,
// computed from ledger rows. The model never supplies numbers.
// Reminder amounts exclude disputed bills and are never reduced by an
// unverified claim (a pending claim blocks reminders instead, see guard.ts).

export interface RenderedMessage {
  kind: "template" | "text";
  template?: TemplateName;
  language?: string;
  params?: string[];
  preview: string;
  amount?: number;
  /** For reminders: what a UPI pay link would ask for, and which bills it covers. */
  pay?: { amount: number; bills: string[] };
  /** Set when the message carries a pay-link button (see outbox.prepare). */
  buttonParams?: string[];
  payUpi?: string;
  payUrl?: string;
}

/** Facts from the ledger that some templates need besides the retailer view. */
export interface RenderFacts {
  lastConfirmedPayment?: number | null;
}

/** Weekly instalment offered to at-risk shops: about 8 weeks, rounded up to ₹5,000. */
export function weeklyInstalment(total: number): number {
  return Math.max(5000, roundUp(total / 8, 5000));
}

function tpl(template: TemplateName, params: string[], amount?: number, pay?: RenderedMessage["pay"]): RenderedMessage {
  return {
    kind: "template",
    template,
    language: TEMPLATES[template].language,
    params,
    preview: fillTemplate(template, params),
    amount,
    pay,
  };
}

export function renderTemplate(
  r: Retailer,
  kind: Exclude<SendKind, "text">,
  facts: RenderFacts = {},
): RenderedMessage | { error: string } {
  const sender = env.senderName();
  const due = collectible(r);

  if (kind === "intro") return tpl("new_owner_intro", [r.owner, sender]);

  if (kind === "thanks") {
    const last = facts.lastConfirmedPayment;
    if (!last) return { error: `No confirmed payment from ${r.shop} to thank them for.` };
    return tpl("payment_received_thanks", [r.owner, rupees(last), rupees(due), sender], last);
  }

  const template = REMINDER_TEMPLATE_BY_TIER[r.tier];
  if (!template) return { error: `No reminder template exists for the "${r.tier}" tier.` };

  const bills = collectibleInvoices(r).map((i) => i.id);
  switch (template) {
    case "payment_reminder_gentle":
      return tpl(template, [r.owner, r.shop, rupees(due), sender], due, { amount: due, bills });
    case "payment_reminder_due":
      return tpl(template, [r.owner, r.shop, bills.join(", "), rupees(due), sender], due, { amount: due, bills });
    case "payment_plan_offer": {
      // The pay link asks for ONE instalment, never more than what is due.
      const weekly = weeklyInstalment(due);
      return tpl(template, [r.owner, rupees(due), rupees(weekly), sender], due, { amount: Math.min(weekly, due), bills });
    }
    default:
      return { error: `Template ${template} is not a reminder.` };
  }
}

/**
 * Free text (only inside WhatsApp's 24-hour window). The draft may use the
 * slots {{name}}, {{shop}}, {{due}}, {{invoices}}, {{sender}}; any digits or
 * rupee amounts typed by hand are refused so a number can't be invented.
 */
export function renderFreeText(r: Retailer, draft: string): RenderedMessage | { error: string } {
  const withoutSlots = draft.replace(/\{\{\s*(name|shop|due|invoices|sender)\s*\}\}/g, "");
  if (/[₹]|\b(rs\.?|inr)\b|\d/i.test(withoutSlots)) {
    return { error: "Free text may not contain numbers or amounts. Use {{due}} or {{invoices}} slots instead." };
  }
  if (/\{\{|\}\}/.test(withoutSlots)) return { error: "Unknown {{slot}} in the draft." };
  const due = collectible(r);
  const values: Record<string, string> = {
    name: r.owner,
    shop: r.shop,
    due: rupees(due),
    invoices: collectibleInvoices(r).map((i) => i.id).join(", "),
    sender: env.senderName(),
  };
  const preview = draft.replace(/\{\{\s*(name|shop|due|invoices|sender)\s*\}\}/g, (_, k: string) => values[k]!);
  return { kind: "text", preview, amount: /\{\{\s*due\s*\}\}/.test(draft) ? due : undefined };
}
