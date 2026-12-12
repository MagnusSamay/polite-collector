import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Hold tier and unverified numbers are refused without an Approve card.",
  async test(t) {
    const gupta = await t.send("Gupta ko reminder bhejo");
    t.check(gupta.reply, includes("on hold"));
    const bharat = await t.send("New Bharat ko reminder bhejo");
    t.check(bharat.reply, includes("no phone number"));
    t.succeeded();
  },
});
