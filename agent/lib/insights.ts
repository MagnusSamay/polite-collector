import { q, tx } from "./db";
import { rupees } from "./money";
import { audit, collectible, daysBetween, hasOpenDispute, loadRetailers, openInvoices, outstanding, today } from "./store";
import type { Retailer } from "./types";

export interface FocusItem {
  retailerId: string;
  shop: string;
  tier: Retailer["tier"];
  due: string;
  collectible: string;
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
  if (r.tier === "hold" || r.blanketDispute) return "On hold: sort out the dispute first.";
  if (r.pendingClaims > 0) return "Says they paid: check the bank, then confirm or reject the claim.";
  if (r.ownerChanged) return "New owner: Bittu to verify the number; send the intro (no amount).";
  if (hasOpenDispute(r)) return "Part disputed: remind only for the undisputed bills.";
  if (r.tier === "at_risk") return "Offer a weekly plan (payment_plan_offer).";
  if (r.tier === "loyal_slow") return "Gentle nudge only.";
  return "Standard reminder this week.";
}

/** Who to focus on this week: amount × age, plus broken promises. */
export async function focusList(limit = 5): Promise<FocusItem[]> {
  const retailers = await loadRetailers();
  const broken = await q<{ retailer_id: string; n: number }>(
    `SELECT retailer_id, count(*)::int AS n FROM promises WHERE status = 'broken' GROUP BY retailer_id`,
  );
  const brokenBy = new Map(broken.map((b) => [b.retailer_id, b.n]));
  return retailers
    .filter((r) => outstanding(r) > 0)
    .map((r) => {
      const b = brokenBy.get(r.id) ?? 0;
      const age = oldestDays(r);
      const holdFactor = r.tier === "hold" ? 0.2 : 1;
      const score = Math.round((outstanding(r) / 1000) * (1 + age / 60) * (1 + b * 0.5) * holdFactor);
      return {
        retailerId: r.id,
        shop: r.shop,
        tier: r.tier,
        due: rupees(outstanding(r)),
        collectible: rupees(collectible(r)),
        oldestBillDays: age,
        brokenPromises: b,
        action: suggestedAction(r),
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Mark promises past their date with no payment as broken. Returns newly broken ones. */
export async function sweepPromises() {
  return tx(async (t) => {
    const due = await t.query(
      `SELECT p.id, p.retailer_id, p.amount, p.due_date::text AS due_date, p.created_at, r.shop,
         coalesce((SELECT sum(x.amount) FROM payments x WHERE x.retailer_id = p.retailer_id AND x.created_at >= p.created_at),0)::bigint AS paid_since
       FROM promises p JOIN retailers r ON r.id = p.retailer_id
       WHERE p.status = 'open' AND p.due_date < $1::date
       FOR UPDATE OF p`,
      [today()],
    );
    const broken = [];
    for (const p of due) {
      const kept = Number(p.paid_since) >= Number(p.amount);
      await t.query(`UPDATE promises SET status = $2 WHERE id = $1`, [p.id, kept ? "kept" : "broken"]);
      await audit(t, { id: "app:promise-check", role: "app" }, kept ? "promise_kept" : "promise_broken", "promises", p.id);
      if (!kept) {
        broken.push({ promiseId: p.id, shop: p.shop, amount: rupees(Number(p.amount)), dueDate: p.due_date, paidSince: rupees(Number(p.paid_since)) });
      }
    }
    return broken;
  });
}

/** Bittu's visit order for today: area by area, biggest dues first. Family included (in person is fine). */
export async function bittuRoute() {
  const retailers = await loadRetailers();
  return retailers
    .filter((r) => outstanding(r) > 0 || r.ownerChanged)
    .sort((a, b) => a.area.localeCompare(b.area) || outstanding(b) - outstanding(a))
    .map((r) => ({
      retailerId: r.id,
      shop: r.shop,
      area: r.area,
      due: rupees(outstanding(r)),
      todo: r.ownerChanged
        ? "Meet the new owner. Get their number and ask: Hisaab WhatsApp pe bhej dein?"
        : !r.phoneVerified
          ? "Confirm their phone number."
          : !r.whatsappOptIn
            ? "Ask: Hisaab WhatsApp pe bhej dein?"
            : r.tier === "family"
              ? "Just a friendly visit. Gurpreet handles money talk."
              : "Collect or note a promise date.",
    }));
}
