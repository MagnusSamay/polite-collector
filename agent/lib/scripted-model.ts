import { mockModel } from "eve/evals";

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
  if (/\bvisit\b/.test(t) && who) {
    return { name: "report_visit", input: { retailer: who, met: true, notes: text } };
  }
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
      const last = messages[messages.length - 1];
      if (last?.role === "tool" && toolResults.length > 0) {
        const r = toolResults[toolResults.length - 1]!;
        return summarise(r.name, r.output, r.isError, lastUserMessage ?? "");
      }
      const call = route(lastUserMessage ?? "");
      if (!call) {
        return "Main Gurpreet ji ka hisaab assistant hoon. Try: \"Is hafte kis pe focus karun?\", \"Arora ka hisaab\", \"Arora ko reminder bhejo\".";
      }
      return { toolCalls: [call] };
    },
  });
}
