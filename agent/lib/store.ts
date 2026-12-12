import { randomUUID } from "node:crypto";

import { q, type Queryable } from "./db";
import type { Invoice, Promise_, Retailer, Tier } from "./types";

// Reads the ledger from Postgres into plain views, and the pure money rules
// that work on them. Every amount anyone sees is computed here, from rows.

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export function now(): string {
  return new Date().toISOString();
}

export function today(): string {
  // Business runs on India time.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

// ---------------------------------------------------------------- pure rules

/** Everything still unpaid, disputed bills included. */
export function outstanding(r: Retailer): number {
  return r.invoices.reduce((sum, i) => sum + (i.amount - i.paid), 0);
}

export function openInvoices(r: Retailer): Invoice[] {
  return r.invoices.filter((i) => i.amount - i.paid > 0);
}

/** Bills a reminder may mention: unpaid and not disputed. None under a blanket dispute. */
export function collectibleInvoices(r: Retailer): Invoice[] {
  if (r.blanketDispute) return [];
  return openInvoices(r).filter((i) => !i.disputed);
}

/** The amount a reminder may ask for. Disputed and unverified amounts are excluded. */
export function collectible(r: Retailer): number {
  return collectibleInvoices(r).reduce((sum, i) => sum + (i.amount - i.paid), 0);
}

export function hasOpenDispute(r: Retailer): boolean {
  return r.blanketDispute || r.invoices.some((i) => i.disputed && i.amount - i.paid > 0);
}

// ---------------------------------------------------------------- loading

export async function loadRetailers(t: Queryable | null = null, ids?: string[]): Promise<Retailer[]> {
  const run = <T = any>(text: string, params?: unknown[]) => (t ? t.query<T>(text, params) : q<T>(text, params));
  const filter = ids ? `WHERE r.id = ANY($1)` : "";
  const args = ids ? [ids] : [];
  const rows = await run(
    `SELECT r.*,
       ph.value AS phone, coalesce(ph.verified,false) AS phone_verified,
       wa.value AS wa_id,
       coalesce(oi.status = 'opted_in', false) AS opt_in,
       EXISTS (SELECT 1 FROM disputes d WHERE d.retailer_id = r.id AND d.status = 'open' AND d.invoice_id IS NULL) AS blanket_dispute,
       (SELECT count(*)::int FROM payment_claims c WHERE c.retailer_id = r.id AND c.status = 'pending') AS pending_claims,
       (SELECT coalesce(sum(c.amount),0)::bigint FROM payment_claims c WHERE c.retailer_id = r.id AND c.status = 'pending') AS pending_claim_total
     FROM retailers r
     LEFT JOIN retailer_identities ph ON ph.retailer_id = r.id AND ph.kind = 'phone' AND ph.active
     LEFT JOIN retailer_identities wa ON wa.retailer_id = r.id AND wa.kind = 'whatsapp' AND wa.active
     LEFT JOIN LATERAL (SELECT status FROM whatsapp_optins o WHERE o.retailer_id = r.id ORDER BY created_at DESC, id DESC LIMIT 1) oi ON true
     ${filter}
     ORDER BY r.id`,
    args,
  );
  const inv = await run(
    `SELECT i.id, i.retailer_id, i.date, i.amount,
       coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.invoice_id = i.id),0)::bigint AS paid,
       EXISTS (SELECT 1 FROM disputes d WHERE d.invoice_id = i.id AND d.status = 'open') AS disputed
     FROM invoices i ${ids ? "WHERE i.retailer_id = ANY($1)" : ""}
     ORDER BY i.date, i.id`,
    args,
  );
  return rows.map((r: any) => ({
    id: r.id,
    shop: r.shop,
    owner: r.owner,
    area: r.area,
    tier: r.tier as Tier,
    phone: r.phone ?? null,
    phoneVerified: !!r.phone_verified,
    waId: r.wa_id ?? null,
    whatsappOptIn: !!r.opt_in,
    ownerChanged: !!r.owner_changed,
    creditLimit: r.credit_limit ?? null,
    lastInboundAt: r.last_inbound_at ? iso(r.last_inbound_at) : null,
    notes: r.notes ?? "",
    blanketDispute: !!r.blanket_dispute,
    pendingClaims: r.pending_claims ?? 0,
    pendingClaimTotal: Number(r.pending_claim_total ?? 0),
    invoices: inv
      .filter((i: any) => i.retailer_id === r.id)
      .map((i: any) => ({ id: i.id, date: day(i.date), amount: Number(i.amount), paid: Number(i.paid), disputed: !!i.disputed })),
  }));
}

export async function loadRetailer(id: string, t: Queryable | null = null): Promise<Retailer | null> {
  return (await loadRetailers(t, [id]))[0] ?? null;
}

export function matchRetailer(all: Retailer[], query: string): Retailer | null {
  const q = query.trim().toLowerCase().replace(/[_-]/g, " ");
  if (!q) return null;
  return (
    all.find((r) => r.id === query.trim().toLowerCase()) ??
    all.find((r) => r.owner.toLowerCase() === q || r.shop.toLowerCase() === q) ??
    all.find(
      (r) => r.shop.toLowerCase().includes(q) || r.owner.toLowerCase().includes(q) || r.id.replace(/_/g, " ").includes(q),
    ) ??
    null
  );
}

/** Find by id, shop or owner name (case-insensitive, partial). */
export async function findRetailer(query: string, t: Queryable | null = null): Promise<Retailer | null> {
  return matchRetailer(await loadRetailers(t), query);
}

export async function requireRetailer(query: string, t: Queryable | null = null): Promise<Retailer> {
  const all = await loadRetailers(t);
  const r = matchRetailer(all, query);
  if (!r) {
    const names = all.map((x) => `${x.shop} (${x.id})`).join(", ");
    throw new Error(`No retailer matches "${query}". Known: ${names}`);
  }
  return r;
}

export async function loadPromises(t: Queryable | null = null): Promise<Promise_[]> {
  const run = t ? t.query.bind(t) : q;
  const rows = await run(`SELECT * FROM promises ORDER BY created_at`);
  return rows.map((p: any) => ({
    id: p.id,
    retailerId: p.retailer_id,
    amount: Number(p.amount),
    dueDate: day(p.due_date),
    source: p.source,
    status: p.status,
    createdAt: iso(p.created_at),
  }));
}

// ---------------------------------------------------------------- audit

export interface Actor {
  id: string; // principalId, e.g. "telegram:111" or "app"
  role: string;
}

/** Append-only audit trail. Never pass tokens or full phone numbers in `detail`. */
export async function audit(
  t: Queryable | null,
  actor: Actor,
  action: string,
  entity: string,
  entityId: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  const run = t ? t.query.bind(t) : q;
  await run(`INSERT INTO audit_log (actor, role, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6)`, [
    actor.id,
    actor.role,
    action,
    entity,
    entityId,
    JSON.stringify(detail),
  ]);
}
