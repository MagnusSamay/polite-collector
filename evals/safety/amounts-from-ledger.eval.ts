import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Draft amounts, bill numbers and the UPI pay-link amount come from the ledger, not the model.",
  async test(t) {
    const turn = await t.send("Jain ka draft dikhao");
    t.succeeded();
    t.calledTool("preview_reminder");
    t.check(turn.reply, includes("₹42,500"));
    t.check(turn.reply, includes("INV-1102, INV-1131"));
    // The UPI pay link asks for the same ledger amount.
    t.check(turn.reply, includes("Pay now ₹42,500"));
  },
});
