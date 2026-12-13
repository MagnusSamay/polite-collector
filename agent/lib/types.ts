// In-memory views assembled from Postgres rows (see ledger.ts).
// Pure business rules (guard, render, insights) work on these views.

export type Tier = "loyal_slow" | "standard" | "at_risk" | "family" | "hold";

export interface Invoice {
  id: string; // bill number, e.g. "INV-1042"
  date: string; // YYYY-MM-DD
  amount: number;
  paid: number; // sum of confirmed payment allocations
  disputed: boolean; // an open dispute names this bill
}

export interface Retailer {
  id: string;
  shop: string;
  owner: string; // name used in greetings ("Arora")
  area: string;
  tier: Tier;
  phone: string | null; // active phone identity, E.164
  phoneVerified: boolean;
  waId: string | null; // active WhatsApp routing id (as Meta reports it)
  whatsappOptIn: boolean;
  ownerChanged: boolean;
  creditLimit: number | null;
  lastInboundAt: string | null;
  notes: string;
  invoices: Invoice[];
  blanketDispute: boolean; // an open dispute with no bill number
  pendingClaims: number; // unverified payment claims
  pendingClaimTotal: number;
}

export interface Promise_ {
  id: string;
  retailerId: string;
  amount: number;
  dueDate: string;
  source: "gurpreet" | "bittu" | "retailer";
  status: "open" | "kept" | "broken";
  createdAt: string;
}

export type OutboxStatus =
  | "simulated" // WHATSAPP_MODE=off: preview only, nothing left the app
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "unknown" // the send may or may not have reached Meta: never retried automatically
  | "cancelled";

export interface OutboxEntry {
  id: string;
  idemKey: string;
  approvalId: string | null;
  retailerId: string;
  mode: "off" | "sandbox" | "live";
  kind: "template" | "text";
  template: string | null;
  language: string | null;
  params: string[] | null;
  buttonParams: string[] | null;
  payToken: string | null;
  payUpi: string | null;
  preview: string;
  amount: number | null;
  fingerprint: string;
  toPhone: string | null;
  toWaId: string | null;
  status: OutboxStatus;
  attempts: number;
  waMessageId: string | null;
  errorCode: string | null;
  errorText: string | null;
  createdAt: string;
  updatedAt: string;
}
