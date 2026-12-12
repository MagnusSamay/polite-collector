import { isUniqueViolation, type Queryable } from "./db";
import { rupees } from "./money";
import { audit, loadRetailer, newId, openInvoices, outstanding, today, type Actor } from "./store";

// Payment claims ("bhej diya", a UPI screenshot) are NOT payments. They wait
// as pending claims until Gurpreet checks the bank and confirms (fully or
// partly) or rejects them. Only confirmation writes to payments.

export interface ClaimInput {
  retailerId: string | null; // null: sender not matched to a shop
  amount: number | null;
  reference: string | null; // UPI ref / cheque no. / bill no. the retailer quoted
  source: "retailer" | "salesman" | "owner";
  rawText: string;
}

export interface ClaimResult {
  id: string;
  status: "pending" | "duplicate";
  duplicateOf: string | null;
  issues: string[];
}

const normRef = (s: string | null) => (s ? s.replace(/\s+/g, "").toUpperCase().slice(0, 64) : null);

export async function createClaim(t: Queryable, c: ClaimInput, actor: Actor): Promise<ClaimResult> {
  const reference = normRef(c.reference);
  const issues: string[] = [];
  let duplicateOf: string | null = null;

  if (!c.retailerId) issues.push("unknown_sender");
  if (c.amount === null) issues.push("no_amount");

  if (c.retailerId) {
    // Duplicate: same reference already claimed or paid, or same amount claimed in the last 48 hours.
    if (reference) {
      const [dup] = await t.query(
        `SELECT id FROM payment_claims WHERE retailer_id = $1 AND reference = $2 AND status <> 'rejected' ORDER BY created_at LIMIT 1`,
        [c.retailerId, reference],
      );
      const [paid] = await t.query(`SELECT id FROM payments WHERE retailer_id = $1 AND reference = $2 LIMIT 1`, [c.retailerId, reference]);
      if (dup) duplicateOf = dup.id;
      else if (paid) issues.push("reference_already_paid");
    }
    if (!duplicateOf && c.amount !== null) {
      const [dup] = await t.query(
        `SELECT id FROM payment_claims WHERE retailer_id = $1 AND amount = $2 AND status IN ('pending','confirmed','partially_confirmed')
           AND created_at > now() - interval '48 hours' ORDER BY created_at LIMIT 1`,
        [c.retailerId, c.amount],
      );
      if (dup) duplicateOf = dup.id;
    }
    const r = await loadRetailer(c.retailerId, t);
    if (r) {
      if (reference && /^INV-?\d+$/i.test(reference) && !r.invoices.some((i) => normRef(i.id) === reference)) {
        issues.push("bill_not_found");
      }
      if (c.amount !== null && c.amount > outstanding(r)) issues.push("amount_exceeds_due");
    }
  }

  const id = newId("cl");
  const status = duplicateOf ? "duplicate" : "pending";
  await t.query(
    `INSERT INTO payment_claims (id, retailer_id, amount, reference, source, raw_text, status, duplicate_of, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, c.retailerId, c.amount, reference, c.source, c.rawText.slice(0, 1000), status, duplicateOf, actor.id],
  );
  await audit(t, actor, "claim_created", "payment_claims", id, { retailerId: c.retailerId, amount: c.amount, status, issues });
  return { id, status, duplicateOf, issues };
}

export interface PaymentInput {
  retailerId: string;
  amount: number;
  method: "cash" | "upi" | "bank" | "cheque";
  reference: string | null;
  invoiceIds?: string[]; // pay these bills first; then oldest undisputed; then disputed
  claimId?: string | null;
}

/** Write a confirmed payment and allocate it to bills. Caller holds the approval. */
export async function applyPayment(t: Queryable, p: PaymentInput, actor: Actor) {
  // Serialize money changes per retailer.
  await t.query(`SELECT id FROM retailers WHERE id = $1 FOR UPDATE`, [p.retailerId]);
  const r = await loadRetailer(p.retailerId, t);
  if (!r) throw new Error(`Unknown retailer ${p.retailerId}.`);
  if (!Number.isInteger(p.amount) || p.amount <= 0) throw new Error("Amount must be a whole number of rupees above zero.");
  const due = outstanding(r);
  if (p.amount > due) throw new Error(`${rupees(p.amount)} is more than ${r.shop}'s dues of ${rupees(due)}.`);

  const open = openInvoices(r);
  const wanted = new Set((p.invoiceIds ?? []).map((s) => s.toUpperCase()));
  for (const id of wanted) {
    if (!open.some((i) => i.id.toUpperCase() === id)) throw new Error(`Bill ${id} is not an open bill of ${r.shop}.`);
  }
  const order = [
    ...open.filter((i) => wanted.has(i.id.toUpperCase())),
    ...open.filter((i) => !wanted.has(i.id.toUpperCase()) && !i.disputed),
    ...open.filter((i) => !wanted.has(i.id.toUpperCase()) && i.disputed),
  ];

  const id = newId("pay");
  try {
    await t.query(
      `INSERT INTO payments (id, retailer_id, amount, date, method, reference, claim_id, confirmed_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, r.id, p.amount, today(), p.method, normRef(p.reference), p.claimId ?? null, actor.id],
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error(`A payment with reference ${p.reference} (or this claim) is already recorded.`);
    throw e;
  }
  let left = p.amount;
  const allocations: Array<{ bill: string; amount: number }> = [];
  for (const inv of order) {
    if (left <= 0) break;
    const take = Math.min(left, inv.amount - inv.paid);
    await t.query(`INSERT INTO payment_allocations (payment_id, invoice_id, amount) VALUES ($1,$2,$3)`, [id, inv.id, take]);
    allocations.push({ bill: inv.id, amount: take });
    left -= take;
  }
  await audit(t, actor, "payment_confirmed", "payments", id, { retailerId: r.id, amount: p.amount, method: p.method, allocations, claimId: p.claimId ?? null });
  const after = await loadRetailer(r.id, t);
  return { paymentId: id, shop: r.shop, received: rupees(p.amount), allocations, nowDue: rupees(outstanding(after!)) };
}
