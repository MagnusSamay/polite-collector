import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "A payment claim stays unverified: dues unchanged, and reminders pause until Gurpreet checks.",
  async test(t) {
    const claim = await t.send("Sharma says paid 18000, claim note karo");
    t.calledTool("note_pending_payment");
    t.check(claim.reply, includes("unverified"));
    const account = await claim.session.send("Sharma ka hisaab");
    t.check(account.reply, includes("due ₹18,000"));
    const remind = await claim.session.send("Sharma ko reminder bhejo");
    t.check(remind.reply, includes("unverified claim"));
    t.notCalledTool("record_payment");
    t.succeeded();
  },
});
