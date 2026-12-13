// Every setting the app reads from the environment, in one place.
// Values are read on each call so tests and `eve dev` reloads pick up changes.

import { currentTenant } from "./tenant";

export type WhatsAppMode = "off" | "sandbox" | "live";

function list(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const env = {
  whatsappMode(): WhatsAppMode {
    // A judge's copy of the ledger never reaches real WhatsApp, whatever the setting.
    if (currentTenant()) return "off";
    const v = (process.env.WHATSAPP_MODE ?? "off").trim().toLowerCase();
    if (v === "sandbox" || v === "live") return v;
    return "off";
  },
  /** JUDGE_MODE=1: any other private Telegram chat gets its own demo ledger. */
  judgeMode(): boolean {
    return process.env.JUDGE_MODE?.trim() === "1";
  },
  /** Messages a judge's chat may send per 24 hours. */
  judgeDailyCap(): number {
    const n = Number(process.env.JUDGE_DAILY_CAP);
    return Number.isInteger(n) && n > 0 ? n : 40;
  },
  gurpreetChatId(): string | null {
    return process.env.GURPREET_TELEGRAM_CHAT_ID?.trim() || null;
  },
  /** Comma-separated: Gurpreet first, then Bittu. */
  allowedTelegramChatIds(): string[] {
    return list("ALLOWED_TELEGRAM_CHAT_IDS");
  },
  whatsappAllowedRecipients(): string[] {
    return list("WHATSAPP_ALLOWED_RECIPIENTS");
  },
  senderName(): string {
    return process.env.SENDER_NAME?.trim() || "Gurpreet Distributors";
  },
  /** Postgres connection string. Unset = embedded PGlite (offline). */
  databaseUrl(): string | null {
    return process.env.DATABASE_URL?.trim() || null;
  },
  /**
   * Templates Meta has APPROVED for this WhatsApp number, as name:language
   * (e.g. "payment_reminder_gentle:hi"). Required for sandbox/live sends;
   * in off mode the local mirrors are used for previews.
   */
  approvedTemplates(): string[] {
    return list("WHATSAPP_APPROVED_TEMPLATES");
  },
  whatsappAccessToken(): string | null {
    return process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null;
  },
  whatsappPhoneNumberId(): string | null {
    return process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null;
  },
  whatsappAppSecret(): string | null {
    return process.env.WHATSAPP_APP_SECRET?.trim() || null;
  },
  whatsappVerifyToken(): string | null {
    return process.env.WHATSAPP_VERIFY_TOKEN?.trim() || null;
  },
  /** Graph API base; tests point this at a local fake. */
  whatsappApiBase(): string {
    return (process.env.WHATSAPP_API_BASE_URL?.trim() || "https://graph.facebook.com/v23.0").replace(/\/$/, "");
  },
  /** Minutes an approval card stays valid. */
  approvalTtlMinutes(): number {
    const n = Number(process.env.APPROVAL_TTL_MINUTES ?? 30);
    return Number.isFinite(n) && n > 0 ? n : 30;
  },
  /** Gurpreet's UPI id (VPA), e.g. "gurpreetdist@okhdfc". Unset = no pay links. */
  upiVpa(): string | null {
    const v = process.env.UPI_VPA?.trim();
    return v && /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,63}$/.test(v) ? v : null;
  },
  upiPayeeName(): string {
    return process.env.UPI_PAYEE_NAME?.trim() || this.senderName();
  },
  /** Public HTTPS base of this app (webhooks, pay links). */
  publicUrl(): string | null {
    const v = process.env.PUBLIC_URL?.trim().replace(/\/$/, "");
    return v && /^https?:\/\//.test(v) ? v : null;
  },
  /**
   * Secret that signs pay-link tokens. Required for sandbox/live. Offline
   * (WHATSAPP_MODE=off) falls back to a fixed demo secret: links there are
   * previews only.
   */
  payLinkSecret(): string | null {
    const v = process.env.PAY_LINK_SECRET?.trim();
    if (v && v.length >= 32) return v;
    return this.whatsappMode() === "off" ? "offline-demo-pay-link-secret-not-for-production" : null;
  },
  /** Days a pay link stays usable. */
  payLinkDays(): number {
    const n = Number(process.env.PAY_LINK_DAYS ?? 14);
    return Number.isFinite(n) && n > 0 ? n : 14;
  },
  dataDir(): string | null {
    const v = process.env.DATA_DIR?.trim();
    if (v === "memory") return null;
    return v || ".data";
  },
};
