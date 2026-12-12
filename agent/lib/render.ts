import { env } from "./env";
import { rupees, roundUp } from "./money";
import { db, openInvoices, outstanding } from "./store";
import { fillTemplate, REMINDER_TEMPLATE_BY_TIER, type TemplateName } from "./templates";
import type { Retailer } from "./types";
import type { SendKind } from "./guard";

// Every amount, name and bill number a retailer reads comes from HERE,
// read from the ledger. The model never supplies numbers.

export interface RenderedMessage {
  kind: "template" | "text";
  template?: TemplateName;
  params?: string[];
  preview: string;
  amount?: number;
}

/** Weekly instalment offered to at-risk shops: about 8 weeks, rounded up to ₹5,000. */
export function weeklyInstalment(total: number): number {
  return Math.max(5000, roundUp(total / 8, 5000));
}

export function renderTemplate(r: Retailer, kind: Exclude<SendKind, "text">): RenderedMessage | { error: string } {
  const sender = env.senderName();
  const due = outstanding(r);

  if (kind === "intro") {
    const params = [r.owner, sender];
    return { kind: "template", template: "new_owner_intro", params, preview: fillTemplate("new_owner_intro", params) };
  }

  if (kind === "thanks") {
    const last = [...db().payments]
      .filter((p) => p.retailerId === r.id && p.status === "confirmed")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!last) return { error: `No confirmed payment from ${r.shop} to thank them for.` };
    const params = [r.owner, rupees(last.amount), rupees(due), sender];
    return {
      kind: "template",
      template: "payment_received_thanks",
      params,
      preview: fillTemplate("payment_received_thanks", params),
      amount: last.amount,
    };
  }

  const template = REMINDER_TEMPLATE_BY_TIER[r.tier];
  if (!template) return { error: `No reminder template exists for the "${r.tier}" tier.` };

  let params: string[];
  switch (template) {
    case "payment_reminder_gentle":
      params = [r.owner, r.shop, rupees(due), sender];
      break;
    case "payment_reminder_due":
      params = [r.owner, r.shop, openInvoices(r).map((i) => i.id).join(", "), rupees(due), sender];
      break;
    case "payment_plan_offer":
      params = [r.owner, rupees(due), rupees(weeklyInstalment(due)), sender];
      break;
    default:
      return { error: `Template ${template} is not a reminder.` };
  }
  return { kind: "template", template, params, preview: fillTemplate(template, params), amount: due };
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
  const due = outstanding(r);
  const values: Record<string, string> = {
    name: r.owner,
    shop: r.shop,
    due: rupees(due),
    invoices: openInvoices(r).map((i) => i.id).join(", "),
    sender: env.senderName(),
  };
  const preview = draft.replace(/\{\{\s*(name|shop|due|invoices|sender)\s*\}\}/g, (_, k: string) => values[k]!);
  return { kind: "text", preview, amount: /\{\{\s*due\s*\}\}/.test(draft) ? due : undefined };
}
