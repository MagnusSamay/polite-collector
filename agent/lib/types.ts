export type Tier = "loyal_slow" | "standard" | "at_risk" | "family" | "hold";

export interface Invoice {
  id: string; // bill number, e.g. "INV-1042"
  date: string; // ISO date
  amount: number;
  paid: number;
}

export interface Retailer {
  id: string;
  shop: string;
  owner: string; // name used in greetings ("Arora")
  area: string;
  tier: Tier;
  phone: string | null; // E.164
  phoneVerified: boolean;
  whatsappOptIn: boolean;
  ownerChanged?: boolean; // shop changed hands; intro first, no amounts
  lastInboundAt?: string | null; // last WhatsApp message from the retailer (ISO)
  notes?: string;
  invoices: Invoice[];
}

export interface Promise_ {
  id: string;
  retailerId: string;
  amount: number;
  dueDate: string; // ISO date
  source: "gurpreet" | "bittu" | "retailer";
  status: "open" | "kept" | "broken";
  createdAt: string;
}

export interface Payment {
  id: string;
  retailerId: string;
  amount: number;
  date: string;
  method: string;
  status: "pending" | "confirmed";
  note?: string;
  createdAt: string;
}

export interface Dispute {
  id: string;
  retailerId: string;
  invoiceId?: string;
  reason: string;
  status: "open" | "resolved";
  createdAt: string;
  by: string;
}

export type OutboxStatus =
  | "simulated" // WHATSAPP_MODE=off: preview only, nothing left the app
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export interface OutboxEntry {
  id: string;
  key: string; // idempotency key
  retailerId: string;
  channel: "whatsapp";
  mode: "off" | "sandbox" | "live";
  kind: "template" | "text";
  template?: string;
  params?: string[];
  preview: string; // exactly what the retailer reads
  amount?: number;
  to: string | null;
  status: OutboxStatus;
  waMessageId?: string;
  errorCode?: number | string;
  errorText?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PendingChange {
  id: string;
  retailerId: string;
  kind: "phone" | "optIn" | "promise";
  value: unknown;
  by: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface InboundNote {
  id: string;
  retailerId: string | null;
  from: string;
  text: string;
  hasImage: boolean;
  createdAt: string;
}

export interface LedgerState {
  version: 1;
  retailers: Retailer[];
  promises: Promise_[];
  payments: Payment[];
  disputes: Dispute[];
  outbox: OutboxEntry[];
  pending: PendingChange[];
  inbound: InboundNote[];
}
