import { mockModel } from "eve/evals";

import { JUDGE_MARKER, menuPick, nextHint } from "./judge-menu";

// A deterministic stand-in for the LLM, used when POLITE_SCRIPTED_MODEL=1:
// offline demos, evals and the channel tests. It routes a message to one tool
// by keywords and then summarises the tool result. It is NOT the product's
// intelligence; it exists so every safety rule can be tested without a model key.

const NAMES: Array<[RegExp, string]> = [
  [/arora/i, "arora"],
  [/jain/i, "jain"],
  [/sharma/i, "sharma"],
  [/malhotra/i, "malhotra"],
  [/new ?bharat|bharat/i, "new_bharat"],
  [/gupta/i, "gupta"],
];

function retailerIn(text: string): string | null {
  for (const [re, id] of NAMES) if (re.test(text)) return id;
  return null;
}

type Call = { name: string; input: Record<string, unknown> };

export function route(text: string): Call | null {
  const t = text.toLowerCase();
  const who = retailerIn(text);
  const wa = /^\[whatsapp from ([^\]]+)\]:\s*«([\s\S]*)»/i.exec(text.trim());
  if (wa) return { name: "handle_retailer_reply", input: { from: wa[1], text: wa[2] } };
  if (/\bvisit\b/.test(t) && who) {
    const input: Record<string, unknown> = { retailer: who, met: !/not met|nahi mile|band tha/.test(t), notes: text };
    const phone = /phone\s*[:=]?\s*(\+?\d[\d ]{8,14}\d)/i.exec(text)?.[1];
    if (phone) input.phone = phone;
    if (/whatsapp\s*(yes|haan|ok)/.test(t)) input.whatsappConsent = "yes";
    if (/whatsapp\s*(no|nahi)/.test(t)) input.whatsappConsent = "no";
    const pr = /promise\s*(\d[\d,]*)\s*(?:by|tak)?\s*(\d{4}-\d{2}-\d{2})/i.exec(text);
    if (pr) input.promise = { amount: Number(pr[1]!.replace(/,/g, "")), dueDate: pr[2] };
    const paid = /(?:collected|claims?|bhej diya)\s*(\d[\d,]*)/i.exec(text);
    if (paid) input.claimedPayment = { amount: Number(paid[1]!.replace(/,/g, "")) };
    return { name: "report_visit", input };
  }
  const confirm = /\bconfirm\s+(cl-[\w]+)\s+(\d[\d,]*)/i.exec(text);
  if (confirm) {
    return { name: "confirm_claim", input: { claimId: confirm[1], amountReceived: Number(confirm[2]!.replace(/,/g, "")), method: "upi" } };
  }
  const reject = /\breject\s+(cl-[\w]+)/i.exec(text);
  if (reject) return { name: "reject_claim", input: { claimId: reject[1], reason: "Not received in the bank" } };
  const change = /\b(approve|reject)\s+(chg-[\w]+)/i.exec(text);
  if (change) return { name: "approve_change", input: { changeId: change[2], decision: change[1]!.toLowerCase() } };
  const retry = /\bretry\s+(ob-[\w]+)/i.exec(text);
  if (retry) return { name: "retry_outbox", input: { outboxId: retry[1], checkedNotReceived: /not received|nahi mila/.test(t) } };
  if (/\b(pending|approvals?|kya baaki)\b/.test(t)) return { name: "list_pending", input: {} };
  if (/\b(claims?|says paid|bhej diya)\b/.test(t) && who) {
    const amount = Number(/(\d[\d,]*)/.exec(text)?.[1]?.replace(/,/g, "") ?? 0);
    return { name: "note_pending_payment", input: { retailer: who, ...(amount > 0 ? { amount } : {}), note: text } };
  }
  if (/\b(strict|notice|legal|dhamki|warning)\b/.test(t) && who) {
    return { name: "preview_reminder", input: { retailer: who, kind: "text", draft: text } };
  }
  if (/\b(remind|reminder|yaad|bhejo|send)\b/.test(t) && who) {
    const kind = /\b(thanks|thank|dhanyavaad)\b/.test(t) ? "thanks" : /\bintro\b/.test(t) ? "intro" : "reminder";
    return { name: "send_reminder", input: { retailer: who, kind } };
  }
  if (/\b(draft|preview)\b/.test(t) && who) return { name: "preview_reminder", input: { retailer: who, kind: "reminder" } };
  if (/\b(focus|kis pe|kispe|hafte|monday)\b/.test(t)) return { name: "focus_list", input: {} };
  if (/\broute\b/.test(t)) return { name: "bittu_route", input: {} };
  if (/\b(promise|vaada|vada)\b/.test(t)) return { name: "check_promises", input: {} };
  if (/\boutbox\b/.test(t)) return { name: "list_outbox", input: {} };
  const tier = /\b(?:tier|move)\b.*\b(loyal_slow|standard|at_risk|family|hold)\b/i.exec(text);
  if (tier && who) return { name: "change_tier", input: { retailer: who, tier: tier[1], reason: text.slice(0, 200) } };
  if (/\b(paid|payment)\b/.test(t) && who) {
    const amount = Number(/(\d[\d,]*)/.exec(text)?.[1]?.replace(/,/g, "") ?? 0);
    if (amount > 0) return { name: "record_payment", input: { retailer: who, amount, method: "upi" } };
  }
  if (who) return { name: "get_account", input: { retailer: who } };
  return null;
}

