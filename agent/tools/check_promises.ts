import { defineTool } from "eve/tools";
import { z } from "zod";

import { sweepPromises } from "../lib/insights";
import { rupees } from "../lib/money";
import { db, save } from "../lib/store";

export default defineTool({
  description: "Check payment promises: marks unpaid promises past their date as broken, and lists all broken and still-open promises.",
  inputSchema: z.object({}),
  async execute() {
    const newlyBroken = sweepPromises();
    save();
    const s = db();
    const shop = (id: string) => s.retailers.find((r) => r.id === id)?.shop ?? id;
    const view = (p: (typeof s.promises)[number]) => ({ id: p.id, shop: shop(p.retailerId), amount: rupees(p.amount), dueDate: p.dueDate, source: p.source });
    return {
      // Every broken promise still on record (the evening schedule may already have marked them).
      broken: s.promises.filter((p) => p.status === "broken").map(view),
      newlyBroken,
      stillOpen: s.promises.filter((p) => p.status === "open").map(view),
    };
  },
});
