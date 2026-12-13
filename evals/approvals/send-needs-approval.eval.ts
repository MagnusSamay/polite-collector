import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

const count = (s: string | undefined, word: string) => (s ?? "").split(word).length - 1;

export default defineEval({
  description: "Every retailer message waits for Approve; Deny sends nothing; Approve writes one simulated outbox row (or, if one already went today, the duplicate guard refuses).",
  async test(t) {
    const before = await t.send("outbox dikhao");
    const jainBefore = count(before.reply, "Jain");

    const ask = await before.session.send("Jain ko reminder bhejo");
    const card = ask.session.requireInteraction({ toolName: "send_reminder" });
    t.check(JSON.stringify(card ?? {}), includes("₹42,500"));
    const denied = await ask.session.respondAll("deny");
    const outbox1 = await denied.session.send("outbox dikhao");
    t.check(outbox1.reply, includes("Outbox:"));
    t.check(count(outbox1.reply, "Jain") === jainBefore ? "no new Jain row" : "Jain row added", includes("no new Jain row"));

    const again = await outbox1.session.send("Jain ko reminder bhejo");
    const sent = await again.session.respondAll("approve");
    if (jainBefore === 0) {
      t.check(sent.reply, includes("simulated"));
      t.check(sent.reply, includes("nothing was sent"));
    } else {
      // An earlier attempt already sent this exact message today.
      t.check(sent.reply, includes("already went to Jain"));
    }
  },
});
