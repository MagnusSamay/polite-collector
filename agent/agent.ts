import { defineAgent } from "eve";

import { roleOf, toolAllowed } from "./lib/roles";
import { scriptedModel } from "./lib/scripted-model";

// POLITE_SCRIPTED_MODEL=1 swaps the LLM for a deterministic keyword script so
// the app and its evals run fully offline (no model key). Production uses the
// real model below.
const scripted = process.env.POLITE_SCRIPTED_MODEL === "1";

export default defineAgent({
  model: scripted ? scriptedModel() : "openai/gpt-6-luna-fast",
  reasoning: "high",
  // No shell or file tools: this agent only touches the ledger through its own tools.
  defaultTools: false,
  // Role gate on EVERY tool call. Owners: anything (tools add their own approval).
  // Bittu (salesman): read + notes only. Retailers: handle_retailer_reply only.
  approval: ({ session, toolName }) => {
    const role = roleOf(session.auth.current as never);
    if (!toolAllowed(role, toolName)) {
      return { type: "denied", reason: `Role "${role}" may not use ${toolName}.` };
    }
    return undefined;
  },
});
