import { AsyncLocalStorage } from "node:async_hooks";

// Judge mode: every Telegram chat that is not Gurpreet's or Bittu's gets its
// own copy of the demo ledger, in its own Postgres schema (judge_<chatId>).
// The schema for the current call lives here; db.ts scopes every query to it.
// null = the real ledger (public schema).

const store = new AsyncLocalStorage<{ schema: string | null }>();

/** Schema name for a judge's Telegram chat. Private chat ids are positive integers. */
export function judgeSchema(chatId: string): string {
  if (!/^\d{1,20}$/.test(chatId)) throw new Error(`Not a private Telegram chat id: ${chatId}`);
  return `judge_${chatId}`;
}

export function currentTenant(): string | null {
  return store.getStore()?.schema ?? null;
}

/**
 * Bind the tenant for the rest of the current async call (tool execute,
 * approval request). Always called with an explicit value, so a reused
 * context can't keep a previous caller's tenant.
 */
export function enterTenant(schema: string | null): void {
  store.enterWith({ schema });
}

/** Run `fn` with a tenant bound (tests, Telegram hooks). */
export function runInTenant<T>(schema: string | null, fn: () => T): T {
  return store.run({ schema }, fn);
}
