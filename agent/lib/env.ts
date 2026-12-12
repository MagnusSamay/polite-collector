// Every setting the app reads from the environment, in one place.
// Values are read on each call so tests and `eve dev` reloads pick up changes.

export type WhatsAppMode = "off" | "sandbox" | "live";

function list(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const env = {
  whatsappMode(): WhatsAppMode {
    const v = (process.env.WHATSAPP_MODE ?? "off").trim().toLowerCase();
    if (v === "sandbox" || v === "live") return v;
    return "off";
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
  dataDir(): string | null {
    const v = process.env.DATA_DIR?.trim();
    if (v === "memory") return null;
    return v || ".data";
  },
};
