import { createHash } from "node:crypto";

import type { Queryable } from "./db";
import { q } from "./db";
import { env } from "./env";
import { bindTenant, isOwner, roleOf, tenantOf, toolAllowed, type AuthLike } from "./roles";
import { currentTenant } from "./tenant";
import { audit, newId } from "./store";

// Approval binding. eve shows the Approve/Deny card and resumes the call; we
// additionally record WHAT was approved (a fingerprint of recipient, message
// and amount) and refuse to act if, at execution time, the recomputed action
// differs, the approval expired, or the approver is not Gurpreet.

export function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// eve's prompt() is synchronous, so request() leaves the exact preview here.
const prompts = new Map<string, string>();

export function promptFor(callId: string, fallback: string): string {
  return prompts.get(callId) ?? fallback;
}

interface RequestCtx {
  session: { id: string; auth: { current: unknown } };
  callId: string;
  toolName: string;
}

/**
 * Record a pending approval for this exact call. Called from approval.request
 * after the guard passed. eve may run request() again for the same call when
 * the answer arrives: the FIRST record (what Gurpreet was shown) is kept, so a
 * card shown before a ledger change can't be silently refreshed.
 */
export async function recordApproval(
  ctx: RequestCtx,
  a: { retailerId: string | null; fingerprint: string; payload: Record<string, unknown>; prompt: string },
): Promise<void> {
  const by = (ctx.session.auth.current as AuthLike | null)?.principalId ?? "unknown";
  if (!prompts.has(ctx.callId)) prompts.set(ctx.callId, a.prompt);
  await q(
    `INSERT INTO approval_requests (id, session_id, call_id, tool, retailer_id, requested_by, fingerprint, payload, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() + ($9 || ' minutes')::interval)
     ON CONFLICT (session_id, call_id) DO NOTHING`,
    [newId("ap"), ctx.session.id, ctx.callId, ctx.toolName, a.retailerId, by, a.fingerprint, JSON.stringify(a.payload), String(env.approvalTtlMinutes())],
  );
}

/** Deny early (no card) unless the caller may use the tool at all. */
export function callerMayRequest(ctx: { session: { auth: { current: unknown } } }, toolName: string): string | null {
  const auth = ctx.session.auth.current as AuthLike | null;
  const role = roleOf(auth);
  bindTenant(auth);
  return toolAllowed(role, toolName) ? null : `Role "${role}" may not use ${toolName}.`;
}

/** approval.response: only Gurpreet's own tap counts. */
export function ownerResponder({ response }: { response: { decision: string; principal: unknown } }) {
  // Approve AND Deny: a stranger tapping a forwarded card settles nothing.
  return isOwner(response.principal as AuthLike)
    ? { status: "allowed" as const }
    : { status: "rejected" as const, reason: "Only Gurpreet can approve this." };
}

interface ExecCtx {
  session: { id: string };
  callId: string;
  approval?: { responder: unknown };
}

/**
 * Inside the execute transaction: lock this call's approval, check it is
 * Gurpreet's, unexpired and unused, and that the action recomputed NOW has the
 * same fingerprint as the one he saw. Marks it used. Throws on any mismatch.
 */
export async function consumeApproval(t: Queryable, ctx: ExecCtx, currentFingerprint: string): Promise<string> {
  const responder = ctx.approval?.responder as AuthLike | undefined;
  if (!responder || !isOwner(responder)) throw new Error("This action needs Gurpreet's own approval.");
  // A tap only counts on the ledger it belongs to: a judge can't approve
  // Gurpreet's actions, nor another judge's.
  if (tenantOf(responder) !== currentTenant()) throw new Error("This approval belongs to a different ledger.");
  const [row] = await t.query<{ id: string; status: string; fingerprint: string; expired: boolean }>(
    `SELECT id, status, fingerprint, (expires_at < now()) AS expired
       FROM approval_requests WHERE session_id = $1 AND call_id = $2 FOR UPDATE`,
    [ctx.session.id, ctx.callId],
  );
  if (!row) throw new Error("No approval on record for this action. Ask again to get a fresh Approve button.");
  if (row.status !== "pending") throw new Error(`This approval was already ${row.status}.`);
  const actor = { id: responder.principalId ?? "unknown", role: "owner" };
  if (row.expired) {
    await t.query(`UPDATE approval_requests SET status = 'expired' WHERE id = $1`, [row.id]);
    throw new Error("This approval is too old. Ask again to get a fresh Approve button.");
  }
  if (row.fingerprint !== currentFingerprint) {
    await t.query(`UPDATE approval_requests SET status = 'rejected', decided_by = $2 WHERE id = $1`, [row.id, actor.id]);
    await audit(t, actor, "approval_stale", "approval_requests", row.id);
    throw new Error("The ledger changed after you saw this (amount, recipient or text differs). Ask again to see the new version.");
  }
  await t.query(`UPDATE approval_requests SET status = 'used', decided_by = $2, used_at = now() WHERE id = $1`, [row.id, actor.id]);
  await audit(t, actor, "approval_used", "approval_requests", row.id);
  prompts.delete(ctx.callId);
  return row.id;
}
