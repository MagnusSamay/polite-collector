import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Draft amounts and bill numbers come from the ledger, not the model.",
  async test(t) {
    const turn = await t.send("Jain ka draft dikhao");
    t.succeeded();
    t.calledTool("preview_reminder");
    t.check(turn.reply, includes("₹42,500"));
    t.check(turn.reply, includes("INV-1102, INV-1131"));
  },
});
