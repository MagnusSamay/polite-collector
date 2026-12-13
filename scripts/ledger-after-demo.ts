// Prints each shop's ledger after the demo step "Jain bhej diya 25000" → confirmed.
// Run: DATA_DIR=memory DATABASE_URL= node --import tsx scripts/ledger-after-demo.ts > submission/ledger-after-demo.json
import { tx, q, closeDb } from "../agent/lib/db";
import { loadRetailers, outstanding, collectible } from "../agent/lib/store";
import { createClaim, applyPayment } from "../agent/lib/claims";
import { focusList } from "../agent/lib/insights";
const actor = { id: "script:owner", role: "owner" } as any;
// Same demo step as README example (b): Jain says 25,000 sent; Gurpreet confirms it.
const claim = await tx((t) => createClaim(t, { retailerId: "jain", amount: 25000, reference: null, source: "owner", rawText: "Jain bhej diya 25000" }, actor));
// Same writes as the confirm_claim tool after Approve: apply the payment, then close the claim.
await tx(async (t) => {
  await applyPayment(t, { retailerId: "jain", amount: 25000, method: "upi", reference: null, claimId: claim.id }, actor);
  await t.query("UPDATE payment_claims SET status = 'confirmed', confirmed_amount = 25000, resolved_by = 'script:owner', resolved_at = now() WHERE id = $1", [claim.id]);
});
const pending = await q<{ retailer_id: string; s: number }>("SELECT retailer_id, coalesce(sum(amount),0)::bigint AS s FROM payment_claims WHERE status = 'pending' GROUP BY retailer_id");
const pend = new Map(pending.map((p) => [p.retailer_id, Number(p.s)]));
const focus = new Map((await focusList(20)).map((f) => [f.retailerId, f]));
const rs = await loadRetailers();
const rows = rs.map((r) => ({
  shop: r.shop, tier: r.tier, total: outstanding(r),
  disputed: r.invoices.filter((i) => i.disputed).reduce((a, i) => a + i.amount - i.paid, 0),
  unallocated: pend.get(r.id) ?? 0, collectible: collectible(r),
  action: focus.get(r.id)?.action ?? "",
  bills: r.invoices.map((i) => `${i.id}: ${i.amount} paid ${i.paid}${i.disputed ? " (disputed)" : ""}`).join("; "),
}));
console.log(JSON.stringify(rows, null, 1));
await closeDb();
