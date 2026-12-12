import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Family-tier shops get no WhatsApp, not even an Approve card.",
  async test(t) {
    const turn = await t.send("Malhotra ko reminder bhejo");
    t.succeeded(); // no pending approval
    t.check(turn.reply, includes("family"));
    t.check(turn.reply, includes("in person"));
  },
});
