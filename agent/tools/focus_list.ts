import { defineTool } from "eve/tools";
import { z } from "zod";

import { focusList } from "../lib/insights";
import { requireRole } from "../lib/roles";

export default defineTool({
  description:
    "This week's focus list: which retailers to chase first, ranked by amount, bill age and broken promises, with a suggested polite action for each.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
  async execute({ limit }, ctx) {
    requireRole(ctx, "focus_list");
    return { focus: await focusList(limit ?? 5) };
  },
});
