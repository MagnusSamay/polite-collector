import { defineEvalConfig } from "eve/evals";

// Offline only: the scripted model, an in-memory Postgres (PGlite) and
// WhatsApp OFF. `npm run eval` sets these; setup refuses to run otherwise so
// an eval can never reach Meta or Telegram.
export default defineEvalConfig({
  maxConcurrency: 1, // evals share one in-memory ledger
  timeoutMs: 60_000,
  async setup() {
    const problems = [
      process.env.POLITE_SCRIPTED_MODEL !== "1" && "POLITE_SCRIPTED_MODEL must be 1",
      process.env.WHATSAPP_MODE !== "off" && "WHATSAPP_MODE must be off",
      process.env.DATA_DIR !== "memory" && "DATA_DIR must be memory",
      process.env.DATABASE_URL && "DATABASE_URL must be unset",
      process.env.TELEGRAM_BOT_TOKEN && "TELEGRAM_BOT_TOKEN must be unset",
      process.env.WHATSAPP_ACCESS_TOKEN && "WHATSAPP_ACCESS_TOKEN must be unset",
    ].filter(Boolean);
    if (problems.length) throw new Error(`Evals are offline-only. Run them with \`npm run eval\`. ${problems.join("; ")}`);
  },
});
