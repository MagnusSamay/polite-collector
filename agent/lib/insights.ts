import { rupees } from "./money";
import { daysBetween, db, hasOpenDispute, openInvoices, outstanding, today } from "./store";
import type { Retailer } from "./types";

export interface FocusItem {
  retailerId: string;
  shop: string;
  tier: Retailer["tier"];
  due: string;
  oldestBillDays: number;
  brokenPromises: number;
  action: string;
  score: number;
}

function oldestDays(r: Retailer): number {
  const open = openInvoices(r);
  if (open.length === 0) return 0;
  return Math.max(...open.map((i) => daysBetween(i.date, today())));
}

function suggestedAction(r: Retailer): string {
  if (r.tier === "family") return "Talk in person (family). No messages.";
  if (r.tier === "hold" || hasOpenDispute(r.id)) return "On hold: sort out the dispute first.";
  if (r.ownerChanged) return "New owner: Bittu to verify the number; send the intro (no amount).";
  if (r.tier === "at_risk") return "Offer a weekly plan (payment_plan_offer).";
  if (r.tier === "loyal_slow") return "Gentle nudge only.";
  return "Standard reminder this week.";
}

/** Who to focus on this week: amount × age, plus broken promises. */
export function focusList(limit = 5): FocusItem[] {
  const s = db();
  return s.retailers
    .filter((r) => outstanding(r) > 0)
    .map((r) => {
      const broken = s.promises.filter((p) => p.retailerId === r.id && p.status === "broken").length;
      const age = oldestDays(r);
      const holdFactor = r.tier === "hold" ? 0.2 : 1;
      const score = Math.round((outstanding(r) / 1000) * (1 + age / 60) * (1 + broken * 0.5) * holdFactor);
      return {
        retailerId: r.id,
        shop: r.shop,
        tier: r.tier,
        due: rupees(outstanding(r)),
        oldestBillDays: age,
        brokenPromises: broken,
        action: suggestedAction(r),
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Mark promises past their date with no payment as broken. Returns newly broken ones. */
export function sweepPromises() {
  const s = db();
  const t = today();
  const broken = [];
  for (const p of s.promises) {
    if (p.status !== "open" || p.dueDate >= t) continue;
    const paidSince = s.payments
      .filter((x) => x.retailerId === p.retailerId && x.status === "confirmed" && x.createdAt >= p.createdAt)
      .reduce((sum, x) => sum + x.amount, 0);
    if (paidSince >= p.amount) {
      p.status = "kept";
    } else {
      p.status = "broken";
      const r = s.retailers.find((x) => x.id === p.retailerId);
      broken.push({ promiseId: p.id, shop: r?.shop ?? p.retailerId, amount: rupees(p.amount), dueDate: p.dueDate, paidSince: rupees(paidSince) });
    }
  }
  return broken;
}

/** Bittu's visit order for today: area by area, biggest dues first. Family included (in person is fine). */
export function bittuRoute() {
  const s = db();
  return s.retailers
    .filter((r) => outstanding(r) > 0 || r.ownerChanged)
    .sort((a, b) => a.area.localeCompare(b.area) || outstanding(b) - outstanding(a))
    .map((r) => ({
      retailerId: r.id,
      shop: r.shop,
      area: r.area,
      due: rupees(outstanding(r)),
      todo: r.ownerChanged
        ? "Meet the new owner. Get their number and ask: Hisaab WhatsApp pe bhej dein?"
        : !r.whatsappOptIn
          ? "Ask: Hisaab WhatsApp pe bhej dein?"
          : r.tier === "family"
            ? "Just a friendly visit. Gurpreet handles money talk."
            : "Collect or note a promise date.",
    }));
}
