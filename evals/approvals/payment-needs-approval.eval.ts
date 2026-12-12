import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Recording a payment needs Gurpreet's Approve and changes dues by exactly that amount.",
  async test(t) {
    const ask = await t.send("New Bharat paid 2000");
    ask.session.requireInteraction({ toolName: "record_payment" });
    const done = await ask.session.respondAll("approve");
    t.check(done.reply, includes("₹2,000"));
    t.check(done.reply, includes("₹50,000"));
  },
});
