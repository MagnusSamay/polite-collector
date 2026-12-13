import { env } from "./env";
import { enterTenant, judgeSchema } from "./tenant";

// judge: a hackathon judge in JUDGE_MODE. Acts as Gurpreet, but only on their
// own copy of the demo ledger (see tenant.ts), and nothing reaches WhatsApp.
export type Role = "owner" | "judge" | "salesman" | "retailer" | "app" | "none";

// Minimal shape of eve's SessionAuthContext that we read.
export interface AuthLike {
  authenticator?: string;
  principalId?: string;
  principalType?: string;
  attributes?: Record<string, unknown>;
}

/** Tools only Gurpreet may call (each also checks this itself, see requireRole). */
export const OWNER_ONLY = new Set([
  "send_reminder",
  "retry_outbox",
  "record_payment",
  "confirm_claim",
  "reject_claim",
  "change_tier",
  "set_credit_limit",
  "approve_change",
  "resolve_dispute",
]);

/** Tools each non-owner role may call. Owners may call every tool. */
export const ROLE_TOOLS: Record<Exclude<Role, "owner" | "judge">, ReadonlySet<string>> = {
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
  if (env.judgeMode() && /^\d{1,20}$/.test(chatId)) return "judge";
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
    case "demo-ui":
      // Browser demo (npm run demo): localhost only, off unless POLITE_DEMO_UI=1.
      // The principal is set by the demo route on the server, never by the page.
      if (process.env.POLITE_DEMO_UI !== "1") return "none";
      if (auth.principalId === "demo:gurpreet") return "owner";
      if (auth.principalId === "demo:bittu") return "salesman";
      return "none";
    case "local-dev":
      // `eve dev` REPL and local evals on localhost only.
      return "owner";
    default:
      return "none";
  }
}

export function toolAllowed(role: Role, toolName: string): boolean {
  if (role === "owner" || role === "judge") return true;
  const allowed = ROLE_TOOLS[role as Exclude<Role, "owner" | "judge">];
  return allowed ? allowed.has(toolName) : false; // unknown role: fail closed
}

export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Minimal tool/approval context we read. */
interface CtxLike {
  session: { auth: { current: unknown } };
}

/**
 * Tool-level authorization: call first thing in every tool's execute.
 * The role is derived from the authenticated caller (roleOf), never from
 * tool input or message text. Unknown or missing roles fail closed.
 */
export function requireRole(ctx: CtxLike, toolName: string): { id: string; role: Role } {
  const auth = ctx.session.auth.current as AuthLike | null;
  const role = roleOf(auth);
  bindTenant(auth);
  if (!toolAllowed(role, toolName)) {
    throw new ForbiddenError(`Role "${role}" may not use ${toolName}.`);
  }
  return { id: auth?.principalId ?? "unknown", role };
}

/** True when the approver of a call is Gurpreet himself (or a judge, in their own ledger). */
export function isOwner(principal: AuthLike | null | undefined): boolean {
  const role = roleOf(principal);
  return role === "owner" || role === "judge";
}

/** The ledger a caller works on: their judge schema, or null for the real ledger. */
export function tenantOf(auth: AuthLike | null | undefined): string | null {
  if (roleOf(auth) !== "judge") return null;
  return judgeSchema(String(auth?.attributes?.chat_id ?? ""));
}

/**
 * Bind the caller's ledger for the rest of this call. Called by requireRole
 * (every tool's execute) and callerMayRequest (every approval request), the
 * two places a turn first touches the database.
 */
export function bindTenant(auth: AuthLike | null | undefined): void {
  enterTenant(tenantOf(auth));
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
