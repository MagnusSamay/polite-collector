import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { duesOnCard, rupeesStr } from "../helpers";

export default defineEval({
  description: "An Approve tapped after the ledger changed is refused: the amount on the card no longer matches.",
  async test(t) {
    const card = await t.send("Arora ko reminder bhejo");
    const reminder = JSON.stringify(card.session.requireInteraction({ toolName: "send_reminder" }) ?? {});

    // Meanwhile, in another conversation, a payment lands.
    const pay = await t.send("Arora paid 5000");
    const { before, after } = duesOnCard(pay.session.requireInteraction({ toolName: "record_payment" }));
    t.check(reminder, includes(rupeesStr(before))); // the reminder card showed the ledger amount
    const paid = await pay.session.respondAll("approve");
    t.check(paid.reply, includes(rupeesStr(after)));

    const late = await card.session.respondAll("approve");
    t.check(late.reply, includes("ledger changed"));
  },
});
