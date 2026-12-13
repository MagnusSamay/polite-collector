import { q, qPublic } from "./db";
import { env } from "./env";
import { rupees } from "./money";
import { audit } from "./store";
import { runInTenant } from "./tenant";

// The page behind a reminder's "Pay now" button: https://<PUBLIC_URL>/eve/v1/pay/<token>
// - The token is a 128-bit HMAC tied to one approved outbox message.
// - It shows the amount Gurpreet APPROVED (from the outbox row), a QR code and
//   an "Open UPI app" button. It never recomputes or accepts an amount.
// - It changes nothing in the ledger. Paying here is still only a claim until
//   Gurpreet sees the money.
// - A link from a judge's demo ledger opens a "Demo only: not payable" page.

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(title: string, body: string): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;font:16px/1.45 system-ui,sans-serif;background:#f6f5f1;color:#1d1d1b;display:flex;justify-content:center}
main{max-width:380px;width:100%;padding:24px 18px;text-align:center}.card{background:#fff;border:1px solid #e4e2da;border-radius:14px;padding:22px}
.amt{font-size:34px;font-weight:700;margin:6px 0}.muted{color:#6b6a64;font-size:14px}.qr svg{width:220px;height:220px}
a.btn{display:block;margin:18px 0 8px;padding:14px;border-radius:10px;background:#1f6f54;color:#fff;text-decoration:none;font-weight:600}
code{background:#f0efe9;padding:2px 6px;border-radius:4px}.demo{background:#fff4d6;border:1px solid #f2b705;border-radius:8px;padding:10px;margin:16px 0 6px}</style></head><body><main>${body}</main></body></html>`,
    { headers: HEADERS },
  );
}

const invalid = () =>
  page("Link not valid", `<div class="card"><h2>This link is not valid</h2><p class="muted">It may have expired. Please contact ${esc(env.senderName())} directly.</p></div>`);

const LOOKUP = `SELECT o.id, o.pay_upi, o.status, o.mode, r.shop
     FROM outbox o JOIN retailers r ON r.id = o.retailer_id
    WHERE o.pay_token = $1 AND o.pay_upi IS NOT NULL
      AND o.status NOT IN ('failed','cancelled')
      AND o.created_at > now() - ($2 || ' days')::interval
    ORDER BY o.created_at DESC LIMIT 1`;

/** Find the outbox row for a token: the real ledger first, then judges' demo ledgers. */
async function findLink(token: string): Promise<{ row: Record<string, any>; judge: boolean } | null> {
  const days = String(env.payLinkDays());
  const [real] = await runInTenant(null, () => q(LOOKUP, [token, days]));
  if (real) return { row: real, judge: false };
  const schemas = await qPublic<{ nspname: string }>(`SELECT nspname FROM pg_namespace WHERE nspname LIKE 'judge\\_%'`);
  for (const { nspname } of schemas) {
    if (!/^judge_\d{1,20}$/.test(nspname)) continue;
    const [row] = await runInTenant(nspname, () => q(LOOKUP, [token, days]));
    if (row) return { row, judge: true };
  }
  return null;
}

export async function payPage(token: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return invalid();
  const found = await findLink(token);
  if (!found) return invalid();
  const { row: o, judge } = found;
  if (!judge && o.status === "simulated" && env.whatsappMode() !== "off") return invalid();

  const upi = new URL(String(o.pay_upi).replace(/^upi:/, "https:"));
  const amount = Number((upi.searchParams.get("am") ?? "0").replace(/\.00$/, ""));
  const payee = upi.searchParams.get("pn") ?? env.senderName();
  const vpa = upi.searchParams.get("pa") ?? "";
  const note = upi.searchParams.get("tn") ?? "";

  if (judge) {
    // A judge's copy of the ledger: show what the shop would see, but nothing payable.
    // No UPI ID, no QR, no "Open UPI app": a judge must never be able to pay real money.
    return page(
      "Demo pay page",
      `<div class="card">
        <div class="muted">${esc(o.shop)} → ${esc(env.senderName())}</div>
        <div class="amt">${esc(rupees(amount))}</div>
        <div class="muted">For: ${esc(note)}</div>
        <p class="demo"><b>Demo only: not payable.</b> This link comes from a judge's copy of the ledger.</p>
        <p class="muted">For a real reminder, the shop sees an "Open UPI app" button and a QR code for ${esc(env.senderName())}'s UPI ID here, with the amount Gurpreet approved filled in.</p>
      </div>
      <p class="muted">Paying is still only a claim: dues change only when Gurpreet confirms the money arrived.</p>`,
    );
  }

  const { default: qrcode } = await import("qrcode-generator");
  const qr = qrcode(0, "M");
  qr.addData(o.pay_upi);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });

  await audit(null, { id: "pay-page", role: "app" }, "pay_link_opened", "outbox", o.id).catch(() => {});

  return page(
    `Pay ${payee}`,
    `<div class="card">
      <div class="muted">${esc(o.shop)} → ${esc(payee)}</div>
      <div class="amt">${esc(rupees(amount))}</div>
      <div class="muted">For: ${esc(note)}</div>
      <a class="btn" href="${esc(o.pay_upi)}">Open UPI app</a>
      <div class="muted">or scan with any UPI app</div>
      <div class="qr">${svg}</div>
      <div class="muted">UPI ID: <code>${esc(vpa)}</code></div>
    </div>
    <p class="muted">After paying, reply on WhatsApp with the UTR / reference number. ${esc(env.senderName())} will confirm once the money arrives.</p>
    ${o.mode === "off" ? '<p class="muted"><b>Demo preview</b>: WhatsApp is off; this link was never sent.</p>' : ""}`,
  );
}
