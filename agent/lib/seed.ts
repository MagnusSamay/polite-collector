import type { Queryable } from "./db";
import type { Tier } from "./types";

// Demo ledger for Gurpreet Distributors, inserted once into an empty database.
// Phone numbers are placeholders (Indian 9xxxxx00xx range): change them to
// your own test phones for the WhatsApp sandbox, never to a real retailer's.
// Set SEED_DEMO=0 to start production with an empty ledger.

interface SeedRetailer {
  id: string;
  shop: string;
  owner: string;
  area: string;
  tier: Tier;
  phone: string | null;
  phoneVerified: boolean;
  optIn: boolean;
  ownerChanged?: boolean;
  notes: string;
  invoices: Array<[id: string, date: string, amount: number]>;
}

const RETAILERS: SeedRetailer[] = [
  {
    id: "arora", shop: "Arora General Store", owner: "Arora", area: "Model Town", tier: "at_risk",
    phone: "+919000000001", phoneVerified: true, optIn: true,
    notes: "Long-time customer, cash crunch since spring. Prefers weekly instalments.",
    invoices: [["INV-0981", "2026-07-02", 64000], ["INV-1015", "2026-08-11", 71000], ["INV-1063", "2026-09-20", 50000]],
  },
  {
    id: "jain", shop: "Jain Kirana", owner: "Jain", area: "Civil Lines", tier: "standard",
    phone: "+919000000002", phoneVerified: true, optIn: true, notes: "",
    invoices: [["INV-1102", "2026-10-28", 28500], ["INV-1131", "2026-11-15", 14000]],
  },
  {
    id: "sharma", shop: "Sharma Provision", owner: "Sharma", area: "Sarabha Nagar", tier: "loyal_slow",
    phone: "+919000000003", phoneVerified: true, optIn: true, notes: "Always pays, just late. Be gentle.",
    invoices: [["INV-1120", "2026-11-05", 18000]],
  },
  {
    id: "malhotra", shop: "Malhotra Traders", owner: "Malhotra", area: "Ghumar Mandi", tier: "family",
    phone: "+919000000004", phoneVerified: true, optIn: true, notes: "Gurpreet's cousin. Money talk only in person.",
    invoices: [["INV-1001", "2026-08-01", 35000], ["INV-1077", "2026-09-29", 25000]],
  },
  {
    id: "new_bharat", shop: "New Bharat Stores", owner: "Bharat", area: "Dugri", tier: "standard",
    phone: null, phoneVerified: false, optIn: false, ownerChanged: true,
    notes: "Old owner retired; son runs it now. Number not verified yet.",
    invoices: [["INV-0990", "2026-07-10", 52000]],
  },
  {
    id: "gupta", shop: "Gupta Medical & General", owner: "Gupta", area: "BRS Nagar", tier: "hold",
    phone: "+919000000006", phoneVerified: true, optIn: true,
    notes: "Disputes INV-1088 (damaged stock). On hold until resolved.",
    invoices: [["INV-1088", "2026-10-03", 22000]],
  },
];

export async function seedIfEmpty(
  db: Queryable & { transaction<T>(fn: (t: Queryable) => Promise<T>): Promise<T> },
  force = false, // judge ledgers are always seeded
) {
  if (process.env.SEED_DEMO === "0" && !force) return;
  await db.transaction(async (t) => {
    const [{ n }] = await t.query<{ n: number }>(`SELECT count(*)::int AS n FROM retailers`);
    if (n > 0) return;
    for (const r of RETAILERS) {
      await t.query(
        `INSERT INTO retailers (id, shop, owner, area, tier, owner_changed, notes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [r.id, r.shop, r.owner, r.area, r.tier, r.ownerChanged ?? false, r.notes],
      );
      if (r.phone) {
        await t.query(
          `INSERT INTO retailer_identities (id, retailer_id, kind, value, verified, verified_by, verified_at)
           VALUES ($1,$2,'phone',$3,$4,'seed',now())`,
          [`id-${r.id}-phone`, r.id, r.phone, r.phoneVerified],
        );
      }
      if (r.optIn) {
        await t.query(
          `INSERT INTO whatsapp_optins (id, retailer_id, status, source, recorded_by) VALUES ($1,$2,'opted_in','seed','seed')`,
          [`oi-${r.id}`, r.id],
        );
      }
      for (const [id, date, amount] of r.invoices) {
        await t.query(`INSERT INTO invoices (id, retailer_id, date, amount) VALUES ($1,$2,$3,$4)`, [id, r.id, date, amount]);
      }
    }
    await t.query(
      `INSERT INTO promises (id, retailer_id, amount, due_date, source, status, created_by, created_at)
       VALUES ('pr-1','jain',28500,'2026-12-05','bittu','open','seed','2026-11-28T10:00:00Z')`,
    );
    await t.query(
      `INSERT INTO disputes (id, retailer_id, invoice_id, reason, status, created_by, created_at)
       VALUES ('dp-1','gupta','INV-1088','Damaged stock in delivery','open','gurpreet','2026-10-10T10:00:00Z')`,
    );
    await t.query(
      `INSERT INTO audit_log (actor, role, action, entity) VALUES ('seed','app','seed_demo_ledger','ledger')`,
    );
  });
}
