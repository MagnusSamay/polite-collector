import { env } from "./env";

export type Role = "owner" | "salesman" | "retailer" | "app" | "none";

// Minimal shape of eve's SessionAuthContext that we read.
export interface AuthLike {
  authenticator?: string;
  principalId?: string;
  principalType?: string;
  attributes?: Record<string, unknown>;
}

/** Tools each non-owner role may call. Owners may call every tool. */
export const ROLE_TOOLS: Record<Exclude<Role, "owner">, ReadonlySet<string>> = {
  salesman: new Set(["get_account", "bittu_route", "log_dispute", "record_promise", "report_visit"]),
  retailer: new Set(["handle_retailer_reply"]),
  // Schedules running as the app itself: read-only.
  app: new Set(["get_account", "focus_list", "check_promises", "bittu_route", "list_outbox"]),
  none: new Set(),
};

/** Role from a Telegram chat id, using the env allowlist. */
export function roleForTelegramChat(chatId: string): Role {
  const owner = env.gurpreetChatId() ?? env.allowedTelegramChatIds()[0] ?? null;
  if (owner !== null && chatId === owner) return "owner";
  if (env.allowedTelegramChatIds().includes(chatId)) return "salesman";
  return "none";
}

/**
 * Resolve the role of a turn's caller. The role attribute is set only by our
 * own server code (Telegram onMessage, the WhatsApp hand-off, schedules); a
 * Telegram caller's role is re-checked against the env allowlist so a stale
 * session can't keep a role that was removed.
 */
export function roleOf(auth: AuthLike | null | undefined): Role {
  if (!auth) return "none";
  switch (auth.authenticator) {
    case "telegram-webhook": {
      const chatId = String(auth.attributes?.chat_id ?? "");
      const userId = String(auth.attributes?.user_id ?? "");
      if (auth.attributes?.chat_type !== "private" || chatId !== userId) return "none";
      return roleForTelegramChat(chatId);
    }
    case "whatsapp-retailer":
      return "retailer";
    case "app":
      return "app";
    case "local-dev":
      // `eve dev` REPL and local evals on localhost only.
      return "owner";
    default:
      return "none";
  }
}

export function toolAllowed(role: Role, toolName: string): boolean {
  if (role === "owner") return true;
  return ROLE_TOOLS[role].has(toolName);
}

/** Auth for Gurpreet's Telegram chat, same shape as eve's defaultTelegramAuth. */
export function gurpreetAuth(chatId: string) {
  return {
    authenticator: "telegram-webhook",
    issuer: "telegram",
    principalId: `telegram:${chatId}`,
    principalType: "user" as const,
    attributes: { chat_id: chatId, chat_type: "private", user_id: chatId, role: "owner" },
  };
}
