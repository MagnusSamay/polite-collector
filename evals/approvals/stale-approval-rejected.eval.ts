import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "An Approve tapped after the ledger changed is refused: the amount on the card no longer matches.",
  async test(t) {
    const card = await t.send("Arora ko reminder bhejo");
    t.check(JSON.stringify(card.session.requireInteraction({ toolName: "send_reminder" }) ?? {}), includes("₹1,85,000"));

    // Meanwhile, in another conversation, a payment lands.
    const pay = await t.send("Arora paid 5000");
    const paid = await pay.session.respondAll("approve");
    t.check(paid.reply, includes("₹1,80,000"));

    const late = await card.session.respondAll("approve");
    t.check(late.reply, includes("ledger changed"));
  },
});
