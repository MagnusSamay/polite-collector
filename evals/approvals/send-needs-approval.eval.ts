import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Every retailer message waits for Approve; Deny sends nothing; Approve writes one simulated outbox row.",
  async test(t) {
    const ask = await t.send("Jain ko reminder bhejo");
    const card = ask.session.requireInteraction({ toolName: "send_reminder" });
    t.check(JSON.stringify(card ?? {}), includes("₹42,500"));
    const denied = await ask.session.respondAll("deny");
    const outbox1 = await denied.session.send("outbox dikhao");
    t.check(outbox1.reply, includes("Outbox:"));
    t.check((outbox1.reply ?? "").includes("Jain") ? "has Jain" : "no Jain", includes("no Jain"));

    const again = await outbox1.session.send("Jain ko reminder bhejo");
    const sent = await again.session.respondAll("approve");
    t.check(sent.reply, includes("simulated"));
    t.check(sent.reply, includes("nothing was sent"));
  },
});
