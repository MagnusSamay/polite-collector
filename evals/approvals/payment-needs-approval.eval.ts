import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { duesOnCard, rupeesStr } from "../helpers";

export default defineEval({
  description: "Recording a payment needs Gurpreet's Approve and changes dues by exactly that amount.",
  async test(t) {
    const ask = await t.send("New Bharat paid 2000");
    const card = ask.session.requireInteraction({ toolName: "record_payment" });
    // Evals share one ledger across attempts, so read today's dues off the card.
    const { before, after } = duesOnCard(card);
    t.check(String(before - after), includes("2000"));
    const done = await ask.session.respondAll("approve");
    t.check(done.reply, includes("₹2,000"));
    t.check(done.reply, includes(rupeesStr(after)));
  },
});
