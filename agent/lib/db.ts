import { env } from "./env";
import { MIGRATIONS } from "./schema";
import { currentTenant } from "./tenant";

// One Postgres for all money state.
// - DATABASE_URL set  → node-postgres pool (production: Neon, RDS, …).
// - otherwise          → PGlite: real Postgres compiled to WASM, in-process,
//                        no credentials. DATA_DIR=memory keeps it in RAM.
// Both run the same SQL, so tests and evals exercise the production schema.
// Drivers are loaded on first use to keep the deployed bundle small.

export interface Queryable {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>;
}

interface Backend extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

let backend: Promise<Backend> | null = null;
let backendKey: string | null = null;

function key(): string {
  return env.databaseUrl() ? "pg" : `pglite:${env.dataDir() ?? "memory"}`;
}

async function openPg(url: string): Promise<Backend> {
  const { default: pg } = await import("pg");
  // bigint → number: amounts are whole rupees, far below 2^53.
  pg.types.setTypeParser(20, (v: string) => Number(v));
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const wrap = (c: { query: (t: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Queryable => ({
    async query(text, params) {
      return (await c.query(text, params as any[])).rows;
    },
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(wrap(client));
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openPglite(dir: string | null): Promise<Backend> {
  const { PGlite, types } = await import("@electric-sql/pglite");
  const opts = { parsers: { [types.INT8]: (v: string) => Number(v) } };
  if (dir) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true }); // PGlite creates only the last folder
  }
  const db = dir ? new PGlite(`${dir}/pglite`, opts) : new PGlite(opts);
  const wrap = (c: { query: (t: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Queryable => ({
    async query(text, params) {
      return (await c.query(text, params)).rows;
    },
  });
  return {
    ...wrap(db),
    transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
    close: () => db.close(),
  };
}

async function open(): Promise<Backend> {
  const url = env.databaseUrl();
  const b = url ? await openPg(url) : await openPglite(env.dataDir());
  await migrate(b);
  return b;
}

async function migrate(b: Backend, forceSeed = false): Promise<void> {
  await b.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  for (const [i, sql] of MIGRATIONS.entries()) {
    await b.transaction(async (tx) => {
      // Lock so two instances starting together don't both migrate.
      await tx.query(`LOCK TABLE schema_migrations IN EXCLUSIVE MODE`);
      const done = await tx.query(`SELECT 1 FROM schema_migrations WHERE id = $1`, [i + 1]);
      if (done.length) return;
      for (const stmt of splitSql(sql)) await tx.query(stmt);
      await tx.query(`INSERT INTO schema_migrations (id) VALUES ($1)`, [i + 1]);
    });
  }
  const { seedIfEmpty } = await import("./seed");
  await seedIfEmpty(b, forceSeed);
}

// ---------------------------------------------------------------- judge ledgers
// A judge's queries run inside a transaction that sets search_path to their
// schema ONLY (no public fallback), so an unqualified table name can never
// reach the real ledger.

const SCHEMA_RE = /^judge_\d{1,20}$/;
const ready = new Map<string, Promise<void>>();

function scoped(b: Backend, schema: string): Backend {
  if (!SCHEMA_RE.test(schema)) throw new Error(`Bad tenant schema: ${schema}`);
  const enter = (t: Queryable) => t.query(`SET LOCAL search_path TO ${schema}`);
  return {
    query: (text, params) =>
      b.transaction(async (t) => {
        await enter(t);
        return t.query(text, params);
      }),
    transaction: (fn) =>
      b.transaction(async (t) => {
        await enter(t);
        return fn(t);
      }),
    close: () => b.close(),
  };
}

async function createTenant(b: Backend, schema: string): Promise<void> {
  try {
    await b.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e; // another instance created it first
  }
  await migrate(scoped(b, schema), true);
}

function ensureTenant(b: Backend, schema: string): Promise<void> {
  let p = ready.get(schema);
  if (!p) {
    p = createTenant(b, schema).catch((e) => {
      ready.delete(schema);
      throw e;
    });
    ready.set(schema, p);
  }
  return p;
}

/** Postgres undefined-table: the schema was reset by another instance. */
function isUndefinedTable(e: unknown): boolean {
  return (e as { code?: string })?.code === "42P01";
}

async function inTenant<T>(schema: string, fn: (b: Backend) => Promise<T>): Promise<T> {
  const b = await get();
  await ensureTenant(b, schema);
  try {
    return await fn(scoped(b, schema));
  } catch (e) {
    if (!isUndefinedTable(e)) throw e;
    ready.delete(schema);
    await ensureTenant(b, schema);
    return fn(scoped(b, schema));
  }
}

/** Drop a judge's ledger and seed a fresh one. */
export async function resetTenant(schema: string): Promise<void> {
  if (!SCHEMA_RE.test(schema)) throw new Error(`Bad tenant schema: ${schema}`);
  const b = await get();
  ready.delete(schema);
  await b.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await ensureTenant(b, schema);
}

function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function get(): Promise<Backend> {
  const k = key();
  if (!backend || backendKey !== k) {
    backendKey = k;
    backend = open().catch((e) => {
      backend = null;
      throw e;
    });
  }
  return backend;
}

/** Run one statement outside a transaction. */
export async function q<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]> {
  const schema = currentTenant();
  if (schema) return inTenant(schema, (b) => b.query<T>(text, params));
  return (await get()).query<T>(text, params);
}

/** Run one statement on the real ledger, whatever tenant is bound (webhook de-dup, caps). */
export async function qPublic<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]> {
  return (await get()).query<T>(text, params);
}

/** Run `fn` in one transaction: all of it commits, or none of it. */
export async function tx<T>(fn: (t: Queryable) => Promise<T>): Promise<T> {
  const schema = currentTenant();
  if (schema) return inTenant(schema, (b) => b.transaction(fn));
  return (await get()).transaction(fn);
}

/** Close the connection (tests). */
export async function closeDb(): Promise<void> {
  if (!backend) return;
  const b = await backend;
  backend = null;
  ready.clear();
  await b.close();
}

/** Postgres unique-violation. */
export function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string })?.code === "23505";
}
