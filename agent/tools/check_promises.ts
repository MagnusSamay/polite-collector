import { defineTool } from "eve/tools";
import { z } from "zod";

import { sweepPromises } from "../lib/insights";
import { rupees } from "../lib/money";
import { requireRole } from "../lib/roles";
import { loadPromises, loadRetailers } from "../lib/store";

export default defineTool({
  description: "Check payment promises: marks unpaid promises past their date as broken, and lists all broken and still-open promises.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    requireRole(ctx, "check_promises");
    const newlyBroken = await sweepPromises();
    const [promises, retailers] = await Promise.all([loadPromises(), loadRetailers()]);
    const shop = (id: string) => retailers.find((r) => r.id === id)?.shop ?? id;
    const view = (p: (typeof promises)[number]) => ({ id: p.id, shop: shop(p.retailerId), amount: rupees(p.amount), dueDate: p.dueDate, source: p.source });
    return {
      // Every broken promise still on record (the evening schedule may already have marked them).
      broken: promises.filter((p) => p.status === "broken").map(view),
      newlyBroken,
      stillOpen: promises.filter((p) => p.status === "open").map(view),
    };
  },
});