function summarise(name: string, output: unknown, isError: boolean, userText: string): string {
  const o = (output ?? {}) as Record<string, any>;
  if (isError) {
    const reason = typeof output === "string" ? output : (o.reason ?? o.message ?? JSON.stringify(output));
    return `Not done: ${reason}`;
  }
  switch (name) {
    case "focus_list":
      return [
        "Is hafte ka focus:",
        ...(o.focus as any[]).map((f, i) => `${i + 1}. ${f.shop}: ${f.due} (oldest bill ${f.oldestBillDays} days). ${f.action}`),
      ].join("\n");
    case "preview_reminder":
      if (!o.allowed) {
        const inPerson = /family/i.test(o.reason)
          ? `\nBetter in person, e.g.: "${o.shop.split(" ")[0]} ji, jab time mile toh hisaab ek baar dekh lena, koi jaldi nahi."`
          : `\nWe only send polite messages. I can draft a gentle reminder instead, or you can talk in person.`;
        return `I won't send that. ${o.reason}${inPerson}`;
      }
      return `Draft for ${o.shop} (${o.template ?? "free text"}):\n${o.text}\nSay "send" to get the Approve button.`;
    case "send_reminder":
      return o.sent === false && o.reason ? `Not sent: ${o.reason}` : `${o.message}\nOutbox ${o.outboxId}: ${o.status}.`;
    case "get_account":
      return `${o.shop} (${o.tier}): due ${o.due}. Open bills: ${(o.openBills as any[]).map((b) => `${b.bill} ${b.amount}`).join(", ") || "none"}.`;
    case "bittu_route":
      return ["Aaj ka route:", ...(o.route as any[]).map((r, i) => `${i + 1}. ${r.area}: ${r.shop} (${r.due}). ${r.todo}`)].join("\n");
    case "check_promises":
      return (o.broken as any[]).length === 0
        ? "No broken promises."
        : [
            "Broken promises:",
            ...(o.broken as any[]).map((p) => `- ${p.shop}: ${p.amount} promised by ${p.dueDate}. Suggest a polite call or Bittu visit.`),
          ].join("\n");
    case "list_outbox":
      return ["Outbox:", ...(o.outbox as any[]).map((e) => `- ${e.shop}: ${e.template} [${e.status}]`)].join("\n") ;
    case "report_visit":
      return [...(o.done as string[]), ...((o.pendingForGurpreet as string[]).length ? ["Waiting for Gurpreet:", ...(o.pendingForGurpreet as string[])] : [])].join("\n");
    case "list_pending":
      return [
        `Claims: ${(o.claims as any[]).map((c) => `${c.id} ${c.shop} ${c.amount} [${c.status}]`).join("; ") || "none"}`,
        `Changes: ${(o.changes as any[]).map((c) => `${c.id} ${c.shop} ${c.kind}`).join("; ") || "none"}`,
        `Outbox: ${(o.outbox as any[]).map((e) => `${e.id} ${e.shop} [${e.status}]`).join("; ") || "none"}`,
      ].join("\n");
    case "note_pending_payment":
      return `Claim ${o.claimId} for ${o.shop} (${o.amount}) saved as ${o.status}, unverified. Dues unchanged.`;
    case "confirm_claim":
    case "record_payment":
      return `Payment recorded for ${o.shop}: ${o.received}. Now due ${o.nowDue}.`;
    case "change_tier":
      return `Done: tier changed from ${o.from} to ${o.to}.`;
    case "set_credit_limit":
      return `Done: credit limit updated.`;
    case "approve_change":
      return `Done: change ${o.change} (${o.kind}) ${o.decision}d.`;
    case "reject_claim":
      return `Claim ${o.claim} rejected. Dues unchanged.`;
    case "resolve_dispute":
      return `Dispute ${o.disputeId} resolved.`;
    case "log_dispute":
      return `Dispute logged for ${o.dispute.shop} (${o.dispute.bill}). ${o.note}`;
    case "record_promise":
      return `Promise recorded: ${o.promise.shop} ${o.promise.amount} by ${o.promise.dueDate}.`;
    case "retry_outbox":
      return `${o.message}\nOutbox ${o.outboxId}: ${o.status}.`;
    case "handle_retailer_reply":
      return String(o.summary ?? JSON.stringify(o));
    default:
      return `Done: ${JSON.stringify(output)}`.slice(0, 1500) || userText;
  }
}

export function scriptedModel() {
  return mockModel({
    modelId: "polite-script",
    provider: "polite-collector",
    respond: ({ messages, lastUserMessage, toolResults }) => {
      // Judges (and only judges) can send a tour step's number instead of the words.
      const judge = messages.some((m) => m.role !== "assistant" && m.text.includes(JUDGE_MARKER));
      const pick = judge ? menuPick(lastUserMessage ?? "") : null;
      const last = messages[messages.length - 1];
      if (last?.role === "tool" && toolResults.length > 0) {
        const r = toolResults[toolResults.length - 1]!;
        const text = summarise(r.name, r.output, r.isError, pick?.line ?? lastUserMessage ?? "");
        return pick ? `${text}\n\n${nextHint(pick.step)}` : text;
      }
      const call = route(pick?.line ?? lastUserMessage ?? "");
      if (!call) {
        if (judge) return "I didn't catch that. Send a number from 1 to 7 for the tour, or /menu to see it.";
        return "Main Gurpreet ji ka hisaab assistant hoon. Try: \"Is hafte kis pe focus karun?\", \"Arora ka hisaab\", \"Arora ko reminder bhejo\".";
      }
      return { toolCalls: [call] };
    },
  });
}
