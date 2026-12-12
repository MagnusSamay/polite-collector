import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { env } from "./env";
import { seedState } from "./seed";
import type { LedgerState, Retailer } from "./types";

// A tiny JSON-file ledger. Good for one process (dev, demo, `eve start`).
// Set DATA_DIR=memory for a throwaway in-memory ledger (evals do this).
// Production would move this to Postgres; nothing else would change.

let state: LedgerState | null = null;
let loadedFrom: string | null | undefined;

function file(): string | null {
  const dir = env.dataDir();
  return dir ? join(dir, "ledger.json") : null;
}

export function db(): LedgerState {
  const f = file();
  if (state && loadedFrom === f) return state;
  loadedFrom = f;
  if (f && existsSync(f)) {
    state = JSON.parse(readFileSync(f, "utf8")) as LedgerState;
  } else {
    state = seedState();
    save();
  }
  return state;
}

export function save(): void {
  const f = file();
  if (!f || !state) return;
  try {
    mkdirSync(join(f, ".."), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, f);
  } catch (error) {
    // Read-only filesystems (e.g. serverless) keep working from memory.
    console.warn("[ledger] could not persist, keeping in memory:", (error as Error).message);
  }
}

/** Reset to the seed (tests and `npm run reset`). */
export function resetLedger(): LedgerState {
  state = seedState();
  loadedFrom = file();
  save();
  return state;
}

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

export function outstanding(r: Retailer): number {
  return r.invoices.reduce((sum, i) => sum + (i.amount - i.paid), 0);
}

export function openInvoices(r: Retailer) {
  return r.invoices.filter((i) => i.amount - i.paid > 0);
}

/** Find by id, shop or owner name (case-insensitive, partial). */
export function findRetailer(query: string): Retailer | null {
  const q = query.trim().toLowerCase().replace(/[_-]/g, " ");
  if (!q) return null;
  const all = db().retailers;
  return (
    all.find((r) => r.id === query.trim().toLowerCase()) ??
    all.find((r) => r.owner.toLowerCase() === q || r.shop.toLowerCase() === q) ??
    all.find(
      (r) =>
        r.shop.toLowerCase().includes(q) ||
        r.owner.toLowerCase().includes(q) ||
        r.id.replace(/_/g, " ").includes(q),
    ) ??
    null
  );
}

export function requireRetailer(query: string): Retailer {
  const r = findRetailer(query);
  if (!r) {
    const names = db().retailers.map((x) => `${x.shop} (${x.id})`).join(", ");
    throw new Error(`No retailer matches "${query}". Known: ${names}`);
  }
  return r;
}

export function hasOpenDispute(retailerId: string): boolean {
  return db().disputes.some((d) => d.retailerId === retailerId && d.status === "open");
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}
